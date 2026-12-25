import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectTarget } from './helpers/surfaceTargets';

const route = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'Лесной маршрут',
    length_km: 8.5,
    categories: ['walking', 'hiking'],
    elevation_gain: 124,
};

async function openMap(page: Page) {
    await page.route('**/api/**', (request) => {
        const path = new URL(request.request().url()).pathname;
        if (path === '/api/feature-flags') return request.fulfill({ json: { auth: false, editor: true } });
        if (path === '/api/tracks/search') {
            return request.fulfill({
                json: Array.from({ length: 14 }, (_, i) => ({
                    ...route,
                    id: String(i),
                    name: route.name + ' ' + (i + 1),
                })),
            });
        }
        return request.fulfill({
            json: {
                type: 'FeatureCollection',
                features: [
                    {
                        type: 'Feature',
                        properties: route,
                        geometry: {
                            type: 'LineString',
                            coordinates: [
                                [37.83, 56.04],
                                [37.84, 56.05],
                            ],
                        },
                    },
                ],
            },
        });
    });
    await page.goto('/?lat=56.05&lng=37.839&zoom=14');
    await expect(page.locator('.search-button')).toBeVisible();
}

for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
    [1280, 800],
]) {
    test(`map controls, filters and import share a grid at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await openMap(page);
        const filters = page.locator('.track-filter-control');
        const trigger = page.locator('.filter-button-compact');
        if (width > 640) await filters.getByRole('button', { name: 'Collapse filters' }).click();
        await expect(trigger).toBeVisible();
        const actions = page.locator(
            '.map-controls-overlay button, .filter-button-compact, .upload-button-compact',
        );
        await expect(actions).toHaveCount(7);
        for (const action of await actions.all()) await expectTarget(action);
        const search = await page.locator('.search-button').boundingBox();
        const create = await page.getByTestId('map-create-route').boundingBox();
        const toggle = await trigger.boundingBox();
        expect(create!.x - search!.x - search!.width).toBeCloseTo(8);
        expect(create!.y).toBeCloseTo(search!.y);
        expect(toggle!.y).toBeCloseTo(search!.y);
        expect(create!.x + create!.width + 4).toBeLessThanOrEqual(toggle!.x);

        await trigger.click();
        await expectTarget(page.locator('.geolocation-button'));
        if (height === 390) await expect(filters).toHaveCSS('background-attachment', /local, scroll/);
        const categoryTops = (panel: Locator) =>
            panel
                .locator('.track-tag-option')
                .evaluateAll((nodes) => nodes.map((el) => Math.round(el.getBoundingClientRect().top)));
        if (width === 320) {
            const reset = filters.getByRole('button', { name: 'Reset', exact: true });
            await expect(reset).toBeInViewport({ ratio: 1, timeout: 1000 });
        }
        const [first, second] = await categoryTops(filters);
        expect(first).toBeDefined();
        expect(second).toBe(first);
        const options = filters.getByRole('button', { name: 'Toggle filter options' });
        await expectTarget(options);
        await options.click();
        await expect(options).toHaveAttribute('aria-expanded', 'true');
        await expectTarget(filters.locator('.collapse-btn'));
        const reset = filters.getByRole('button', { name: 'Reset', exact: true });
        await reset.scrollIntoViewIfNeeded();
        await expectTarget(reset);
        await expectTarget(filters.locator('.collapse-btn'));
        await page.locator('.upload-button-compact').click();
        const upload = page.locator('.upload-form-expanded');
        await expect(upload).toBeVisible();
        await expectTarget(page.locator('.zoom-btn').first());
        if (height === 390) await expect(upload).toHaveCSS('background-attachment', /local, scroll/);
        const metrics = (panel: Locator) =>
            panel.evaluate((el) => {
                const css = getComputedStyle(el);
                return [css.backgroundColor, css.borderRadius, css.boxShadow, css.borderTopColor];
            });
        const uploadStyle = await metrics(upload);
        await page.getByLabel('Choose GPX or KML track').setInputFiles({
            name: 'Участок_с_длинным_названием_у_водохранилища.gpx',
            mimeType: 'application/gpx+xml',
            buffer: Buffer.from('<gpx/>'),
        });
        expect(new Set(await categoryTops(upload)).size).toBe(3);
        await page.getByRole('checkbox', { name: 'Walking' }).check();
        const submit = page.getByRole('button', { name: 'Upload track', exact: true });
        await submit.scrollIntoViewIfNeeded();
        await expectTarget(submit);
        await expectTarget(page.locator('.collapse-button'));
        expect(await upload.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        await page.route('**/api/tracks/upload', (req) => req.fulfill({ status: 201, json: { id: route.id } }));
        await submit.click();
        await expectTarget(upload.getByRole('button', { name: 'View track', exact: true }));
        await expectTarget(upload.getByRole('button', { name: 'Copy track link', exact: true }));
        await trigger.click();
        expect(await metrics(filters)).toEqual(uploadStyle);
        await page.locator('.search-button').click();
        expect(await metrics(page.getByRole('dialog'))).toEqual(uploadStyle);
    });
}

test('search always shows the selected result and keeps the input active', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 360 });
    await openMap(page);
    const trigger = page.locator('.search-button');
    await trigger.click();
    const input = page.getByRole('textbox');
    await input.fill('Лес');
    const active = page.getByRole('option', { selected: true });
    await expect(active.locator('.track-name')).toHaveText('Лесной маршрут 1');
    await input.press('ArrowUp');
    await expect(active.locator('.track-name')).toHaveText('Лесной маршрут 14');
    await expect(active).toBeInViewport({ ratio: 1 });
    await expect(input).toHaveAttribute('aria-activedescendant', 'search-result-13');
    await expect(input).toBeFocused();
    await expectTarget(page.getByRole('button', { name: 'Clear search query' }));
    await input.press('ArrowDown');
    await expect(active).toBeInViewport({ ratio: 1 });
    await input.press('Escape');
    await expect(trigger).toBeFocused();
});

test('location error can be dismissed on a small map', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.addInitScript(() => Object.defineProperty(navigator, 'geolocation', { value: undefined }));
    await openMap(page);
    await page.locator('.geolocation-button').click();
    const dismiss = page.getByRole('button', { name: 'Dismiss notification' });
    await expectTarget(dismiss);
    await dismiss.click();
    await expect(dismiss).toHaveCount(0);
});

test('map row avoids overlap with large text and keeps previously reachable zoom controls', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openMap(page);
    await page.addStyleTag({ content: 'html {font-size:125% !important;}' });
    const create = await page.getByTestId('map-create-route').boundingBox();
    const filters = page.locator('.filter-button-compact');
    const toggle = await filters.boundingBox();
    expect(create!.x + create!.width + 4).toBeLessThanOrEqual(toggle!.x);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addStyleTag({ content: 'html {font-size:100% !important;}' });
    await filters.click();
    await expectTarget(page.getByRole('button', { name: 'Zoom in', exact: true }));
});

test('route preview stays inside the map near the right edge', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 568 });
    await openMap(page);
    const canvas = page.locator('.leaflet-overlay-pane canvas').first();
    await expect(canvas).toBeVisible();
    await expect(async () => {
        await page.mouse.move(258, 284);
        await page.mouse.move(181, 330, { steps: 24 });
        await expect(page.locator('.custom-tooltip')).toContainText(route.name, { timeout: 500 });
    }).toPass({ timeout: 3000 });
    const preview = page.locator('.custom-tooltip');
    await expect(preview).toBeInViewport({ ratio: 1, timeout: 800 });
    await expect(preview).toHaveCSS('pointer-events', 'none');
});

for (const width of [320, 1280]) {
    test(`map hints leave the whole toolbar visible at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 568 });
        await openMap(page);
        const tools = page.locator('.map-controls-overlay button');
        await expect(tools).toHaveCount(5);
        for (const tool of await tools.all()) {
            await tool.focus();
            const hint = page.getByRole('tooltip');
            await expect(hint).toHaveText((await tool.getAttribute('aria-label'))!);
            await expect(hint).toBeInViewport({ ratio: 0.999 });
            const overlap = await hint.evaluate((element) => {
                const tip = element.getBoundingClientRect();
                return Array.from(document.querySelectorAll('.map-controls-overlay button'))
                    .filter((button) => {
                        const rect = button.getBoundingClientRect();
                        return tip.left < rect.right && tip.right > rect.left && tip.top < rect.bottom && tip.bottom > rect.top;
                    })
                    .map((button) => button.getAttribute('aria-label'));
            });
            expect(overlap).toEqual([]);
        }
    });
}
