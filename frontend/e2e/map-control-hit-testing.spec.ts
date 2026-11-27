import { expect, test } from '@playwright/test';
import { expectMapControlVisible } from './helpers/mapControlVisibility';

const control = '<button style="position:fixed;left:10px;top:10px;width:40px;height:40px" aria-label="Search"><svg width="20" height="20"><circle cx="10" cy="10" r="8" /></svg></button>';

test('visible control and icon remain reachable above the map', async ({ page }) => {
    await page.setContent(control);
    await expectMapControlVisible(page.getByRole('button', { name: 'Search' }));
});

test('map covering a control fails the visibility contract', async ({ page }) => {
    await page.setContent(control + '<div style="position:fixed;inset:0;z-index:2">Map overlay</div>');
    await expect(expectMapControlVisible(page.getByRole('button', { name: 'Search' }), 100)).rejects.toThrow(/intercepts pointer events/);
});

test('a missing icon fails even when the control is reachable', async ({ page }) => {
    await page.setContent(control.replace('<svg ', '<svg style="display:none" '));
    await expect(expectMapControlVisible(page.getByRole('button', { name: 'Search' }), 100)).rejects.toThrow(/toBeVisible/);
});
