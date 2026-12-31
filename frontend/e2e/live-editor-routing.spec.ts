import { liveOrigin as origin } from './helpers/liveOrigin';
import { expect, test, type Page } from '@playwright/test';
import type { DraftState } from '../src/composables/useDraftSave';

async function readDraft(page: Page, expectedAnchors: number, profile?: string) {
    await page.waitForFunction(
        ({ count, activity }) => {
            const draft = JSON.parse(localStorage.getItem('trackly_draft') ?? '{}');
            return (
                draft.track?.segments[0].waypoints.length === count &&
                (!activity || draft.editingState.routingProfile === activity)
            );
        },
        { count: expectedAnchors, activity: profile },
        { timeout: 6000 },
    );
    return page.evaluate<DraftState>(() => JSON.parse(localStorage.getItem('trackly_draft')!));
}

test('editor routes fast clicks on the real road pack, one straight leg and keyboard undo', async ({
    page,
}, testInfo) => {
    test.skip(testInfo.project.use.isMobile === true, 'Desktop keyboard and mouse shortcuts.');
    await page.setViewportSize({ width: 1280, height: 800 });
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
        release = resolve;
    });
    await page.route('**/graphs/*hiking*.bin', async (route) => {
        await pending;
        await route.continue();
    });
    await page.goto(new URL('/tracks/new', origin).href, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Loading roads…')).toBeVisible();
    await page.locator('.leaflet-container').waitFor();
    await page.mouse.click(320, 410);
    await page.mouse.click(510, 300);
    await expect(page.getByText('Calculating route…')).toBeVisible();
    release();
    const routed = (await readDraft(page, 2)).track.segments[0];
    expect(routed.points.length).toBeGreaterThan(4);
    expect(routed.surfaceTypes).toHaveLength(routed.points.length);
    await page.keyboard.down('Shift');
    await page.mouse.click(710, 412);
    await page.keyboard.up('Shift');
    const mixed = await readDraft(page, 3);
    expect(mixed.track.segments[0].points.length).toBe(routed.points.length + 1);
    expect(mixed.editingState.routingMode).toBe('auto');
    await page.mouse.click(834, 290);
    const continued = (await readDraft(page, 4)).track.segments[0];
    expect(continued.points.length).toBeGreaterThan(routed.points.length + 2);
    await page.mouse.click(967, 355);
    await readDraft(page, 5);
    const summary = page.getByTestId('editor-profile');
    await expect(summary.getByText('Ascent', { exact: true })).toBeVisible();
    const rows = await summary
        .locator('dd')
        .evaluateAll((cells) => cells.map((cell) => Math.round(cell.getBoundingClientRect().top)));
    expect(new Set(rows).size).toBe(1);
    await page.keyboard.press('Backspace');
    expect((await readDraft(page, 4)).track.segments[0]).toEqual(continued);
    await page.keyboard.press('Backspace');
    expect((await readDraft(page, 3)).track.segments[0]).toEqual(mixed.track.segments[0]);
    await page.keyboard.press('Control+z');
    expect((await readDraft(page, 4)).track.segments[0]).toEqual(continued);
    await page.keyboard.press('d');
    await expect(page.getByLabel('Drawing tool')).toHaveValue('straight');
    await page.keyboard.press('a');
    await expect(page.getByLabel('Drawing tool')).toHaveValue('routing');
    await page.keyboard.press('Shift+Slash');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(page.getByTestId('track-name-input')).toBeFocused();
    await page.keyboard.type('a d t 4');
    await expect(page.getByTestId('track-name-input')).toHaveValue('a d t 4');
    await page.getByRole('checkbox', { name: 'Cycling', exact: true }).check();
    await expect(page.getByTestId('editor-left-rail')).toContainText('Cycling');
    await page.keyboard.press('Escape');
    await page.keyboard.press('3');
    await expect(page.getByTestId('editor-left-rail')).toContainText('Running');
    await page.keyboard.press('0');
    await expect(page.getByTestId('editor-left-rail')).toContainText('Cycling');
    await page.keyboard.press('l');
    await expect(page.getByTestId('anchor-row')).toHaveCount(4);
    await expect(page.getByTestId('points-reroute')).toContainText('Cycling');
    expect((await readDraft(page, 4, 'cycling')).track.segments[0]).toEqual(continued);
    await page.keyboard.press('r');
    await page.getByRole('button', { name: 'Recalculate', exact: true }).click();
    await expect
        .poll(async () => (await readDraft(page, 4)).track.segments[0].points)
        .not.toEqual(continued.points);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await readDraft(page, 4)).track.segments[0]).toEqual(continued);
});

test('unavailable road extracts keep the first point and offer Straight', async ({ page }) => {
    await page.addInitScript(() =>
        localStorage.setItem('trackly_map_position', JSON.stringify({ center: [50, 30] })),
    );
    await page.goto(new URL('/tracks/new', origin).href);
    const map = page.locator('.leaflet-container');
    await map.waitFor();
    const area = await map.boundingBox();
    if (!area) throw new Error('Editor map is missing');
    const add = async (x: number) => {
        const position = { x: x * area.width, y: 0.45 * area.height };
        if (test.info().project.use.hasTouch) await map.tap({ position });
        else await map.click({ position });
    };
    await expect(page.getByText('Loading roads…')).toHaveCount(0);
    await page.context().setOffline(true);
    await add(0.35);
    await add(0.65);
    const warning = page.getByTestId('route-unavailable');
    await expect(warning).toContainText('Could not load roads here');
    await expect(page.getByTestId('top-bar-save')).toBeDisabled();
    await warning.getByRole('button', { name: 'Draw straight' }).click();
    await add(0.65);
    await expect(page.getByTestId('top-bar-save')).toBeEnabled();
    expect((await readDraft(page, 2)).track.segments[0].points.length).toBe(2);
});

test('editor keeps the latest activity and route after an earlier real road pack arrives late', async ({
    page,
}) => {
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => {
        release = resolve;
    });
    let firstStarted = false;
    let firstCompleted = false;
    await page.route('**/graphs/*hiking*.bin', async (route) => {
        if (route.request().url().includes('_nodes')) return route.continue();
        firstStarted = true;
        const response = await route.fetch();
        await delayed;
        await route.fulfill({ response });
        firstCompleted = true;
    });
    try {
        await page.goto(new URL('/tracks/new', origin).href, { waitUntil: 'domcontentloaded' });
        await expect.poll(() => firstStarted).toBe(true);
        await page.getByRole('combobox', { name: 'Routing activity', exact: true }).selectOption('cycling');
        await expect(page.getByRole('combobox', { name: 'Routing activity', exact: true })).toHaveValue('cycling');
        await expect(page.getByText('Loading roads…', { exact: true })).toHaveCount(0, { timeout: 20000 });
        await page.getByTestId('route-points').click();
        await page.getByText('Edit points by coordinates', { exact: true }).click();
        for (const [lat, lon] of [
            [56.04, 37.83],
            [56.05, 37.84],
        ]) {
            await page.getByRole('spinbutton', { name: 'Latitude', exact: true }).fill(String(lat));
            await page.getByRole('spinbutton', { name: 'Longitude', exact: true }).fill(String(lon));
            await page.getByRole('button', { name: 'Add point', exact: true }).click();
        }
        const second = await readDraft(page, 2, 'cycling');
        expect(second.track.segments[0].points.length).toBeGreaterThan(2);
        release();
        await expect.poll(() => firstCompleted).toBe(true);
        await page.waitForTimeout(800);
        await expect(page.getByRole('combobox', { name: 'Routing activity', exact: true })).toHaveValue('cycling');
        expect((await readDraft(page, 2, 'cycling')).track.segments[0]).toEqual(second.track.segments[0]);
        await page.getByTestId('points-reroute').click();
        await page.getByRole('button', { name: 'Recalculate', exact: true }).click();
        await page.waitForTimeout(800);
        expect((await readDraft(page, 2, 'cycling')).track.segments[0].points).toEqual(
            second.track.segments[0].points,
        );
    } finally {
        release();
    }
});
