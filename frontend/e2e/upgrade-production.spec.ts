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
