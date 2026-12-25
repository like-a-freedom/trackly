import { liveOrigin as origin } from './helpers/liveOrigin';
import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

function coordinates(geometry: unknown): number[][] {
    const parsed = (typeof geometry === 'string' ? JSON.parse(geometry) : geometry) as {
        type: string;
        coordinates: number[][] | number[][][];
    };
    return (parsed.type === 'MultiLineString' ? parsed.coordinates.flat() : parsed.coordinates) as number[][];
}

async function draftPoints(page: Page, id: string): Promise<number[][]> {
    return page.evaluate(
        (trackId) =>
            JSON.parse(localStorage.getItem(`trackly_draft:${trackId}`) ?? '{}').track?.segments[0]?.points ?? [],
        id,
    );
}

test('live GPS owner moves one of two anchors without losing 21 coordinates, undo redo and saved export', async ({
    page,
}) => {
    const session = randomUUID();
    const name = `Dense GPS ${randomUUID()}`;
    const ids: string[] = [];
    const offset = parseInt(randomUUID().slice(0, 4), 16) / 10000000;
    const input = Array.from({ length: 21 }, (_, index) => [
        37.51 + offset + index * 0.0002,
        56.34 + (index % 2) * 0.00015,
        100 + (index % 2) * 30 + index,
    ]);
    const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="Trackly regression" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${name}</name><trkseg>${input.map(([lon, lat, ele], index) => `<trkpt lat="${lat}" lon="${lon}"><ele>${ele}</ele><time>${new Date(Date.UTC(2026, 0, 1, 0, 0, index * 10)).toISOString()}</time></trkpt>`).join('')}</trkseg></trk></gpx>`;
    await page.addInitScript((value) => localStorage.setItem('trackly_session_id', value), session);
    const read = async (id: string) => {
        const response = await page.request.get(`${origin}api/tracks/${id}/simplified`, {
            headers: { 'x-session-id': session },
        });
        expect(response.ok()).toBe(true);
        return response.json();
    };
    try {
        const upload = await page.request.post(`${origin}api/tracks/upload`, {
            multipart: {
                session_id: session,
                name,
                categories: 'walking',
                file: { name: 'dense-recording.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(gpx) },
            },
        });
        expect(upload.status()).toBe(201);
        const id = (await upload.json()).id;
        ids.push(id);
        const source = await read(id);
        expect(source.is_owner).toBe(true);
        const original = coordinates(source.geom_geojson);
        expect(original).toHaveLength(21);
        expect(source.time_data).toHaveLength(21);
        expect(source.elevation_profile).toHaveLength(21);
        const waypoints = [0, 20].map((index) => ({ index, lat: original[index][1], lon: original[index][0] }));
        const anchors = await page.request.put(`${origin}api/tracks/${id}/geometry`, {
            data: {
                session_id: session,
                geometry:
                    typeof source.geom_geojson === 'string'
                        ? JSON.parse(source.geom_geojson)
                        : source.geom_geojson,
                waypoints,
                segment_meta: [{ name: 'Dense recording', color: '#245bd7' }],
            },
        });
        expect(anchors.ok()).toBe(true);
        await page.goto(`${origin}tracks/${id}/edit`);
        await expect(page.getByTestId('top-bar-saved-badge')).toBeVisible();
        await page.getByRole('combobox', { name: 'Drawing tool', exact: true }).selectOption('straight');
        await page.getByTestId('route-points').click();
        await expect(page.getByTestId('anchor-row')).toHaveCount(2);
        await page.getByText('Edit points by coordinates', { exact: true }).click();
        await page.getByTestId('anchor-select-0').click();
        const movedLatitude = original[0][1] + 0.0002;
        await page.getByRole('spinbutton', { name: 'Latitude', exact: true }).fill(String(movedLatitude));
        await page.getByRole('spinbutton', { name: 'Longitude', exact: true }).fill(String(original[0][0]));
        await page.getByTestId('coordinate-move').click();
        const expected = original.map((point, index) =>
            index === 0 ? [point[0], movedLatitude] : point.slice(0, 2),
        );
        const latLng = (points: number[][]) => points.map(([lon, lat]) => [lat, lon]);
        await expect.poll(() => draftPoints(page, id)).toEqual(latLng(expected));
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect.poll(() => draftPoints(page, id)).toEqual(latLng(original));
        await page.getByRole('button', { name: 'Redo', exact: true }).click();
        await expect.poll(() => draftPoints(page, id)).toEqual(latLng(expected));
        await expect(page.getByTestId('anchor-row')).toHaveCount(2);
        const creation = page.waitForResponse(
            (response) => response.url().endsWith('/api/tracks/create') && response.request().method() === 'POST',
        );
        await page.getByTestId('top-bar-save').click();
        const created = await creation;
        expect(created.status()).toBe(201);
        const derivedId = (await created.json()).id;
        ids.push(derivedId);
        expect(derivedId).not.toBe(id);
        await expect(page).toHaveURL(`${origin}track/${derivedId}`, { timeout: 15000 });
        const saved = await read(derivedId);
        expect(coordinates(saved.geom_geojson).map((point) => point.slice(0, 2))).toEqual(expected);
        expect(saved.waypoints.map((point: { index: number }) => point.index)).toEqual([0, 20]);
        const untouched = await read(id);
        for (const field of [
            'geom_geojson',
            'length_km',
            'time_data',
            'elevation_profile',
            'elevation_gain',
            'elevation_loss',
            'recorded_at',
            'hr_data',
            'speed_data',
            'temp_data',
        ]) {
            expect(untouched[field], `Original GPS ${field} must stay unchanged`).toEqual(source[field]);
        }
        await page.reload();
        await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Edit track geometry', exact: true }).click();
        await expect(page.getByTestId('top-bar-saved-badge')).toBeVisible();
        await page.getByRole('button', { name: 'More', exact: true }).click();
        const downloaded = page.waitForEvent('download');
        await page.getByTestId('top-bar-export-geojson').click();
        const download = await downloaded;
        expect(await download.failure()).toBeNull();
        const json = JSON.parse(await readFile((await download.path())!, 'utf8'));
        const feature =
            json.features?.find((item: { geometry?: { type: string } }) =>
                item.geometry?.type.includes('LineString'),
            ) ?? json;
        expect(coordinates(feature.geometry).map((point) => point.slice(0, 2))).toEqual(expected);
    } finally {
        for (const id of ids.reverse()) {
            const response = await page.request.delete(`${origin}api/tracks/${id}`, {
                data: { session_id: session },
            });
            expect([200, 404]).toContain(response.status());
        }
    }
});
