import { test, expect } from '@playwright/test';

for (const failingField of ['geometry', 'categories']) {
    test(`editor explains ${failingField} save failure and verifies a retry without leaving the editor`, async ({ page }) => {
        const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
        let unavailable = true;
        let attempts = 0;
        const track: Record<string, unknown> = {
            id, name: 'Initial route', description: '', categories: [], is_owner: true, is_public: true,
            geom_geojson: { type: 'MultiLineString', coordinates: [[[37.83, 56.04], [37.84, 56.05]]] },
            waypoints: [{ lat: 56.04, lon: 37.83, index: 0 }, { lat: 56.05, lon: 37.84, index: 1 }],
            segment_meta: [{ name: null, color: '#2196F3' }],
        };
        await page.route('**/api/**', route => {
            const url = new URL(route.request().url());
            if (url.pathname === '/api/feature-flags') return route.fulfill({ json: { auth: false, editor: true } });
            if (url.pathname === '/api/elevation/preview') return route.fulfill({ status: 503 });
            if (url.pathname.endsWith('/pois')) return route.fulfill({ json: [] });
            if (url.pathname.startsWith(`/api/tracks/${id}`)) {
                if (['PUT', 'PATCH'].includes(route.request().method())) {
                    const field = url.pathname.split('/').pop()!;
                    if (field === failingField) {
                        attempts++;
                        if (unavailable) return route.fulfill({ status: 503 });
                    }
                    const body = route.request().postDataJSON();
                    if (field === 'geometry') Object.assign(track, { geom_geojson: body.geometry, waypoints: body.waypoints, segment_meta: body.segment_meta });
                    else track[field] = body[field];
                    return route.fulfill({ status: 204 });
                }
                return route.fulfill({ json: track });
            }
            return route.fulfill({ json: { type: 'FeatureCollection', features: [] } });
        });
        await page.goto(`/tracks/${id}/edit`);
        await page.getByTestId('edit-track-details').click();
        await page.getByTestId('track-name-input').fill('Current route');
        await page.getByTestId('top-bar-save').click();
        const error = page.getByRole('alert').filter({ hasText: 'Your edits are still here.' });
        await expect(error).toBeVisible();
        await error.getByText('Save incomplete', { exact: true }).click();
        await expect(error).toContainText('Retry save before leaving.');
        await expect(error).toContainText('HTTP 503');
        await expect(page.getByTestId('track-name-input')).toHaveValue('Current route');
        await expect(page).toHaveURL(`/tracks/${id}/edit`);
        if (failingField === 'categories') await expect(error).toContainText('Incomplete save. Route and places are saved');
        else await expect(error).toContainText('Some changes may already be saved.');
        unavailable = false;
        await error.getByRole('button', { name: 'Retry save' }).click();
        await expect(error).toHaveCount(0);
        await expect(page.getByTestId('top-bar-saved-badge')).toBeVisible();
        expect(attempts).toBe(2);
    });
}

test('failed loads cannot accept edits that Retry would discard', async ({ page }) => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    let failed = true;
    await page.route('**/api/**', route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/feature-flags') return route.fulfill({ json: { auth: false, editor: true } });
        if (path.endsWith('/simplified')) return failed ? route.fulfill({ status: 503 }) : route.fulfill({ json: {
            id, name: 'Existing route', is_owner: true, geom_geojson: { type: 'LineString', coordinates: [[37.83, 56.04], [37.84, 56.05]] },
        } });
        return route.fulfill({ json: [] });
    });
    await page.goto('/tracks/' + id + '/edit');
    const retry = page.getByRole('button', { name: 'Retry loading track' });
    await expect(retry).toBeVisible();
    await expect(page.getByText('The track service is temporarily unavailable.')).toBeVisible();
    await expect(page.getByText(/HTTP 503/)).not.toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to map' })).toBeVisible();
    await expect(page.getByTestId('edit-track-details')).toHaveCount(0);
    await expect(page.getByRole('alert').getByRole('button', { name: 'Retry loading track' })).toBeVisible();
    await expect(page.getByTestId('editor-profile')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Route points' })).toHaveCount(0);
    await page.keyboard.press('i');
    await expect(page.getByTestId('editor-left-panel')).toHaveCount(0);
    failed = false;
    await retry.click();
    await page.getByTestId('edit-track-details').click();
    await expect(page.getByTestId('track-name-input')).toHaveValue('Existing route');
    await expect(page.getByTestId('top-alert-draft')).toHaveCount(0);
});

for (const [width, height] of [[320, 568], [568, 320]]) {
    test(`a failed save keeps the route, Fit and retry visible with Points open at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.route('**/api/**', route => {
            const path = new URL(route.request().url()).pathname;
            if (path === '/api/feature-flags') return route.fulfill({ json: { auth: false, editor: true } });
            return route.fulfill({ status: 503 });
        });
        await page.goto('/tracks/new');
        await page.getByLabel('Drawing tool').selectOption('straight');
        const map = page.getByTestId('editor-map-region');
        await expect(map.locator('.leaflet-container')).toBeVisible();
        const rect = (await map.boundingBox())!;
        for (const [x, y] of [[0.27, 0.36], [0.62, 0.46]]) {
            await page.mouse.click(rect.x + rect.width * x, rect.y + rect.height * y);
        }
        await expect(page.getByTestId('top-bar-save')).toBeEnabled();
        await page.getByRole('button', { name: 'Route points' }).click();
        const fit = page.getByRole('button', { name: 'Fit route' });
        await fit.click();
        await page.getByTestId('top-bar-save').click();
        const problem = page.getByRole('alert').filter({ hasText: 'Save not completed' });
        await expect(problem).toBeInViewport({ ratio: 0.99 });
        const remaining = (await map.boundingBox())!;
        expect((await problem.boundingBox())!.y).toBeGreaterThanOrEqual(remaining.y + remaining.height);
        await fit.click({ trial: true });
        const details = problem.getByText('Save incomplete', { exact: true });
        await expect(details).toContainText('Save incomplete');
        await expect(problem.getByRole('button', { name: 'Retry save' })).toBeInViewport({ ratio: 0.99 });
        await details.click();
        await expect(problem).toContainText('The server could not complete this request.');
        await expect(problem.getByText('HTTP 503')).toBeHidden();
        await problem.getByText('Technical details').click();
        await expect(problem.getByText('HTTP 503')).toBeVisible();
        await problem.getByText('Technical details').click();
        await fit.click({ trial: true });
        await page.getByTestId('editor-left-rail').getByRole('button', { name: 'Details' }).click({ trial: true });
        await details.click();
        await expect(page.getByTestId('top-bar-save')).toBeEnabled();
    });
}

test('interrupted creation offers recovery without showing the browser exception', async ({ page }) => {
    await page.route('**/api/feature-flags', route => route.fulfill({ json: { auth: false, editor: true } }));
    await page.route('**/api/tracks/create', route => route.abort());
    await page.goto('/tracks/new');
    await page.getByLabel('Drawing tool').selectOption('straight');
    const map = page.locator('.leaflet-container');
    await map.click({ position: { x: 420, y: 210 } });
    await map.click({ position: { x: 560, y: 310 } });
    await page.getByTestId('top-bar-save').click();
    const warning = page.getByRole('alert').filter({ hasText: 'Save incomplete' });
    await warning.getByText('Save incomplete', { exact: true }).click();
    await expect(warning).toContainText('Check your connection');
    await expect(warning).not.toContainText(/Failed to fetch|Load failed|NetworkError/);
    await expect(warning.getByRole('button', { name: 'Retry save' })).toBeEnabled();
    await expect(page.getByTestId('top-bar-save')).toBeEnabled();
});
