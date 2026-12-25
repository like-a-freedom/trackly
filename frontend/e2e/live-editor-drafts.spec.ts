import { liveOrigin as origin } from './helpers/liveOrigin';
import { test, expect, type Page } from '@playwright/test';

const draftKey = 'trackly_draft';
const points = [
    [56.34, 37.51],
    [56.341, 37.512],
];

async function storedDraft(page: Page) {
    return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), draftKey);
}

async function createDraft(page: Page, name: string) {
    await page.getByRole('combobox', { name: 'Drawing tool', exact: true }).selectOption('straight');
    await page.getByTestId('route-points').click();
    await page.getByText('Edit points by coordinates', { exact: true }).click();
    for (const [lat, lng] of points) {
        await page.getByRole('spinbutton', { name: 'Latitude', exact: true }).fill(String(lat));
        await page.getByRole('spinbutton', { name: 'Longitude', exact: true }).fill(String(lng));
        await page.getByRole('button', { name: 'Add point', exact: true }).click();
    }
    await page.getByTestId('edit-track-details').click();
    await page.getByTestId('track-name-input').fill(name);
}

async function waitForDraft(page: Page, name: string) {
    await expect.poll(async () => (await storedDraft(page))?.track.name).toBe(name);
    const draft = await storedDraft(page);
    expect(draft.track.segments[0].points).toEqual(points);
    return draft;
}

for (const delay of [1000, 3000]) {
    test(`live draft Restore after ${delay / 1000}s preserves document through a pending edit and discard`, async ({
        page,
    }) => {
        await page.goto(`${origin}tracks/new`);
        await createDraft(page, `Delayed recovery ${delay}`);
        const original = await waitForDraft(page, `Delayed recovery ${delay}`);
        await page.reload();
        await expect(page.getByTestId('top-alert-restore-draft')).toBeVisible();
        await page.waitForTimeout(delay);
        expect((await storedDraft(page)).track).toEqual(original.track);
        await page.getByTestId('top-alert-restore-draft').click();
        await expect(page.getByTestId('top-bar-track-name')).toHaveText(original.track.name);
        await page.getByTestId('route-points').click();
        await expect(page.getByTestId('anchor-row')).toHaveCount(points.length);
        await page.getByTestId('edit-track-details').click();
        await page.getByTestId('track-name-input').fill('Pending change must not revive discarded backup');
        // Reload flushes the pending document; discarding recovery must leave no queued backup.
        await page.reload();
        await page.getByTestId('top-alert-delete-draft').click();
        await page
            .getByRole('dialog', { name: 'Discard saved draft?', exact: true })
            .getByRole('button', { name: 'Discard draft', exact: true })
            .click();
        await expect(page.getByTestId('top-alert-restore-draft')).toHaveCount(0);
        await page.waitForTimeout(800);
        expect(await storedDraft(page)).toBeNull();
        await page.reload();
        await expect(page.getByTestId('top-bar-track-name')).toBeVisible();
        await expect(page.getByTestId('top-alert-restore-draft')).toHaveCount(0);
        expect(await storedDraft(page)).toBeNull();
    });
}

test('live clean editor stays without a draft across viewport changes and reopening', async ({ page }) => {
    await page.goto(`${origin}tracks/new`);
    await expect(page.getByTestId('top-bar-track-name')).toBeVisible();
    await page.setViewportSize({ width: 844, height: 390 });
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(800);
    expect(await storedDraft(page)).toBeNull();
    await page.reload();
    await expect(page.getByTestId('top-bar-track-name')).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('top-alert-restore-draft')).toHaveCount(0);
    expect(await storedDraft(page)).toBeNull();
});

test('live two-tab conflict keeps this tab document after its autosave debounce has completed', async ({
    page,
    context,
}) => {
    await page.goto(`${origin}tracks/new`);
    await createDraft(page, 'First tab route');
    const first = await waitForDraft(page, 'First tab route');
    // Let geometry/elevation watchers and the final autosave finish before the conflict.
    await page.waitForTimeout(1200);
    const other = await context.newPage();
    await other.goto(`${origin}tracks/new`);
    await other.getByTestId('top-alert-restore-draft').click();
    await other.getByTestId('edit-track-details').click();
    await other.getByTestId('track-name-input').fill('Other tab route');
    await waitForDraft(other, 'Other tab route');
    const keep = page.getByRole('button', { name: "Keep this tab's work", exact: true });
    await expect(keep).toBeVisible();
    await expect(page.getByTestId('top-bar-track-name')).toHaveText(first.track.name);
    await expect(page.getByTestId('top-bar-save')).toBeDisabled();
    await keep.click();
    await expect(keep).toHaveCount(0);
    expect((await storedDraft(page)).track).toEqual(first.track);
    await expect(page.getByTestId('top-bar-save')).toBeEnabled();
    await expect(other.getByRole('button', { name: "Use other tab's draft", exact: true })).toBeVisible();
    await other.getByRole('button', { name: "Use other tab's draft", exact: true }).click();
    await other.getByRole('button', { name: 'Restore draft', exact: true }).click();
    await expect(other.getByTestId('top-bar-track-name')).toHaveText(first.track.name);
});

test('live draft quota error leaves the route editable and explains that backup failed', async ({ page }) => {
    await page.goto(`${origin}tracks/new`);
    await page.evaluate((key) => {
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function (name, value) {
            if (name === key) throw new DOMException('Quota exceeded', 'QuotaExceededError');
            original.call(this, name, value);
        };
    }, draftKey);
    await createDraft(page, 'Route retained after quota error');
    await expect(
        page.getByRole('alert').filter({ hasText: 'Your work is not backed up on this device' }),
    ).toBeVisible();
    expect(await storedDraft(page)).toBeNull();
    await expect(page.getByTestId('track-name-input')).toHaveValue('Route retained after quota error');
    await page.getByTestId('track-name-input').fill('Still editable after quota error');
    await expect(page.getByTestId('top-bar-track-name')).toHaveText('Still editable after quota error');
    await expect(page.getByTestId('top-bar-save')).toBeEnabled();
});

test('live failed draft removal preserves recovery and reports storage failure', async ({ page }) => {
    await page.goto(`${origin}tracks/new`);
    await createDraft(page, 'Recovery must survive failed discard');
    const original = await waitForDraft(page, 'Recovery must survive failed discard');
    await page.reload();
    await expect(page.getByTestId('top-alert-restore-draft')).toBeVisible();
    await page.evaluate((key) => {
        const original = Storage.prototype.removeItem;
        Storage.prototype.removeItem = function (name) {
            if (name === key) throw new DOMException('Storage denied', 'SecurityError');
            original.call(this, name);
        };
    }, draftKey);
    await page.getByTestId('top-alert-delete-draft').click();
    await page
        .getByRole('dialog', { name: 'Discard saved draft?', exact: true })
        .getByRole('button', { name: 'Discard draft', exact: true })
        .click();
    await expect(
        page.getByRole('alert').filter({ hasText: /not backed up|could not|failed|unable/i }),
    ).toBeVisible();
    await expect(page.getByTestId('top-alert-restore-draft')).toBeVisible();
    await page.waitForTimeout(800);
    expect((await storedDraft(page)).track).toEqual(original.track);
    await page.getByTestId('top-alert-restore-draft').click();
    await expect(page.getByTestId('top-bar-track-name')).toHaveText(original.track.name);
});
