import { test, expect, type Locator } from '@playwright/test';

// Keep mocked requests under Playwright control after a document reload.
test.use({ serviceWorkers: 'block' });

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const track = {
    id,
    name: 'A long weekend route through the forest and along the river',
    description: 'A route with recorded elevation.',
    is_owner: true,
    is_public: true,
    categories: ['walking'],
    length_km: 6.48,
    geom_geojson: {
        type: 'MultiLineString',
        coordinates: [
            [
                [37.82, 56.04],
                [37.83, 56.05],
                [37.84, 56.04],
            ],
        ],
    },
    elevation_profile: [100, 240, 110],
    elevation_gain: 140,
    elevation_loss: 130,
    waypoints: [
        { lat: 56.04, lon: 37.82, index: 0 },
        { lat: 56.05, lon: 37.83, index: 1 },
        { lat: 56.04, lon: 37.84, index: 2 },
    ],
};

test.beforeEach(async ({ page }) => {
    await page.route(/https:\/\/.*\.tile\.openstreetmap\.org\//, (route) => route.fulfill({ status: 204 }));
    await page.route('**/api/**', (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/feature-flags') return route.fulfill({ json: { editor: true, auth: false } });
        if (path.startsWith('/api/tracks/' + id)) return route.fulfill({ json: track });
        if (path === '/api/elevation/preview') return route.fulfill({ status: 503 });
        return route.fulfill({ json: [] });
    });
});

async function reachable(locator: Locator) {
    await expect(locator).toBeInViewport({ ratio: 0.99 });
    await locator.click({ trial: true });
}

for (const viewport of [
    { width: 1024, height: 600 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1440 },
]) {
    test(`desktop editor preserves tools and map with Details and elevation at ${viewport.width}px`, async ({
        page,
    }, info) => {
        await page.setViewportSize(viewport);
        await page.goto('/tracks/' + id + '/edit');
        await page.getByTestId('edit-track-details').click();
        await expect(page.getByTestId('track-name-input')).toHaveValue(track.name);
        await expect(page.getByTestId('edit-track-details')).toHaveAccessibleName(new RegExp(track.name));
        await page.getByTestId('editor-profile-toggle').click();
        await expect(page.getByText('Select to pin · arrows to explore')).toBeVisible();
        await reachable(page.getByRole('slider', { name: 'Explore elevation along route' }));
        await reachable(page.getByRole('button', { name: 'Fit route', exact: true }));
        await reachable(page.getByTestId('top-bar-save'));
        await page.getByTestId('top-bar-overflow-toggle').click();
        await reachable(page.getByRole('button', { name: 'Keyboard shortcuts', exact: false }));
        await page.getByRole('button', { name: 'Keyboard shortcuts', exact: false }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).not.toBeVisible();
        await expect(page.getByTestId('top-bar-overflow-toggle')).toBeFocused();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: info.outputPath(`desktop-${viewport.width}.png`) });
        expect(await page.pageErrors()).toEqual([]);
    });
}

test('keyboard closes More before changing the active editor panel', async ({ page }) => {
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('edit-track-details').click();
    const toggle = page.getByTestId('top-bar-overflow-toggle');
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('top-bar-overflow-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('top-bar-overflow-menu')).toHaveCount(0);
    await expect(toggle).toBeFocused();
    await expect(page.getByTestId('track-name-input')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('track-name-input')).not.toBeVisible();
});

test('desktop route creation keeps text entry independent of drawing shortcuts', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 600 });
    await page.goto('/tracks/new');
    await expect(page.getByText('Add two route points on the map to start.', { exact: true })).toBeVisible();
    await page.keyboard.press('i');
    const name = page.getByTestId('track-name-input');
    await expect(name).toBeFocused();
    await name.pressSequentially('Adventure to the lake');
    await expect(name).toHaveValue('Adventure to the lake');
    await expect(page.getByLabel('Drawing tool', { exact: true })).toHaveValue('routing');
    await page.keyboard.press('Escape');
    await expect(name).not.toBeVisible();
    await page.keyboard.press('d');
    await expect(page.getByLabel('Drawing tool', { exact: true })).toHaveValue('straight');
    await page.keyboard.press('l');
    const points = page.getByTestId('editor-point-controls');
    await points.getByText('Edit points by coordinates', { exact: true }).click();
    for (const [lat, lon] of [
        [56.04, 37.83],
        [56.05, 37.84],
    ]) {
        await points.getByLabel('Latitude', { exact: true }).fill(String(lat));
        await points.getByLabel('Longitude', { exact: true }).fill(String(lon));
        await points.getByRole('button', { name: 'Add point', exact: true }).click();
    }
    await expect(points.getByTestId('anchor-row')).toHaveCount(2);
    await expect(page.getByTestId('top-bar-save')).toBeEnabled();
    await reachable(page.getByRole('button', { name: 'Fit route', exact: true }));
    await page.keyboard.press('e');
    await expect(page.getByTestId('editor-profile')).toBeVisible();
    await points.hover();
    await page.mouse.wheel(0, -1000);
    await reachable(points.getByTestId('anchor-row').first());
    expect(await page.pageErrors()).toEqual([]);
});

test('saving from a text field reports progress and keeps newer edits unsaved', async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/tracks/' + id + '/**', async route => {
        if (route.request().method() !== 'PUT' && route.request().method() !== 'PATCH') return route.fallback();
        await gate;
        return route.fulfill({ json: { ...track, name: 'Current route' } });
    });
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('edit-track-details').click();
    const name = page.getByTestId('track-name-input');
    await name.fill('Current route');
    await name.press('ControlOrMeta+s');
    await expect(page.getByRole('status').filter({ hasText: /^Saving…$/ })).toBeVisible();
    await expect(page.getByTestId('top-bar-save')).toBeDisabled();
    await name.fill('Next route revision');
    release();
    await expect(page.getByRole('status').filter({ hasText: /^Unsaved changes$/ })).toBeVisible();
    await expect(name).toHaveValue('Next route revision');
    await expect(page).toHaveURL(new RegExp('/tracks/' + id + '/edit'));
});

test('oversized UTF-8 names are corrected before sending any save request', async ({ page }) => {
    let writes = 0;
    await page.route('**/api/tracks/**', route => {
        if (['PUT', 'POST', 'PATCH'].includes(route.request().method())) writes++;
        return route.fallback();
    });
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('edit-track-details').click();
    const name = page.getByTestId('track-name-input');
    await name.fill('я'.repeat(129));
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#track-name-error')).toContainText('Shorten');
    await expect(page.getByTestId('top-bar-save')).toBeDisabled();
    await name.press('ControlOrMeta+s');
    await expect(name).toHaveValue('я'.repeat(129));
    expect(writes).toBe(0);
    await name.fill('я'.repeat(128));
    await expect(page.locator('#track-name-error')).toHaveCount(0);
    await expect(page.getByTestId('top-bar-save')).toBeEnabled();
    await name.fill('a'.repeat(255));
    await expect(page.getByTestId('top-bar-save')).toBeEnabled();
});

test('new segments undo separately and saved content returns to Saved', async ({ page }) => {
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('edit-track-details').click();
    const name = page.getByTestId('track-name-input');
    await name.fill(track.name + ' changed');
    await expect(page.getByTestId('top-bar-saved-badge')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('trackly_draft')))).toBe(true);
    await name.fill(track.name);
    await expect(page.getByTestId('top-bar-saved-badge')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('top-bar-saved-badge')).toBeVisible();
    await page.getByTestId('edit-track-details').click();
    await expect(page.getByTestId('draft-banner')).toHaveCount(0);
    expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('trackly_draft')))).toBe(false);
    await page.keyboard.press('Escape');
    await page.keyboard.press('n');
    await page.getByTestId('route-points').click();
    const rows = page.getByTestId('anchor-row');
    await expect(rows).toHaveCount(0);
    await page.getByTestId('left-rail-undo').click();
    await expect(rows).toHaveCount(3);
    await expect(page.getByTestId('top-bar-saved-badge')).toBeVisible();
    await page.getByTestId('left-rail-redo').click();
    await expect(rows).toHaveCount(0);
    await expect(page.getByTestId('top-bar-saved-badge')).toHaveCount(0);
    await page.getByTestId('left-rail-undo').click();
    await page.reload();
    await expect(page.getByTestId('top-bar-saved-badge')).toBeVisible();
    expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('trackly_draft')))).toBe(false);
    await page.getByRole('link', { name: 'Back to map' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('failed saving returns keyboard focus to Retry save', async ({ page }) => {
    await page.route('**/api/tracks/' + id + '/**', (route) =>
        route.request().method() === 'PUT' || route.request().method() === 'PATCH'
            ? route.fulfill({ status: 503 })
            : route.fallback(),
    );
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('edit-track-details').click();
    await page.getByTestId('track-name-input').fill('Current route');
    await page.getByTestId('top-bar-save').click();
    await expect(page.getByRole('button', { name: 'Retry save', exact: true })).toBeFocused();
});

test('a different saved version explains the mismatch and keeps the local edits', async ({ page }) => {
    await page.route('**/api/tracks/' + id + '/pois', (route) => route.fulfill({ json: [] }));
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('edit-track-details').click();
    const name = page.getByTestId('track-name-input');
    await name.fill('Changed route');
    await name.press('Control+s');
    await expect(page.getByRole('button', { name: 'Retry save' })).toBeFocused();
    const notice = page.getByRole('alert').filter({ hasText: 'Save incomplete' });
    await notice.getByText('Save incomplete').click();
    await expect(notice).toContainText('The saved route does not match your edits. Your edits are still here.');
    await expect(name).toHaveValue('Changed route');
});

test('the new segment hint shows its shortcut once', async ({ page }) => {
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('route-points').click();
    await page.locator('summary').filter({ hasText: /^Segments/ }).click();
    await page.getByTestId('add-segment-btn').focus();
    const hint = page.getByRole('tooltip');
    await expect(hint).toHaveAccessibleName('New segment');
    await expect(hint.locator('kbd')).toHaveText('N');
});

test('closing a panel opened by a shortcut returns focus to its tool', async ({ page }) => {
    await page.goto('/tracks/' + id + '/edit');
    await expect(page.getByTestId('top-bar-track-name')).toHaveText(track.name);
    await page.keyboard.press('l');
    await expect(page.getByTestId('editor-point-controls')).toBeVisible();
    await page.getByRole('button', { name: 'Close panel', exact: true }).click();
    await expect(page.getByTestId('route-points')).toBeFocused();
    await page.keyboard.press('l');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('route-points')).toBeFocused();
});
