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

test('shortcut immediately after closing help opens Details', async ({ page }) => {
    await page.goto('/tracks/' + id + '/edit');
    await expect(page.getByTestId('top-bar-track-name')).toHaveText(track.name);
    await page.keyboard.press('Shift+Slash');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(page.getByTestId('track-name-input')).toBeFocused();
});

for (const width of [390, 1366]) {
    test(`segment controls explain the geometry count and label every action at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 768 });
        await page.route('**/api/tracks/' + id + '/simplified', (route) =>
            route.fulfill({
                json: { ...track, waypoints: [track.waypoints[0], track.waypoints[2]] },
            })
        );
        await page.goto('/tracks/' + id + '/edit');
        await page.getByTestId('route-points').click();
        await expect(page.getByText('2 anchors', { exact: true })).toBeVisible();
        await page
            .locator('summary')
            .filter({ hasText: /^Segments/ })
            .click();
        const row = page.getByTestId('segment-item').first();
        await expect(row).toContainText('3 geometry points');
        await expect(row.getByRole('button', { pressed: true })).toHaveAccessibleName(
            /^Active 3 geometry points · .*Day 1/
        );
        await page.getByTestId('add-segment-btn').click();
        await expect(row.locator('button[aria-pressed="false"]')).toHaveAccessibleName(
            /^Select 3 geometry points · .*Day 1/
        );
        for (const action of ['New track', 'Reverse', 'Merge with next', 'Delete']) {
            const button = row.getByRole('button', { name: new RegExp('^' + action) });
            await expect(button).toHaveText(action);
            await button.scrollIntoViewIfNeeded();
            await reachable(button);
            const rect = await button.boundingBox();
            expect(rect?.height).toBeGreaterThanOrEqual(44);
        }
        const panel = page.getByTestId('editor-left-panel');
        expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    });
}

test('segment edits persist across panel changes and merge targets the clicked pair', async ({ page }) => {
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('route-points').click();
    await page
        .locator('summary')
        .filter({ hasText: /^Segments/ })
        .click();
    const add = page.getByTestId('add-segment-btn');
    await add.click();
    await add.click();
    const rows = page.getByTestId('segment-item');
    await expect(rows).toHaveCount(3);
    await page.getByLabel('Segment 1 name').fill('Pine ridge');
    await page.getByLabel('Segment 1 color').fill('#cc5533');
    await page.getByLabel('Segment 3 name').fill('Summit');
    await page.getByRole('button', { name: 'Close panel' }).click();
    await page.getByTestId('route-points').click();
    await expect(page.getByLabel('Segment 1 name')).toHaveValue('Pine ridge');
    await expect(page.getByLabel('Segment 1 color')).toHaveValue('#cc5533');
    await rows.first().getByTestId('join-segment-btn').click();
    await expect(rows).toHaveCount(2);
    await expect(page.getByLabel('Segment 2 name')).toHaveValue('Summit');
    await expect(page.getByText('Segments merged', { exact: true })).toBeVisible();
    expect(await page.pageErrors()).toEqual([]);
});

test('public creation names the chosen segment even while another segment is active', async ({ page }) => {
    await page.route('**/api/tracks/' + id + '/simplified', (route) =>
        route.fulfill({
            json: {
                ...track,
                geom_geojson: {
                    type: 'MultiLineString',
                    coordinates: [...track.geom_geojson.coordinates, ...track.geom_geojson.coordinates],
                },
                segment_meta: [{ name: 'Forest' }, { name: 'Summit' }],
            },
        })
    );
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('route-points').click();
    const rows = page.getByTestId('segment-item');
    await expect(rows.first().getByRole('button', { pressed: true })).toBeVisible();
    await rows.last().getByTestId('new-track-from-segment-btn').click();
    const dialog = page.getByRole('dialog', { name: 'Create a public track?' });
    await expect(dialog).toContainText('Segment 2');
    await expect(dialog).toContainText('Summit');
    await expect(dialog).toHaveAccessibleDescription(/Anyone.*Segment 2 · Summit/);
    await expect(dialog).not.toContainText('Forest');
});

test('keyboard focus stays on a segment selector when a row action disappears', async ({ page }) => {
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('route-points').click();
    await page
        .locator('summary')
        .filter({ hasText: /^Segments/ })
        .click();
    const add = page.getByTestId('add-segment-btn');
    const rows = page.getByTestId('segment-item');
    await add.click();
    await add.click();
    await rows.last().getByRole('button', { name: 'Delete segment' }).press('Enter');
    await expect(rows).toHaveCount(2);
    await expect(rows.last().getByRole('button', { pressed: true })).toBeFocused();
    await rows.first().getByTestId('join-segment-btn').press('Enter');
    await expect(rows).toHaveCount(1);
    await expect(rows.first().getByRole('button', { pressed: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Segment 1 name')).toBeFocused();
});

test('the new segment hint shows its shortcut once', async ({ page }) => {
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('route-points').click();
    await page
        .locator('summary')
        .filter({ hasText: /^Segments/ })
        .click();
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

test('creating a public track from a private segment explains copied details before writing', async ({ page }) => {
    let writes = 0;
    await page.route('**/api/tracks/' + id + '/simplified', (route) =>
        route.fulfill({ json: { ...track, is_public: false } })
    );
    await page.route('**/api/tracks/create', (route) => {
        if (route.request().method() === 'POST') {
            writes++;
            return route.fulfill({ status: 503 });
        }
        return route.fallback();
    });
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('route-points').click();
    await page
        .locator('summary')
        .filter({ hasText: /^Segments/ })
        .click();
    const action = page.getByTestId('new-track-from-segment-btn').first();
    await action.click();
    const dialog = page.getByRole('dialog', { name: 'Create a public track?' });
    await expect(dialog).toContainText('Anyone will be able to view');
    await expect(dialog).toContainText('description and categories');
    expect(writes).toBe(0);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(action).toBeFocused();
    expect(writes).toBe(0);
    await action.click();
    await dialog.getByRole('button', { name: 'Create public track', exact: true }).click();
    await expect.poll(() => writes).toBe(1);
    await expect(page.getByText(/Check your tracks before trying again\./)).toHaveCount(1);
    await expect(page.getByText(/HTTP 503|Segment export error/)).toHaveCount(0);
});

test('a failed copy leaves the route open with one actionable message', async ({ page }) => {
    await page.route('**/api/tracks/' + id + '/duplicate', (route) => route.fulfill({ status: 500 }));
    await page.goto('/tracks/' + id + '/edit');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Route tools', exact: true }).click();
    await page.getByTestId('duplicate-track-btn').click();
    await expect(page.getByText(/Check your tracks before trying again\./)).toHaveCount(1);
    await expect(page.getByText(/HTTP 500|Duplicate error/)).toHaveCount(0);
    await expect(page.getByTestId('top-bar-track-name')).toHaveText(track.name);
});

test('an empty segment explains the point requirement without asking to publish', async ({ page }) => {
    await page.goto('/tracks/' + id + '/edit');
    await page.getByTestId('route-points').click();
    await page
        .locator('summary')
        .filter({ hasText: /^Segments/ })
        .click();
    await page.getByTestId('add-segment-btn').click();
    await expect(page.getByTestId('new-track-from-segment-btn').last()).toBeDisabled();
    await expect(page.getByRole('dialog', { name: 'Create a public track?' })).toHaveCount(0);
    await expect(page.getByText('Add 2 points to create a track or reverse this segment.')).toBeVisible();
});
