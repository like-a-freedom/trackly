import { expect, test, type Page } from '@playwright/test';
import type { Map as LeafletMap, Polyline } from 'leaflet';

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const coordinates = [[37.82, 56.04], [37.83, 56.04], [37.84, 56.04]];
const track = { id, name: 'Ridge', length_km: 1.2, categories: ['walking'], elevation_gain: 50 };

declare global {
    interface Window {
        homeMap: LeafletMap;
    }
}

async function openHome(page: Page) {
    const state = { name: track.name };
    await page.route(/https:\/\/.*\.tile\.openstreetmap\.org\//, route => route.fulfill({ status: 204 }));
    await page.route('**/api/**', route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/feature-flags') return route.fulfill({ json: { editor: true, auth: false } });
        if (path === '/api/tracks') return route.fulfill({ json: {
            type: 'FeatureCollection',
            features: [{
                type: 'Feature', properties: { ...track, name: state.name },
                geometry: { type: 'LineString', coordinates },
            }],
        } });
        if (path === '/api/tracks/' + id) return route.fulfill({ json: {
            ...track, is_owner: false, is_public: true, elevation_profile: [100, 150, 140],
            geom_geojson: { type: 'MultiLineString', coordinates: [coordinates] },
            created_at: '2026-10-05T00:00:00Z',
        } });
        return route.fulfill({ json: [] });
    });
    await page.goto('/?lat=56.04&lng=37.83&zoom=15');
    await page.waitForFunction(() => {
        const map = (window as unknown as { __e2e?: { _lastMapInstance?: LeafletMap } }).__e2e?._lastMapInstance;
        if (!map) return false;
        window.homeMap = map;
        return true;
    }, undefined, { timeout: 5000 });
    await expect.poll(() => lines(page)).toEqual(['Ridge']);
    return state;
}

function lines(page: Page) {
    return page.evaluate(() => {
        const names: string[] = [];
        window.homeMap.eachLayer(layer => {
            const line = layer as Polyline;
            if (line.feature?.properties?.name) names.push(line.feature.properties.name);
        });
        return names;
    });
}

test.afterEach(async ({ page }) => {
    expect((await page.pageErrors()).map(error => error.message)).toEqual([]);
});

test('click after a pan, visit details and go back to fresh lines at the last position', async ({ page }) => {
    const state = await openHome(page);
    const tooltip = page.locator('.custom-tooltip');
    await page.mouse.move(640, 400);
    await expect(tooltip).toContainText('Ridge');
    const lng = await page.evaluate(() => {
        window.homeMap.panBy([90, 0], { animate: false });
        return window.homeMap.getCenter().lng;
    });
    await expect(tooltip).toBeHidden();
    await page.mouse.click(550, 400);
    await expect(page).toHaveURL(new RegExp('/track/' + id + '$'));
    await expect(page.locator('.track-filter-control')).toBeHidden();
    await expect(page.getByText('Ridge', { exact: true }).first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => {
        const map = (window as unknown as { __e2e: { _lastMapInstance: LeafletMap } }).__e2e._lastMapInstance;
        let arrows = 0;
        map.eachLayer(layer => {
            if ((layer as Polyline).options.className === 'track-direction-arrow') arrows++;
        });
        return arrows;
    })).toBeGreaterThan(0);
    const top = (await page.locator('.track-detail-flyout').boundingBox())!.y;
    for (const name of ['Route start', 'Route finish']) {
        const marker = page.getByRole('button', { name, exact: true });
        await expect.poll(async () => {
            const box = await marker.boundingBox();
            return !!box && box.y > 0 && box.y + box.height <= top;
        }).toBe(true);
    }
    state.name = 'Edited ridge';
    await page.goBack();
    await expect(page.locator('.track-filter-control')).toBeVisible();
    await expect.poll(() => lines(page)).toEqual(['Edited ridge']);
    await expect.poll(() => Number(new URL(page.url()).searchParams.get('lng'))).toBeCloseTo(lng, 5);
    expect(await page.evaluate(() => window.homeMap.getCenter().lng)).toBeCloseTo(lng, 5);
});

test('hover keeps the same Leaflet path and rapid zoom reversals restore only the live line', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', request => {
        if (new URL(request.url()).pathname === '/api/tracks') requests.push(request.url());
    });
    await openHome(page);
    const line = await page.evaluateHandle(() => {
        let path: Polyline | undefined;
        window.homeMap.eachLayer(layer => { if ((layer as Polyline).feature) path = layer; });
        return path;
    });
    const weight = () => line.evaluate(path => path?.options.weight);
    const initialWeight = await weight();
    await page.mouse.move(640, 400);
    await expect(page.locator('.custom-tooltip')).toContainText('Ridge');
    expect(await page.evaluate(path => window.homeMap.hasLayer(path!), line)).toBe(true);
    await expect.poll(weight).toBeGreaterThan(initialWeight!);
    await page.mouse.move(640, 450);
    await expect.poll(weight).toBe(initialWeight);
    expect(requests).toHaveLength(1);
    await page.evaluate(() => window.homeMap.setZoom(9, { animate: false }));
    await expect.poll(() => lines(page)).toEqual([]);
    await expect(page.locator('.leaflet-marker-icon')).toHaveCount(1);
    await page.evaluate(() => {
        for (const zoom of [15, 9, 15]) window.homeMap.setZoom(zoom, { animate: false });
    });
    await expect.poll(() => lines(page)).toEqual(['Ridge']);
    await expect(page.locator('.leaflet-marker-icon')).toHaveCount(0);
    await page.mouse.click(640, 400);
    await expect(page).toHaveURL(new RegExp('/track/' + id + '$'));
});

test('a fast move off a canvas line clears the last hover even within one frame', async ({ page }) => {
    await openHome(page);
    const entered = await page.evaluate(() => {
        const canvas = document.querySelector('.leaflet-overlay-pane canvas')!;
        let entered = false;
        window.homeMap.eachLayer(layer => {
            if ((layer as Polyline).feature) layer.on('mouseover', () => { entered = true; });
        });
        for (const clientY of [400, 450]) {
            canvas.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 640, clientY }));
        }
        return entered;
    });
    expect(entered).toBe(true);
    await expect(page.locator('.custom-tooltip')).toBeHidden();
});

test('the first request and the first visible line respect saved My tracks', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('trackFiltersVue', JSON.stringify({ myTracks: true })));
    const requests: string[] = [];
    page.on('request', request => {
        const url = new URL(request.url());
        if (url.pathname === '/api/tracks') requests.push(url.searchParams.get('mine') ?? 'all');
    });
    await openHome(page);
    expect(requests[0]).toBe('true');
});

test('a drag and a second pan discard the delayed response for the intermediate area', async ({ page }) => {
    const state = await openHome(page);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let oldRequest = false;
    await page.route('**/api/tracks?**', async route => {
        if (oldRequest) return route.fallback();
        oldRequest = true;
        await gate;
        return route.fulfill({ json: { type: 'FeatureCollection', features: [] } });
    });
    await page.mouse.move(800, 490);
    await page.mouse.down();
    // A single drag sample ends at release. WebKit can deliver ten in 5 ms,
    // causing Leaflet to coast for several seconds before requesting the area.
    await page.mouse.move(690, 490);
    await page.mouse.up();
    await expect.poll(() => oldRequest).toBe(true);
    state.name = 'Final area';
    await page.evaluate(() => window.homeMap.panBy([100, 0], { animate: false }));
    release();
    await expect.poll(() => lines(page)).toEqual(['Final area']);
    await expect(page.getByText('No tracks here yet')).toBeHidden();
});

test('keyboard selection waits for a reopened search and Back restores the query', async ({ page }) => {
    await openHome(page);
    let requests = 0;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/tracks/search?**', async route => {
        const first = ++requests === 1;
        if (!first) await gate;
        return route.fulfill({ json: [first ? { ...track, name: 'Old result', id: 'old' } : track] });
    });
    const trigger = page.locator('.search-button');
    const input = page.getByRole('textbox');
    await trigger.click();
    await input.fill('ridge');
    await expect(page.getByRole('option')).toContainText('Old result');
    await input.press('Escape');
    await trigger.click();
    await expect.poll(() => requests).toBe(2);
    await input.press('ArrowDown');
    await input.press('Enter');
    await expect(input).toBeFocused();
    expect(new URL(page.url()).pathname).toBe('/');
    release();
    await expect(page.getByRole('option', { selected: true })).toContainText('Ridge');
    await input.press('Enter');
    await expect(page).toHaveURL(new RegExp('/track/' + id + '$'));
    await expect(page.getByText('Ridge', { exact: true }).first()).toBeVisible();
    await page.evaluate(() => {
        const map = (window as unknown as { __e2e: { _lastMapInstance: LeafletMap } }).__e2e._lastMapInstance;
        return new Promise<void>(resolve => {
            map.once('zoomstart', () => resolve());
            map.zoomOut(1, { animate: true });
        });
    });
    await page.goBack();
    await expect(input).toHaveValue('ridge');
    await expect(input).toBeFocused();
    await expect(page.getByRole('option', { selected: true })).toContainText('Ridge');
});

test('closing a result restores a keyboard-accessible search above map controls', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 568, height: 320 });
    await openHome(page);
    await page.route('**/api/tracks/search?**', route => route.fulfill({ json: [track] }));
    const trigger = page.getByRole('button', { name: 'Search tracks' });
    await trigger.click();
    const input = page.getByRole('textbox');
    await input.fill('ridge');
    await expect(page.getByRole('option', { selected: true })).toContainText('Ridge');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Close panel' }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    await expect(input).toHaveValue('ridge');
    await expect(input).toBeFocused();
    await page.getByRole('button', { name: 'Cancel' }).click({ trial: true });
    await page.keyboard.press('Escape');
    await expect(input).toBeHidden();
    await expect(trigger).toBeFocused();
});

test('logging out during a detail redraw releases the previous map without browser errors', async ({ page }) => {
    await openHome(page);
    await page.evaluate(() => {
        (window as unknown as { __tracklyAuthE2E: { setAuthenticated(): void } }).__tracklyAuthE2E.setAuthenticated();
    });
    await page.mouse.click(640, 400);
    await expect(page.getByText('Ridge', { exact: true }).first()).toBeVisible();
    await page.route('**/api/tracks/' + id + '?**', route => route.fulfill({ status: 404, json: {} }));
    await page.evaluate(() => {
        const { __e2e, __tracklyAuthE2E } = window as unknown as {
            __e2e: { _lastMapInstance: LeafletMap }, __tracklyAuthE2E: { clearAuth(): void },
        };
        const map = __e2e._lastMapInstance;
        map.zoomOut(1, { animate: false });
        map.zoomIn(1, { animate: false });
        __tracklyAuthE2E.clearAuth();
    });
    await expect(page.getByRole('heading', { name: 'Track not found' })).toBeVisible();
});

test('returning after logout cannot reopen cached private track details', async ({ page }) => {
    await openHome(page);
    await page.evaluate(() => {
        (window as unknown as { __tracklyAuthE2E: { setAuthenticated(): void } }).__tracklyAuthE2E.setAuthenticated();
    });
    await page.route('**/api/tracks/' + id + '?**', async route => {
        if (route.request().headers().authorization) return route.fallback();
        // Keep the new request open across the old map's zoom transition.
        await new Promise(resolve => setTimeout(resolve, 350));
        return route.fulfill({ status: 404, json: {} });
    });
    await page.mouse.click(640, 400);
    await expect(page.getByText('Ridge', { exact: true }).first()).toBeVisible();
    await page.evaluate(() => {
        const map = (window as unknown as { __e2e: { _lastMapInstance: LeafletMap } }).__e2e._lastMapInstance;
        return new Promise<void>(resolve => {
            map.once('zoomstart', () => resolve());
            map.zoomOut(1, { animate: true });
        });
    });
    await page.goBack();
    await expect(page.locator('.search-button')).toBeVisible();
    await page.evaluate(() => {
        (window as unknown as { __tracklyAuthE2E: { clearAuth(): void } }).__tracklyAuthE2E.clearAuth();
    });
    await page.goForward();
    await expect(page.getByRole('heading', { name: 'Track not found' })).toBeVisible();
    await expect(page.locator('.track-detail-flyout')).toBeHidden();
});

test('return from the editor keeps a manually dismissed search closed', async ({ page }) => {
    await openHome(page);
    await page.route('**/api/tracks/search?**', route => route.fulfill({ json: [track] }));
    await page.locator('.search-button').click();
    const input = page.getByRole('textbox');
    await input.fill('ridge');
    await expect(page.getByRole('option')).toContainText('Ridge');
    await input.press('Escape');
    await page.getByTestId('map-create-route').click();
    await expect(page).toHaveURL(/\/tracks\/new/);
    await expect(page.getByTestId('editor-map-stage')).toBeVisible();
    await page.goBack();
    await expect(page.locator('.search-button')).toBeVisible();
    await expect(page.locator('.leaflet-container')).toBeVisible();
    await expect(page.getByRole('dialog')).toBeHidden();
});

test('the URL follows a camera movement completed while the home map was hidden', async ({ page }) => {
    await openHome(page);
    await page.mouse.click(640, 400);
    await expect(page.locator('.track-detail-flyout')).toBeVisible();
    await page.evaluate(() => { window.homeMap.setView([56.04, 37.85], 14, { animate: false }); });
    await page.goBack();
    await expect(page.locator('.search-button')).toBeVisible();
    await expect.poll(() => Number(new URL(page.url()).searchParams.get('lng'))).toBeCloseTo(37.85, 5);
    expect(Number(new URL(page.url()).searchParams.get('zoom'))).toBe(14);
});

test('panning with the heatmap enabled retains a single layer until switched off', async ({ page }) => {
    await openHome(page);
    let requests = 0;
    await page.route('**/api/tracks/heatmap?**', route => {
        requests++;
        return route.fulfill({ json: [{ lat: 56.04, lon: 37.83, weight: 10 }] });
    });
    const filters = page.getByRole('button', { name: 'Show filters', exact: true });
    if (await filters.isVisible()) await filters.click();
    await page.getByRole('button', { name: 'Toggle filter options' }).click();
    const toggle = page.getByLabel('Heatmap layer', { exact: true });
    const canvas = page.locator('canvas.leaflet-heatmap-layer');
    await toggle.check();
    await expect(canvas).toHaveCount(1);
    const before = requests;
    await page.evaluate(() => { window.homeMap.panBy([90, 0], { animate: false }); });
    await expect.poll(() => requests).toBeGreaterThan(before);
    await expect(canvas).toHaveCount(1);
    await toggle.uncheck();
    await expect(canvas).toHaveCount(0);
});
