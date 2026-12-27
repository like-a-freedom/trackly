import { expect, test, type Page, type Route } from '@playwright/test';

const firstId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const secondId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const detail = (id: string, name: string) => ({
    id, name, description: 'Route details', categories: [], is_owner: true,
    length_km: 2, elevation_profile: [100, 120, 110],
    geom_geojson: { type: 'LineString', coordinates: [[37.83, 56.04], [37.84, 56.05], [37.85, 56.06]] },
});

async function installFixture(page: Page, baseURL: string, handleDetail: (route: Route, id: string) => Promise<void>) {
    const origin = new URL(baseURL).origin;
    await page.route('**/api/**', async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/feature-flags') return route.fulfill({ json: { editor: true, auth: false } });
        if (path.endsWith('/pois') || path.endsWith('/distance-markers')) return route.fulfill({ json: [] });
        const match = /^\/api\/tracks\/([^/]+)(?:\/(?:name|description))?$/.exec(path);
        if (match) return handleDetail(route, match[1]);
        return route.fulfill({ json: { type: 'FeatureCollection', features: [] } });
    });
    await page.route(/^https?:\/\//, (route) => new URL(route.request().url()).origin === origin
        ? route.fallback()
        : route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>' }));
}

async function navigate(page: Page, path: string) {
    await page.evaluate((nextPath) => {
        history.pushState({}, '', nextPath);
        window.dispatchEvent(new PopStateEvent('popstate'));
    }, path);
}

test.afterEach(async ({ page }) => {
    expect((await page.pageErrors()).map(error => error.message)).toEqual([]);
});

test('history return keeps the new track request when an older response arrives late', async ({ page, baseURL }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let firstRequests = 0;
    let firstCompleted = false;
    await installFixture(page, baseURL!, async (route, id) => {
        if (id === firstId && ++firstRequests === 1) {
            await gate;
            try { await route.fulfill({ json: detail(id, 'Obsolete route A') }); }
            finally { firstCompleted = true; }
            return;
        }
        return route.fulfill({ json: detail(id, id === firstId ? 'Current route A' : 'Route B') });
    });
    try {
        await page.goto('/track/' + firstId);
        await expect.poll(() => firstRequests).toBe(1);
        await navigate(page, '/track/' + secondId);
        await expect(page.getByRole('heading', { name: 'Route B', exact: true })).toBeVisible();
        await page.goBack();
        await expect(page.getByRole('heading', { name: 'Current route A', exact: true })).toBeVisible();
        release();
        await expect.poll(() => firstCompleted).toBe(true);
        await expect(page.getByRole('heading', { name: 'Current route A', exact: true })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Obsolete route A', exact: true })).toHaveCount(0);
    } finally { release(); }
});

test('name editing remains pending until the server responds and displays its failure', async ({ page, baseURL }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let patchStarted = false;
    await installFixture(page, baseURL!, async (route, id) => {
        if (route.request().method() === 'PATCH') {
            patchStarted = true;
            await gate;
            return route.fulfill({ status: 403, json: { error: 'Forbidden' } });
        }
        return route.fulfill({ json: detail(id, 'Route A') });
    });
    try {
        await page.goto('/track/' + firstId);
        const panel = page.locator('.track-detail-flyout');
        await panel.getByRole('button', { name: 'Edit track name', exact: true }).click();
        await panel.getByRole('textbox', { name: 'Track name', exact: true }).fill('Rejected name');
        await panel.getByRole('button', { name: 'Save', exact: true }).click();
        await expect.poll(() => patchStarted).toBe(true);
        await expect(panel.getByRole('button', { name: /Saving/ })).toBeDisabled();
        await expect(panel.getByRole('textbox', { name: 'Track name', exact: true })).not.toBeEditable();
        release();
        await expect(panel.locator('.edit-name-error')).toContainText('not allowed');
        await expect(panel.getByRole('textbox', { name: 'Track name', exact: true })).toHaveValue('Rejected name');
        await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
        await expect(panel.getByRole('heading', { name: 'Route A', exact: true })).toBeVisible();
    } finally { release(); }
});

test('a disconnected description save keeps the draft and allows an explicit retry', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1024, height: 600 });
    let attempts = 0;
    await installFixture(page, baseURL!, async (route, id) => {
        if (route.request().method() !== 'PATCH') {
            return route.fulfill({ json: { ...detail(id, 'A long route beside the old riverbank '.repeat(5)), is_public: false } });
        }
        if (++attempts === 1) return route.abort('internetdisconnected');
        return route.fulfill({ status: 204 });
    });
    await page.goto('/track/' + firstId);
    const panel = page.locator('.track-detail-flyout');
    await panel.getByRole('button', { name: 'Edit description', exact: true }).click();
    const field = panel.getByRole('textbox', { name: 'Track description' });
    await field.fill('Via the lower bridge');
    await field.press('Control+Enter');
    await expect(panel.getByRole('alert')).toContainText('Check your connection');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Via the lower bridge');
    await expect(panel.getByRole('alert')).toBeInViewport({ ratio: 0.99 });
    await expect.poll(async () => field.evaluate(element => {
        const header = element.closest('.flyout-content')!.querySelector('.track-header')!;
        return element.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
    })).toBeGreaterThanOrEqual(4);
    await page.setViewportSize({ width: 1024, height: 450 });
    await expect.poll(async () => panel.getByRole('alert').evaluate(error => {
        const editor = error.closest('.description-edit-block')!;
        return error.getBoundingClientRect().bottom <= editor.getBoundingClientRect().bottom + 1;
    })).toBe(true);
    await field.press('Control+Enter');
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await expect(panel.getByText('Via the lower bridge', { exact: true })).toBeVisible();
    expect(attempts).toBe(2);
});

test('Back after deletion rechecks the track instead of displaying the cached card', async ({ page, baseURL }) => {
    let deleted = false;
    await installFixture(page, baseURL!, async (route, id) => {
        if (route.request().method() === 'DELETE') {
            deleted = true;
            return route.fulfill({ status: 204 });
        }
        if (deleted) return route.fulfill({ status: 404, json: {} });
        return route.fulfill({ json: detail(id, 'Deleted route') });
    });
    await page.goto('/track/' + firstId);
    await page.getByRole('button', { name: 'More track actions' }).click();
    await page.getByRole('button', { name: 'Delete track', exact: true }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname === '/');
    expect(deleted).toBe(true);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Track not found' })).toBeVisible();
    await expect(page.locator('.track-detail-flyout')).toBeHidden();
});

test('saving from the editor replaces the cached track detail on return', async ({ page, baseURL }) => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const saved = detail(firstId, 'Old name');
    await installFixture(page, baseURL!, route => route.fulfill({ json: saved }));
    await page.route('**/api/tracks/' + firstId + '/*', async route => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith('/simplified')) return route.fulfill({ json: saved });
        if (['PUT', 'PATCH'].includes(route.request().method())) {
            if (path.endsWith('/geometry')) await pending;
            Object.assign(saved, route.request().postDataJSON());
            return route.fulfill({ status: 204 });
        }
        return route.fallback();
    });
    await page.goto('/track/' + firstId);
    await page.getByRole('button', { name: 'Edit track geometry' }).click();
    await expect(page.getByTestId('top-bar-track-name')).toHaveText('Old name');
    await page.getByTestId('edit-track-details').click();
    await page.getByTestId('track-name-input').fill('Revised route');
    const sent = page.waitForRequest(request => request.url().endsWith('/geometry') && request.method() === 'PUT');
    await page.getByTestId('top-bar-save').click();
    await sent;
    try {
        await page.goBack();
        await expect(page.getByText('Wait for the current save to finish.').first()).toBeVisible();
        await expect(page).toHaveURL(url => url.pathname === '/tracks/' + firstId + '/edit');
    } finally { finish(); }
    await expect(page).toHaveURL(url => url.pathname === '/track/' + firstId);
    expect(saved.name).toBe('Revised route');
    await expect(page.getByRole('heading', { name: 'Revised route', exact: true })).toBeVisible();
});

test('deleting from the account also invalidates a previously opened track', async ({ page, baseURL }) => {
    let deleted = false;
    const track = detail(firstId, 'River route');
    let detailRequests = 0;
    await installFixture(page, baseURL!, route => {
        detailRequests++;
        return deleted ? route.fulfill({ status: 404, json: {} }) : route.fulfill({ json: track });
    });
    await page.route('**/api/feature-flags', route => route.fulfill({ json: { auth: true, editor: true } }));
    let resume!: () => void;
    const restoring = new Promise<void>(resolve => { resume = resolve; });
    await page.route('**/api/auth/refresh', async route => {
        await restoring;
        await route.fulfill({ json: {
            access_token: 'fixture.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.fixture',
        } });
    });
    await page.route('**/api/account/me', route => route.fulfill({ json: {
        user_id: secondId, nickname: 'Fixture', email: 'fixture@example.invalid', created_at: '2026-10-05T00:00:00Z',
    } }));
    await page.route('**/api/account/tracks?**', route => route.fulfill({ json: { tracks: [track], total: 1 } }));
    await page.route('**/api/account/tracks/bulk', route => {
        deleted = true;
        return route.fulfill({ json: { deleted: [firstId], count: 1 } });
    });
    const start = page.waitForRequest('**/api/auth/refresh');
    await page.goto('/track/' + firstId);
    await start;
    try {
        await expect(page.getByRole('status', { name: 'Loading Trackly' })).toBeVisible({ timeout: 1500 });
        expect(detailRequests).toBe(0);
    } finally { resume(); }
    await expect(page.getByRole('heading', { name: track.name, exact: true })).toBeVisible();
    await expect(page.locator('.leaflet-container')).toHaveCount(1);
    expect(detailRequests).toBe(1);
    await navigate(page, '/account');
    const select = page.getByRole('checkbox', { name: 'Select River route' });
    await select.check();
    await page.getByRole('button', { name: 'Delete (1)' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(select).toHaveCount(0);
    expect(deleted).toBe(true);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Track not found' })).toBeVisible();
});
