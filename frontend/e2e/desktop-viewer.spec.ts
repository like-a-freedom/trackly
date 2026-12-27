import { test, expect, type Page } from '@playwright/test';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const longName = 'A long route beside the river and through the forest';
const track = {
    id,
    name: longName,
    description: 'Along the river, across the forest and back to the village.',
    categories: ['walking'],
    length_km: 2.5,
    duration_seconds: 4810,
    elevation_gain: 120,
    elevation_loss: 100,
    elevation_min: 100,
    elevation_max: 220,
    elevation_profile: [100, 220, 120],
    geom_geojson: {
        type: 'MultiLineString',
        coordinates: [
            [
                [37.83, 56.04],
                [37.84, 56.05],
                [37.85, 56.06],
            ],
        ],
    },
    created_at: '2026-10-05T00:00:00Z',
    is_public: true,
};
async function installFixture(
    page: Page,
    baseURL: string,
    owner: boolean,
    missing = false,
    gate: Promise<void> = Promise.resolve(),
) {
    const origin = new URL(baseURL).origin;
    await page.route('**/api/**', async (route) => {
        const u = new URL(route.request().url());
        if (u.pathname === '/api/feature-flags') return route.fulfill({ json: { editor: true, auth: false } });
        if (u.pathname.endsWith('/pois') || u.pathname.endsWith('/distance-markers'))
            return route.fulfill({ json: [] });
        if (u.pathname.startsWith('/api/tracks/' + id)) {
            await gate;
            return route.fulfill(
                missing ? { status: 404, json: { error: 'Track not found' } } : { json: { ...track, is_owner: owner } },
            );
        }
        return route.fulfill({ json: { type: 'FeatureCollection', features: [] } });
    });
    await page.route(/^https?:\/\//, (route) =>
        new URL(route.request().url()).origin === origin
            ? route.fallback()
            : route.fulfill({
                  contentType: 'image/svg+xml',
                  body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#eef2ec"/></svg>',
              }),
    );
}
for (const viewport of [
    { width: 1024, height: 600 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1440 },
]) {
    test(`desktop viewer keeps actions reachable while reading at ${viewport.width}`, async ({
        page,
        baseURL,
    }, info) => {
        await page.setViewportSize(viewport);
        await installFixture(page, baseURL!, true);
        await page.goto('/track/' + id);
        const panel = page.locator('.track-detail-flyout');
        await expect(panel.locator('.elevation-chart-container canvas')).toBeVisible();
        const content = panel.locator('.flyout-content');
        expect((await content.boundingBox())!.width).toBeLessThanOrEqual(1600);
        await panel.getByRole('heading', { name: 'Track info', exact: true }).scrollIntoViewIfNeeded();
        for (const name of ['More track actions', 'Collapse panel', 'Close panel']) {
            const action = panel.getByRole('button', { name, exact: true });
            await expect(action).toBeInViewport({ ratio: 0.999 });
            expect(
                await action.evaluate((el) => {
                    const r = el.getBoundingClientRect();
                    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
                }),
            ).toBe(true);
        }
        const category = panel.getByRole('button', { name: 'Edit categories', exact: true });
        await category.focus();
        for (let step = 0; step < 12; step++) {
            await page.keyboard.press('Shift+Tab');
            const focused = page.locator(':focus');
            if (await focused.evaluate((el) => !el.closest('.track-detail-flyout'))) break;
            if (await focused.evaluate((el) => el.matches('button,input,textarea,a'))) {
                await expect(focused).toBeInViewport({ ratio: 0.999 });
                await expect
                    .poll(() =>
                        focused.evaluate((el) => {
                            const r = el.getBoundingClientRect();
                            return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
                        }),
                    )
                    .toBe(true);
            }
        }
        await page.screenshot({ path: info.outputPath('desktop-lower-content.png'), animations: 'disabled' });
    });
}
for (const viewport of [
    { width: 1024, height: 600 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 2560, height: 1440 },
]) {
    test(`desktop viewer retains edits and keyboard exploration at ${viewport.width}`, async ({
        page,
        baseURL,
    }, info) => {
        await page.setViewportSize(viewport);
        await installFixture(page, baseURL!, true);
        await page.goto('/track/' + id);
        const panel = page.locator('.track-detail-flyout');
        await page.route('**/api/tracks/' + id + '/name', (route) =>
            route.fulfill({ status: 503, json: { error: 'Unavailable' } }),
        );
        await page.route('**/api/tracks/' + id + '/description', (route) =>
            route.fulfill({ status: 503, json: { error: 'Unavailable' } }),
        );
        await panel.getByRole('button', { name: 'Edit track name', exact: true }).click();
        const name = panel.getByRole('textbox', { name: 'Track name', exact: true });
        await expect(name).toBeFocused();
        await name.fill('A new name preserved during an outage');
        if (viewport.width === 1366) await panel.locator('.edit-name-actions .save-btn').click();
        else await name.press('Enter');
        await expect(panel.getByRole('alert')).toBeInViewport({ ratio: 0.999 });
        await expect(panel.getByRole('alert')).toContainText('Try Save again');
        await expect(name).toHaveValue('A new name preserved during an outage');
        await expect(name).toBeFocused();
        await name.press('Escape');
        await panel.getByRole('button', { name: 'Edit description', exact: true }).click();
        const desc = panel.getByRole('textbox', { name: 'Track description', exact: true });
        await desc.fill('A long route description. '.repeat(24));
        if (viewport.width === 1366) await panel.locator('.edit-description-actions .save-btn').click();
        else await desc.press('Control+Enter');
        await expect(panel.getByRole('alert')).toBeInViewport({ ratio: 0.999 });
        await expect(panel.getByRole('alert')).toContainText('Try Save again');
        await expect(desc).toHaveValue('A long route description. '.repeat(24));
        await expect(desc).toBeFocused();
        await expect.poll(async () => desc.evaluate(element => {
            const header = element.closest('.flyout-content')!.querySelector('.track-header')!;
            return element.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
        })).toBeGreaterThanOrEqual(4);
        await page.screenshot({ path: info.outputPath('description-error.png'), animations: 'disabled' });
        await expect(panel.getByRole('button', { name: 'Close panel', exact: true })).toBeInViewport({ ratio: 0.999 });
        await desc.press('Escape');
        await expect(panel.getByRole('button', { name: 'Edit description', exact: true })).toBeFocused();
        await page.mouse.move(10, 10);
        const profile = panel.getByRole('group', { name: /profile. Use arrow keys/ });
        await profile.focus();
        await expect(profile).toBeFocused();
        await expect(page.getByRole('tooltip', { includeHidden: false })).toHaveCount(0);
        await profile.press('ArrowRight');
        await profile.press('Enter');
        await expect(panel.getByTestId('profile-position')).toContainText('Pinned');
        await profile.press('Escape');
        await expect(panel.getByTestId('profile-position')).not.toContainText('Pinned');
        await panel.getByRole('button', { name: 'More track actions', exact: true }).click();
        const exp = panel.getByRole('button', { name: 'Export GPX', exact: true });
        await expect(exp).toBeVisible();
        await exp.press('Escape');
        await expect(panel.getByRole('button', { name: 'More track actions', exact: true })).toBeFocused();
        await page.screenshot({ path: info.outputPath(`desktop-${viewport.width}.png`), animations: 'disabled' });
        expect(await page.pageErrors()).toEqual([]);
    });
}

for (const owner of [true, false]) {
    test(`desktop More previews available commands for the ${owner ? 'owner' : 'guest'}`, async ({ page, baseURL }) => {
        await installFixture(page, baseURL!, owner);
        await page.goto('/track/' + id);
        const more = page.getByRole('button', { name: 'More track actions' });
        await more.focus();
        const hint = page.getByRole('tooltip');
        await expect(hint).toContainText('Export GPX');
        await expect(hint).toContainText('Distance markers');
        if (owner) await expect(hint).toContainText('Delete track');
        else await expect(hint).not.toContainText('Delete track');
        await expect(hint).toBeInViewport({ ratio: 0.99 });
        const actions = page.locator('.track-actions button');
        const styles = await actions.evaluateAll((buttons) => buttons.map((button) => {
            const { borderWidth, color, fontSize, fontWeight, height } = getComputedStyle(button);
            return { borderWidth, color, fontSize, fontWeight, height };
        }));
        for (const style of styles) expect(style).toEqual(styles[0]);
    });
}

test('expanded long private titles leave the desktop detail body reachable', async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width: 1024, height: 600 });
    await installFixture(page, baseURL!, true);
    const name = 'A journey beside the river through the ancient forest and back to the village. '
        .repeat(4)
        .slice(0, 255);
    await page.route('**/api/tracks/' + id + '**', (route) =>
        new URL(route.request().url()).pathname === '/api/tracks/' + id
            ? route.fulfill({ json: { ...track, name, is_owner: true, is_public: false } })
            : route.fallback(),
    );
    await page.goto('/track/' + id);
    const panel = page.locator('.track-detail-flyout');
    const title = panel.locator('button.track-title');
    await expect(title).toHaveAttribute('aria-expanded', 'false');
    await title.click();
    await panel.getByRole('button', { name: 'More track actions', exact: true }).click();
    await expect(title).toHaveAttribute('aria-expanded', 'true');
    const metadata = panel.getByRole('heading', { name: 'Track info', exact: true });
    await metadata.scrollIntoViewIfNeeded();
    await expect
        .poll(() =>
            metadata.evaluate((el) => {
                const box = el.getBoundingClientRect();
                return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
            }),
        )
        .toBe(true);
    const chart = panel.locator('.elevation-chart-container canvas');
    await chart.scrollIntoViewIfNeeded();
    await expect
        .poll(() =>
            chart.evaluate((el) => {
                const box = el.getBoundingClientRect();
                return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
            }),
        )
        .toBe(true);
    await page.screenshot({ path: info.outputPath('expanded-private-title.png'), animations: 'disabled' });
    await title.scrollIntoViewIfNeeded();
    await title.click();
    await expect(title).toHaveAttribute('aria-expanded', 'false');
    await expect(panel.locator('.track-header')).toHaveCSS('position', 'sticky');
});
