import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

async function draw(page: Page) {
    await page.getByTestId('route-points').click();
    await page.getByText('Edit points by coordinates', { exact: true }).click();
    for (const [lat, lon] of [[56.04, 37.83], [56.05, 37.84]]) {
        await page.getByRole('spinbutton', { name: 'Latitude', exact: true }).fill(String(lat));
        await page.getByRole('spinbutton', { name: 'Longitude', exact: true }).fill(String(lon));
        await page.getByRole('button', { name: 'Add point', exact: true }).click();
    }
}

test('production proxy preserves editor routes, real routing and session ownership', async ({ page, request }) => {
    const session = randomUUID();
    await page.addInitScript(value => localStorage.setItem('trackly_session_id', value), session);
    const flags = await request.get('/api/feature-flags');
    expect(await flags.json()).toMatchObject({ editor: true, auth: false });
    expect((await page.goto('/tracks/new'))?.status()).toBe(200);
    await page.getByRole('combobox', { name: 'Routing activity', exact: true }).selectOption('cycling');
    await expect(page.getByText('Loading roads…', { exact: true })).toHaveCount(0, { timeout: 20000 });
    await draw(page);
    // A straight-line fallback would have just the two input points.
    await page.waitForFunction(() => {
        const draft = JSON.parse(localStorage.getItem('trackly_draft') ?? '{}');
        return draft.editingState?.routingProfile === 'cycling' && draft.track.segments[0].points.length > 2;
    }, undefined, { timeout: 15000 });
    const created = page.waitForResponse(r => r.url().endsWith('/api/tracks/create') && r.request().method() === 'POST');
    await page.getByTestId('top-bar-save').click();
    const saved = await created;
    expect(saved.status()).toBe(201);
    const { id } = await saved.json();
    try {
        expect((await page.goto('/tracks/' + id + '/edit'))?.status()).toBe(200);
        await expect(page.getByTestId('top-bar-saved-badge')).toBeVisible();
        const read = await request.get('/api/tracks/' + id + '/simplified', { headers: { 'x-session-id': session } });
        expect((await read.json()).is_owner).toBe(true);
    } finally {
        await request.delete('/api/tracks/' + id, { data: { session_id: session } });
    }
});

test('missing chunks are 404 and private metrics cannot be fetched publicly', async ({ request }) => {
    expect((await request.get('/assets/TrackEditorView-old-build.js')).status()).toBe(404);
    expect((await request.get('/metrics')).status()).toBe(404);
    const index = await request.get('/');
    expect(index.headers()['cache-control']).toContain('no-cache');
});

test('stale tab offers a deliberate reload and retains its latest draft', async ({ page }) => {
    await page.goto('/tracks/new');
    await page.getByRole('combobox', { name: 'Drawing tool', exact: true }).selectOption('straight');
    await draw(page);
    await page.getByTestId('edit-track-details').click();
    await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError')));
    await page.getByTestId('track-name-input').fill('Latest pending edit');
    const navigation = page.waitForEvent('framenavigated', frame => frame === page.mainFrame());
    await page.getByRole('button', { name: 'Reload Trackly' }).click();
    await navigation;
    await page.getByTestId('top-alert-restore-draft').click();
    await expect(page.getByTestId('top-bar-track-name')).toHaveText('Latest pending edit');
    await page.getByTestId('route-points').click();
    await expect(page.getByTestId('anchor-row')).toHaveCount(2);
});

test('Auto builds roads outside the bundled region in WASM without repeat downloads', async ({ page }) => {
    await page.addInitScript(() =>
        localStorage.setItem('trackly_map_position', JSON.stringify({ center: [50, 30] })),
    );
    let requests = 0;
    let packs = 0;
    await page.route('**/graphs/*.bin', (route) => {
        packs++;
        return route.abort();
    });
    await page.route('**/interpreter*', (route) => {
        requests++;
        if (requests > 1) return route.abort();
        const geometry = Array.from({ length: 101 }, (_, i) => ({ lat: 50, lon: 29.95 + i / 1000 }));
        return route.fulfill({
            headers: { 'Access-Control-Allow-Origin': '*' },
            json: {
                elements: [{ tags: { highway: 'residential' }, nodes: geometry.map((_, i) => i + 1), geometry }],
            },
        });
    });
    for (let attempt = 0; attempt < 2; attempt++) {
        await page.goto('/tracks/new');
        const map = page.locator('.leaflet-container');
        await expect(map).toBeVisible();
        const area = (await map.boundingBox())!;
        for (const x of [0.44, 0.5, 0.56])
            await map.click({ position: { x: area.width * x, y: area.height / 2 } });
        await expect
            .poll(
                () =>
                    page.evaluate(() => {
                        const segment = JSON.parse(localStorage.getItem('trackly_draft') ?? '{}').track
                            ?.segments[0];
                        return segment?.waypoints.length === 3 && segment.points.length > 3;
                    }),
                { timeout: 8000 },
            )
            .toBe(true);
        await expect(page.getByTestId('auto-coverage')).toHaveText('OpenStreetMap');
        if (!attempt) {
            await page.keyboard.press('3');
            await expect(page.getByTestId('auto-coverage')).toHaveText('On demand');
            await page.keyboard.press('r');
            await page.getByRole('button', { name: 'Recalculate', exact: true }).click();
            await expect(page.getByTestId('auto-coverage')).toHaveText('OpenStreetMap');
            await page.addInitScript(() => localStorage.removeItem('trackly_draft'));
        }
    }
    expect(requests).toBe(1);
    expect(packs).toBe(0);
});

test('undo discards a pending road extract and Straight does not fetch another one', async ({ page }) => {
    await page.addInitScript(() =>
        localStorage.setItem('trackly_map_position', JSON.stringify({ center: [50, 30] })),
    );
    let requests = 0;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
        release = resolve;
    });
    await page.route('**/interpreter*', async (route) => {
        requests++;
        await pending;
        await route.abort();
    });
    await page.goto('/tracks/new');
    const map = page.locator('.leaflet-container');
    await expect(map).toBeVisible();
    const area = (await map.boundingBox())!;
    const add = (x: number) => map.click({ position: { x: area.width * x, y: area.height / 2 } });
    await add(0.4);
    await add(0.5);
    await expect.poll(() => requests).toBe(1);
    await page.keyboard.press('Control+z');
    release();
    await expect(page.getByText('Calculating route…')).toHaveCount(0);
    await page.keyboard.press('d');
    await add(0.6);
    await expect(page.getByTestId('top-bar-save')).toBeEnabled();
    await expect(page.getByTestId('route-unavailable')).toBeHidden();
    expect(requests).toBe(1);
});

async function drawAt(page: Page, longitudes: number[]) {
    await page.goto('/tracks/new');
    await page.getByTestId('route-points').click();
    await page.getByText('Edit points by coordinates', { exact: true }).click();
    for (const lon of longitudes) {
        await page.getByLabel('Latitude', { exact: true }).fill('50');
        await page.getByLabel('Longitude', { exact: true }).fill(String(lon));
        await page.getByRole('button', { name: 'Add point', exact: true }).click();
    }
}

test('Auto joins a long road across windows once, without artificial anchors', async ({ page }) => {
    await page.addInitScript(() =>
        localStorage.setItem('trackly_map_position', JSON.stringify({ center: [50, 30] })),
    );
    let requests = 0;
    await page.route('**/interpreter*', (route) => {
        requests++;
        if (requests > 8) return route.abort();
        const query = new URL(route.request().url()).searchParams.get('data')!;
        const [, west, , east] = query
            .match(/\(([^)]+)\)/)![1]
            .split(',')
            .map(Number);
        const nodes = Array.from({ length: 81 }, (_, i) => i).filter(
            (i) => 30 + i / 100 >= west && 30 + i / 100 <= east,
        );
        const geometry = nodes.map((i) => ({ lat: 50, lon: 30 + i / 100 }));
        return route.fulfill({
            headers: { 'Access-Control-Allow-Origin': '*' },
            json: { elements: [{ tags: { highway: 'residential' }, nodes, geometry }] },
        });
    });
    await drawAt(page, [30, 30.8]);
    await expect(page.getByTestId('top-bar-save')).toBeEnabled();
    await expect
        .poll(() =>
            page.evaluate(
                () => JSON.parse(localStorage.getItem('trackly_draft') ?? '{}').track?.segments[0].waypoints,
            ),
        )
        .toEqual([0, 80]);
    expect(requests).toBe(7);
});

test('Auto splits a dense extract and reuses both parts for a new profile', async ({ page }) => {
    await page.addInitScript(() =>
        localStorage.setItem('trackly_map_position', JSON.stringify({ center: [50, 30] })),
    );
    let requests = 0;
    await page.route('**/interpreter*', (route) => {
        requests++;
        const headers = { 'Access-Control-Allow-Origin': '*' };
        if (requests === 1) return route.fulfill({ status: 413, headers });
        if (requests > 3) return route.abort();
        const nodes = requests === 2 ? [1, 2] : [2, 3];
        return route.fulfill({
            headers,
            json: {
                elements: [
                    {
                        tags: { highway: 'residential' },
                        nodes,
                        geometry: nodes.map((i) => ({ lat: 50, lon: 30 + (i - 2) * 0.01 })),
                    },
                ],
            },
        });
    });
    await drawAt(page, [29.99, 30.01]);
    await expect(page.getByTestId('top-bar-save')).toBeEnabled();
    await page.getByRole('combobox', { name: 'Routing activity', exact: true }).selectOption('cycling');
    await page.getByTestId('points-reroute').click();
    await page.getByRole('button', { name: 'Recalculate', exact: true }).click();
    await expect(page.getByTestId('auto-coverage')).toHaveText('OpenStreetMap');
    expect(requests).toBe(3);
});

test('Auto ignores a partial window and keeps the previous route if both mirrors fail', async ({ page }) => {
    await page.addInitScript(() =>
        localStorage.setItem('trackly_map_position', JSON.stringify({ center: [50, 30] })),
    );
    const hosts = new Set<string>();
    await page.route('**/interpreter*', (route) => {
        const url = new URL(route.request().url());
        const headers = { 'Access-Control-Allow-Origin': '*' };
        const [, west] = url.searchParams
            .get('data')!
            .match(/\(([^)]+)\)/)![1]
            .split(',')
            .map(Number);
        if (west < 30.1)
            return route.fulfill({
                headers,
                json: {
                    elements: [
                        {
                            tags: { highway: 'residential' },
                            nodes: [1, 2],
                            geometry: [
                                { lat: 50, lon: 30 },
                                { lat: 50, lon: 30.01 },
                            ],
                        },
                    ],
                },
            });
        hosts.add(url.hostname);
        return route.fulfill({ headers, json: { remark: 'Query timed out', elements: [] } });
    });
    await drawAt(page, [30, 30.01]);
    await expect(page.getByTestId('top-bar-save')).toBeEnabled();
    await page.getByLabel('Latitude', { exact: true }).fill('50');
    await page.getByLabel('Longitude', { exact: true }).fill('30.35');
    await page.getByRole('button', { name: 'Add point', exact: true }).click();
    await expect(page.getByTestId('route-unavailable')).toContainText('Could not load roads');
    await expect(page.getByTestId('top-bar-save')).toBeEnabled();
    expect(hosts.size).toBe(2);
    await expect
        .poll(() =>
            page.evaluate(
                () => JSON.parse(localStorage.getItem('trackly_draft') ?? '{}').track?.segments[0].points,
            ),
        )
        .toEqual([
            [50, 30],
            [50, 30.01],
        ]);
});

test('Auto uses a second mirror when the first stalls and upgrades the previous browser cache', async ({
    page,
}) => {
    await page.goto('/');
    await page.evaluate(async () => {
        await new Promise<void>((resolve, reject) => {
            const request = indexedDB.open('trackly-road-areas', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('areas');
            request.onsuccess = () => {
                request.result.close();
                resolve();
            };
            request.onerror = () => reject(request.error);
        });
    });
    await page.addInitScript(() =>
        localStorage.setItem('trackly_map_position', JSON.stringify({ center: [50, 30] })),
    );
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
        release = resolve;
    });
    const hosts: string[] = [];
    await page.route('**/interpreter*', async (route) => {
        const host = new URL(route.request().url()).hostname;
        hosts.push(host);
        if (host === 'overpass-api.de') {
            await pending;
            return route.abort();
        }
        return route.fulfill({
            headers: { 'Access-Control-Allow-Origin': '*' },
            json: {
                elements: [
                    {
                        id: 1234,
                        tags: { highway: 'residential' },
                        nodes: [1, 2],
                        geometry: [
                            { lat: 50, lon: 30 },
                            { lat: 50, lon: 30.01 },
                        ],
                    },
                ],
            },
        });
    });
    try {
        await drawAt(page, [30, 30.01]);
        await expect(page.getByTestId('top-bar-save')).toBeEnabled({ timeout: 8000 });
        expect(hosts).toEqual(['overpass-api.de', 'maps.mail.ru']);
        expect(
            await page.evaluate(
                () =>
                    new Promise<number>((resolve, reject) => {
                        const request = indexedDB.open('trackly-road-areas');
                        request.onsuccess = () => {
                            const db = request.result;
                            const count = db.transaction('areas').objectStore('areas').index('by-time').count();
                            count.onsuccess = () => {
                                db.close();
                                resolve(count.result);
                            };
                            count.onerror = () => reject(count.error);
                        };
                    }),
            ),
        ).toBe(1);
    } finally {
        release();
    }
});
