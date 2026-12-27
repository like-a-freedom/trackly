import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectTarget } from './helpers/surfaceTargets';

const route = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'Лесной маршрут',
    length_km: 8.5,
    categories: ['walking', 'hiking'],
    elevation_gain: 124,
};

test('filter slider touch areas preserve small handles and keyboard adjustments', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openMap(page);
    await page.locator('.filter-button-compact').click();
    await page.getByRole('button', { name: 'Toggle filter options' }).click();
    const handle = page.getByRole('slider').first();
    const area = handle.locator('.slider-touch-area');
    await expect(area).toHaveCSS('width', '44px');
    await expect(area).toHaveCSS('height', '44px');
    await expect(handle).toHaveCSS('width', '20px');
    await area.click({ position: { x: 4, y: 22 } });
    await expect(handle).toBeFocused();
    const upperArea = page.getByRole('slider').nth(1).locator('.slider-touch-area');
    await upperArea.click({ position: { x: 40, y: 22 } });
    await expect(page.getByRole('slider').nth(1)).toBeFocused();
    const before = await handle.getAttribute('aria-valuenow');
    await handle.focus();
    await page.keyboard.press('ArrowRight');
    await expect(handle).not.toHaveAttribute('aria-valuenow', before!);
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowLeft');
    const upper = page.getByRole('slider').nth(1);
    await upper.focus();
    const high = await upper.getAttribute('aria-valuenow');
    await page.keyboard.press('ArrowLeft');
    await expect(upper).not.toHaveAttribute('aria-valuenow', high!);
    await expect(upper).toBeFocused();
});

async function openMap(page: Page) {
    await page.route('**/api/**', (request) => {
        const path = new URL(request.request().url()).pathname;
        if (path === '/api/feature-flags') return request.fulfill({ json: { auth: false, editor: true } });
        if (path === '/api/tracks/search') {
            return request.fulfill({
                json: Array.from({ length: 14 }, (_, i) => ({
                    ...route,
                    id: String(i),
                    categories: ['mtb', 'hiking'],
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
        await expect(page.getByRole('tooltip', { name: 'Filter options' })).toBeHidden({ timeout: 500 });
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
        await expect(page.getByRole('dialog')).toHaveCSS('background-color', uploadStyle[0]);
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
            await expect(hint).toHaveAccessibleName((await tool.getAttribute('aria-label'))!);
            if (width === 1280 && await tool.getAttribute('aria-keyshortcuts') === '/') {
                await expect(hint.locator('kbd')).toBeVisible();
                await expect(hint.locator('kbd')).toHaveText('/');
            }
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

test('development map fixture can render without a tile provider', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/feature-flags', route => route.fulfill({ json: { auth: false, editor: false } }));
    await page.goto('/e2e-test');
    await expect(page.getByRole('heading', { name: 'Track E2E Test Route' })).toBeAttached();
    await expect(page.locator('.leaflet-overlay-pane canvas').first()).toBeAttached();
    expect(errors).toEqual([]);
});

test('the upload collapse hint stays inside the panel in wide landscape', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await openMap(page);
    await page.getByRole('button', { name: 'Upload file' }).press('Enter');
    const collapse = page.getByRole('button', { name: 'Collapse upload form' });
    await collapse.focus();
    const hint = page.getByRole('tooltip');
    await expect(hint).toBeInViewport({ ratio: 0.99 });
    expect((await hint.boundingBox())!.y).toBeGreaterThanOrEqual((await page.locator('.upload-form-expanded').boundingBox())!.y);
});

test('toolbar hints leave open filter controls clear on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openMap(page);
    await page.getByRole('button', { name: 'Show filters' }).click();
    await page.getByRole('button', { name: 'Toggle filter options' }).click();
    const panel = page.locator('#track-filter-panel');
    for (const tool of await page.locator('.map-controls-overlay button').all()) {
        await tool.focus();
        await expect(tool).toHaveAccessibleName(/.+/);
        const clear = await panel.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            const tip = document.querySelector('[role=tooltip]:popover-open')?.getBoundingClientRect();
            return !tip?.width || tip.left >= rect.right || tip.right <= rect.left || tip.top >= rect.bottom || tip.bottom <= rect.top;
        });
        expect(clear).toBe(true);
    }
});

test('filter readouts follow the actual handles and expose applied conditions', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openMap(page);
    const trigger = page.getByRole('button', { name: 'Show filters' });
    await trigger.press('Enter');
    const panel = page.locator('#track-filter-panel');
    await expect(panel.getByRole('button', { name: 'Toggle filter options' })).toBeFocused();
    const length = panel.getByRole('slider', { name: 'Maximum track length (km)' });
    await expect(length).toHaveAttribute('aria-valuenow', '8.5');
    await expect(panel.locator('.filter-range-value').first()).toHaveText('0.00 – 8.50 km');
    await length.press('ArrowLeft');
    await expect(length).toBeFocused();
    await expect(panel.locator('.filter-range-value').first()).toHaveText('0.00 – 8.40 km');
    await length.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(trigger).toContainText('1');
    await trigger.click();
    await panel.getByRole('button', { name: 'Reset' }).click();
    await expect(panel.locator('.filter-range-value').first()).toHaveText('0.00 – 8.50 km');
    await expect(panel.getByRole('slider', { name: 'Minimum elevation gain (m)' })).toBeVisible();
    await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(0);
    await length.press('Escape');
    await expect(trigger.locator('.filter-count')).toHaveCount(0);
});

for (const [width, height] of [[320, 568], [390, 844], [568, 320], [667, 375], [844, 390]]) {
    test(`keyboard import keeps the public notice, failure and next action reachable at ${width}px`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await openMap(page);
        const upload = page.getByRole('button', { name: 'Upload file' });
        await upload.press('Enter');
        const file = page.getByLabel('Choose GPX or KML track');
        await expect(file).toBeFocused();
        await file.setInputFiles({ name: 'River.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from('<gpx/>') });
        await page.getByRole('checkbox', { name: 'Walking' }).check();
        await expect(page.getByText('Anyone can see this track on the map.')).toBeVisible();
        let attempts = 0;
        await page.route('**/api/tracks/upload', request => ++attempts === 1
            ? request.fulfill({ status: 503 })
            : request.fulfill({ json: { id: route.id } }));
        await page.getByRole('button', { name: 'Upload track', exact: true }).click();
        await expect(page.getByText('Track was not uploaded')).toBeInViewport({ ratio: 1 });
        await expect(page.getByText('The server could not complete this request.', { exact: true })).toBeInViewport({ ratio: 1 });
        const retry = page.getByRole('button', { name: 'Retry upload', exact: true });
        await expect(retry).toBeInViewport({ ratio: 1 });
        if (height > 400) await expect(page.getByText('Anyone can see this track on the map.')).toBeInViewport({ ratio: 1 });
        const errorTitle = page.getByText('Track was not uploaded');
        expect(await errorTitle.evaluate(element => {
            const box = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        })).toBe(true);
        const explanation = page.getByText('The server could not complete this request.', { exact: true });
        expect(await explanation.evaluate(element => {
            const box = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(box.x + box.width / 2, box.bottom - 1));
        })).toBe(true);
        await page.screenshot({ path: info.outputPath('upload-feedback.png'), animations: 'disabled' });
        await page.keyboard.press('Escape');
        await expect(upload).toBeFocused();
        await upload.press('Enter');
        await retry.click();
        await expect(page.getByText('Track uploaded successfully!')).toBeVisible();
        expect(attempts).toBe(2);
    });
}

test('focused import collapse keeps its title unobscured on a narrow phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openMap(page);
    await page.getByRole('button', { name: 'Upload file' }).click();
    const collapse = page.getByRole('button', { name: 'Collapse upload form' });
    await collapse.focus();
    await expect(collapse).toBeFocused();
    await expect(page.getByRole('tooltip', { name: 'Collapse', exact: true })).toBeHidden();
    const title = page.locator('.upload-form-title');
    expect(await title.evaluate(element => {
        const box = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(box.right - 1, box.y + box.height / 2));
    })).toBe(true);
    await collapse.press('Enter');
    await expect(page.getByRole('button', { name: 'Upload file' })).toBeFocused();
});

for (const [width, height] of [[568, 320], [640, 360], [844, 390]]) {
    test(`import diagnostics and retry remain unobscured with keyboard focus at ${width}px`, async ({ page, browserName }) => {
        // WebKit follows Safari's native Option+Tab navigation for buttons.
        const forward = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
        const backward = browserName === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab';
        await page.setViewportSize({ width, height });
        await openMap(page);
        await page.getByRole('button', { name: 'Upload file' }).press('Enter');
        await page.getByLabel('Choose GPX or KML track').setInputFiles({
            name: 'River.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from('<gpx/>'),
        });
        await page.getByRole('checkbox', { name: 'Hiking', exact: true }).check();
        let attempts = 0;
        const reference = 'upload-request-'.repeat(8);
        await page.route('**/api/tracks/upload', request => ++attempts === 1
            ? request.fulfill({ status: 503, headers: { 'x-error-id': reference } })
            : request.fulfill({ json: { id: route.id } }));
        await page.getByRole('button', { name: 'Upload track', exact: true }).click();
        await expect(page.getByRole('alert')).toBeFocused();
        await page.keyboard.press(forward);
        const details = page.locator('.upload-form section[role=alert] details');
        const summary = details.locator('summary');
        const unobscured = (target: Locator) => target.evaluate(element => {
            const box = element.getBoundingClientRect();
            return [box.top + 2, box.top + box.height / 2, box.bottom - 2].every(y =>
                element.contains(document.elementFromPoint(box.x + box.width / 2, y)));
        });
        await expect(summary).toBeFocused();
        await expect(summary).toHaveCSS('outline-width', '2px');
        await expect.poll(() => unobscured(summary)).toBe(true);
        await summary.press('Enter');
        await expect(details).toHaveAttribute('open', '');
        await summary.press('End');
        const errorReference = details.getByText(reference, { exact: true });
        await expect(errorReference).toBeInViewport({ ratio: 1 });
        await expect.poll(() => unobscured(errorReference)).toBe(true);
        await page.keyboard.press(forward);
        const retry = page.getByRole('button', { name: 'Retry upload', exact: true });
        await expect(retry).toBeFocused();
        await expect.poll(() => unobscured(retry)).toBe(true);
        await page.keyboard.press(backward);
        await expect(summary).toBeFocused();
        await expect.poll(() => unobscured(summary)).toBe(true);
        await summary.press('Enter');
        await expect(details).not.toHaveAttribute('open');
        await page.keyboard.press(forward);
        await expect(retry).toBeFocused();
        await expect.poll(() => unobscured(retry)).toBe(true);
        await retry.press('Enter');
        await expect(page.getByText('Track uploaded successfully!')).toBeVisible();
        expect(attempts).toBe(2);
    });
}

test('desktop disclosures align with their controls and Escape dismisses settings first', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 640 });
    await openMap(page);
    const panel = page.locator('#track-filter-panel');
    const options = panel.getByRole('button', { name: 'Toggle filter options' });
    const search = page.locator('.search-button');
    await expect(panel).toBeVisible();
    await expect.poll(async () => (await panel.boundingBox())!.y).toBe((await search.boundingBox())!.y);
    const collapse = panel.getByRole('button', { name: 'Collapse filters' });
    await collapse.hover();
    await expect(page.getByRole('tooltip', { name: 'Collapse', exact: true })).toBeVisible();
    await expectTarget(options);
    await options.hover();
    await expectTarget(collapse);
    await options.click();
    await panel.getByLabel('Categories', { exact: true }).focus();
    await page.keyboard.press('Escape');
    await expect(options).toBeFocused();
    await expect(options).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Escape');
    await expect(page.locator('.filter-button-compact')).toBeFocused();
    const upload = page.locator('.upload-button-compact');
    const bottom = (box: { y: number; height: number }) => box.y + box.height;
    const edge = bottom((await upload.boundingBox())!);
    await upload.click();
    await expect.poll(async () => bottom((await page.locator('.upload-form-expanded').boundingBox())!)).toBe(edge);
});

for (const [width, height] of [[320, 568], [1024, 550], [1440, 900]]) {
    test(`Spotlight opens as a single input row and keeps navigation in place at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await openMap(page);
        const surface = await page.locator('.search-button').evaluate(el => getComputedStyle(el).backgroundColor);
        await page.locator('.search-button').click();
        const dialog = page.getByRole('dialog', { name: 'Search tracks' });
        const field = dialog.getByRole('textbox');
        await expect(field).toBeFocused();
        const box = (await dialog.boundingBox())!;
        expect(box.height).toBeLessThanOrEqual(70);
        await expect(page.locator('.search-overlay')).toHaveCSS('backdrop-filter', 'blur(3px)');
        await expect(dialog).toHaveCSS('border-top-width', '0px');
        await expect(dialog).toHaveCSS('outline-style', 'none');
        await expect(field).toHaveCSS('outline-style', 'none');
        await expect(dialog).toHaveCSS('background-color', surface);
        expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
        await expect(dialog.locator('.search-input-container')).toHaveCSS('border-left-width', '0px');
        await field.fill('лес');
        await expect(dialog.getByRole('option')).toHaveCount(14);
        expect((await dialog.boundingBox())!.y).toBeCloseTo(box.y, 0);
        await field.press('ArrowUp');
        const selected = dialog.getByRole('option', { selected: true });
        await expect(selected).toContainText('Лесной маршрут 14');
        await expect(selected).toContainText('MTB, Hiking');
        await expect(selected).toBeInViewport({ ratio: 1 });
        expect(await selected.evaluate(el => getComputedStyle(el).backgroundColor))
            .not.toBe(await dialog.getByRole('option').first().evaluate(el => getComputedStyle(el).backgroundColor));
        await expectTarget(dialog.getByRole('button', { name: width === 320 ? 'Cancel' : 'Esc' }));
        await dialog.getByRole('button', { name: 'Clear search query' }).click();
        await expect(field).toBeFocused();
        expect((await dialog.boundingBox())!.height).toBeCloseTo(box.height);
        await field.press('Escape');
        await expect(page.locator('.search-button')).toBeFocused();
    });
}

test('Spotlight marks keyboard selection when system colors replace the blue background', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await openMap(page);
    await page.keyboard.press('/');
    const field = page.getByRole('textbox', { name: 'Search tracks by name' });
    await field.fill('лес');
    await expect(page.getByRole('option')).toHaveCount(14);
    await field.press('ArrowDown');
    const selected = page.getByRole('option', { selected: true });
    await expect(selected).toContainText('Лесной маршрут 2');
    if (await page.evaluate(() => matchMedia('(forced-colors: active)').matches)) {
        await expect(selected).toHaveCSS('outline-style', 'solid');
        await expect(field).toHaveCSS('outline-style', 'solid');
    }
});

test('Escape dismisses Spotlight while a retry is still in flight', async ({ page }) => {
    await openMap(page);
    await page.route('**/api/tracks/search?**', request => request.fulfill({ status: 503 }), { times: 1 });
    const trigger = page.getByRole('button', { name: 'Search tracks', exact: true });
    await trigger.click();
    const field = page.getByRole('textbox', { name: 'Search tracks by name' });
    await field.fill('лес');
    const retry = page.getByRole('button', { name: 'Retry search' });
    await expect(retry).toBeVisible();
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/tracks/search?**', async request => {
        await pending;
        await request.fulfill({ json: [] });
    });
    try {
        await retry.press('Enter');
        await expect(page.locator('.search-loading')).toBeVisible();
        await expect(field).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
        await expect(field).toBeHidden();
    } finally {
        release();
    }
});

test('Spotlight keeps the highlighted result and dialog during text composition', async ({page}) => {
    await openMap(page);
    await page.keyboard.press('/');
    const field = page.getByRole('textbox', {name:'Search tracks by name'});
    await field.fill('лес');
    await expect(page.getByRole('option')).toHaveCount(14);
    for (const key of ['ArrowDown','Enter','Escape']) {
        await field.dispatchEvent('keydown', {key, isComposing:true});
        await expect(field).toBeFocused();
        await expect(field).toHaveAttribute('aria-activedescendant','search-result-0');
    }
    await field.press('ArrowDown');
    await expect(field).toHaveAttribute('aria-activedescendant','search-result-1');
});
