import { test, expect, type Page } from '@playwright/test';
import { revealTarget } from './helpers/surfaceTargets';

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const longName = 'A long route beside the river and through the forest';
const track = {
    id,
    name: longName,
    description: 'Along the river, across the forest and back to the village.',
    categories: ['walking'],
    length_km: 2.5,
    duration_seconds: 1800,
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
                missing
                    ? { status: 404, json: { error: 'Track not found' } }
                    : { json: { ...track, is_owner: owner } },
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
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
    { width: 1280, height: 800 },
])
    for (const owner of [false, true]) {
        test(`track surfaces preserve ${owner ? 'owner' : 'guest'} tasks at ${viewport.width}px`, async ({
            page,
            baseURL,
        }, info) => {
            await page.setViewportSize(viewport);
            await installFixture(page, baseURL!, owner);
            await page.goto('/track/' + id);
            const panel = page.locator('.track-detail-flyout');
            await expect(panel.getByRole('heading', { name: longName, exact: true })).toBeVisible();
            await page.screenshot({ path: info.outputPath('overview.png'), animations: 'disabled' });
            const surface = await panel.evaluate((el) => {
                const s = getComputedStyle(el);
                const token = document.createElement('span');
                token.style.backgroundColor = 'var(--color-surface)';
                el.appendChild(token);
                const bg = getComputedStyle(token).backgroundColor;
                token.remove();
                return { background: s.backgroundColor, expected: bg, radius: s.borderTopLeftRadius };
            });
            expect(surface.background).toBe(surface.expected);
            expect(surface.radius).toBe('12px');
            for (const name of ['Share track', 'More track actions', 'Collapse panel', 'Close panel'])
                await revealTarget(panel.getByRole('button', { name, exact: true }));
            const more = panel.getByRole('button', { name: 'More track actions', exact: true });
            await more.click();
            await revealTarget(panel.getByRole('button', { name: 'Export GPX', exact: true }));
            await revealTarget(panel.getByRole('button', { name: 'Distance markers', exact: true }));
            if (owner) await revealTarget(panel.getByRole('button', { name: 'Delete track', exact: true }));
            await more.press('Escape');
            await expect(more).toBeFocused();
            await expect(panel.getByRole('button', { name: 'Export GPX', exact: true })).toBeHidden();
            if (owner) {
                await revealTarget(panel.getByRole('button', { name: 'Edit track name', exact: true }));
                await panel.getByRole('button', { name: 'Edit track name', exact: true }).click();
                const input = panel.getByRole('textbox', { name: 'Track name', exact: true });
                await expect(input).toBeFocused();
                await input.fill('Temporary name');
                await page.screenshot({ path: info.outputPath('name-edit.png'), animations: 'disabled' });
                await input.press('Escape');
                await expect(panel.getByRole('button', { name: 'Edit track name', exact: true })).toBeFocused();
                await expect(panel.getByRole('heading', { name: longName, exact: true })).toBeVisible();
                await revealTarget(panel.getByRole('button', { name: 'Edit description', exact: true }));
                await panel.getByRole('button', { name: 'Edit description', exact: true }).click();
                const description = panel.locator('textarea');
                await expect(description).toBeFocused();
                await description.fill('Temporary description');
                await page.screenshot({ path: info.outputPath('description-edit.png'), animations: 'disabled' });
                await description.press('Escape');
                await expect(panel.getByRole('button', { name: 'Edit description', exact: true })).toBeFocused();
                await expect(panel.getByText(track.description, { exact: true })).toBeVisible();
            } else
                await expect(panel.getByRole('button', { name: 'Edit track name', exact: true })).toHaveCount(0);
            const miles = panel.getByRole('button', { name: 'miles', exact: true });
            await revealTarget(miles);
            await miles.click();
            await expect(miles).toHaveAttribute('aria-pressed', 'true');
            const hide = panel.getByRole('button', { name: 'Hide profile', exact: true });
            await hide.scrollIntoViewIfNeeded();
            await revealTarget(hide);
            await hide.click();
            await expect(panel.locator('.elevation-chart-container')).toBeHidden();
            await panel.getByRole('button', { name: 'Show profile', exact: true }).click();
            await expect(panel.locator('.elevation-chart-container')).toBeVisible();
            await panel.locator('.elevation-chart-container').scrollIntoViewIfNeeded();
            await page.screenshot({ path: info.outputPath('profile.png'), animations: 'disabled' });
            const { default: AxeBuilder } = await import('@axe-core/playwright');
            const result = await new AxeBuilder({ page })
                .include('.track-detail-flyout')
                .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
                .analyze();
            expect(result.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual([]);
            await panel.getByRole('button', { name: 'Collapse panel', exact: true }).click();
            const expand = page.getByRole('button', { name: 'Expand panel', exact: true });
            await revealTarget(expand);
            await expand.click();
            await expect(panel.getByRole('heading', { name: longName, exact: true })).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
                viewport.width,
            );
            if (owner) {
                await panel.getByRole('button', { name: 'Edit track geometry', exact: true }).click();
                await expect(page).toHaveURL(new RegExp('/tracks/' + id + '/edit$'));
            } else {
                await panel.getByRole('button', { name: 'Close panel', exact: true }).click();
                await expect(page).toHaveURL(new URL('/', baseURL).href);
            }
        });
    }

for (const viewport of [
    { width: 320, height: 568 },
    { width: 1280, height: 800 },
]) {
    test(
        'track loading and missing states preserve recovery at ' + viewport.width + 'px',
        async ({ page, baseURL }, info) => {
            await page.setViewportSize(viewport);
            let release!: () => void;
            const gate = new Promise<void>((resolve) => {
                release = resolve;
            });
            await installFixture(page, baseURL!, false, true, gate);
            await page.goto('/track/' + id);
            await expect(page.getByRole('status').filter({ hasText: 'Loading track...' })).toBeVisible();
            await page.screenshot({ path: info.outputPath('loading.png'), animations: 'disabled' });
            release();
            await expect(page.getByRole('heading', { name: 'Track not found', exact: true })).toBeVisible();
            const recover = page.getByRole('button', { name: 'Go to Home', exact: true });
            await revealTarget(recover);
            await expect(recover).toHaveClass(/ui-primary/);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
                viewport.width,
            );
            await page.screenshot({ path: info.outputPath('missing.png'), animations: 'disabled' });
            await recover.click();
            await expect(page).toHaveURL(new URL('/', baseURL).href);
        },
    );
}

test('failed GPX export explains how to retry and clears on a successful download', async ({ page, baseURL }) => {
    await installFixture(page, baseURL!, false);
    await page.route('**/api/tracks/*/export', r => r.fulfill({ status: 500, body: 'private error' }));
    await page.goto('/track/' + id);
    await page.getByRole('button', { name: 'More track actions' }).click();
    const download = page.getByRole('button', { name: 'Export GPX' });
    await download.click();
    const alert = page.getByRole('alert').filter({ hasText: 'Could not export GPX' });
    await expect(alert).toBeInViewport();
    await expect(alert).not.toContainText('private error');
    await page.route('**/api/tracks/*/export', r => r.fulfill({ body: '<gpx/>', contentType: 'application/gpx+xml' }));
    const saved = page.waitForEvent('download');
    await download.click();
    expect((await saved).suggestedFilename()).toMatch(/\.gpx$/);
    await expect(alert).toHaveCount(0);
});

test('share reports the actual clipboard result, including denied fallback', async ({ page, baseURL }) => {
    await installFixture(page, baseURL!, true);
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', { value: undefined });
        document.execCommand = () => false;
    });
    await page.goto('/track/' + id);
    const share = page.getByRole('button', { name: 'Share track' });
    await share.click();
    await expect(page.getByRole('alert')).toContainText('Copy the link from the address bar');
    await expect(page.locator('body > textarea')).toHaveCount(0);
    await page.evaluate(() => { document.execCommand = () => true; });
    await share.click();
    await expect(share).toContainText('Copied');
    await expect(page.getByRole('alert')).toHaveCount(0);
});

test('multi-sensor profile names the available series without a wall of buttons', async ({ page, baseURL }, info) => {
    await installFixture(page, baseURL!, false);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.route(url => url.pathname === '/api/tracks/' + id, r => r.fulfill({ json: {
        ...track, hr_data: [120,140,130], temp_data: [16,18,17], pace_data: [360,320,350],
        slope_segments: [{ distance_m: 0, length_m: 2500, slope_percent: 3 }],
    } }));
    await page.goto('/track/' + id);
    const profile = page.getByRole('combobox', { name: 'Profile' });
    await expect(profile).toBeVisible();
    await profile.selectOption('both');
    await expect(profile).toHaveValue('both');
    await expect(page.getByText('Elevation, heart rate, temperature and pace', { exact: true })).toBeVisible();
    await profile.selectOption('temperature');
    await expect(profile).toHaveValue('temperature');
    await expect(page.getByRole('heading', { name: 'Track profile', exact: true })).toBeVisible();
    await revealTarget(profile);
    await page.screenshot({path:info.outputPath('sensors.png')});
    await expect(page.locator('.track-detail-flyout').getByRole('button',{name:'Both'})).toHaveCount(0);
});

test('guests can read the entire title on touch and toggle it with the keyboard', async ({ page, baseURL }, info) => {
    await installFixture(page, baseURL!, false);
    await page.setViewportSize({ width: 390, height: 844 });
    const name = longName + ' returning clockwise via the lake and the south ridge';
    await page.route(url => url.pathname === '/api/tracks/' + id, r => r.fulfill({ json: { ...track, name } }));
    await page.goto('/track/' + id);
    const heading = page.getByRole('heading', { name, exact: true });
    const toggle = heading.getByRole('button');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await revealTarget(toggle);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const text = heading.locator('.track-title-text');
    expect(await text.evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    await page.screenshot({path: info.outputPath('full-route-title.png')});
    await toggle.press('Enter');
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await page.setViewportSize({ width: 1750, height: 800 });
    await expect(heading.getByRole('button')).toHaveCount(0);
});
