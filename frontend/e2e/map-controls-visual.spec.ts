import { test, expect, type Locator } from '@playwright/test';
import { expectMapControlVisible } from './helpers/mapControlVisibility';

async function checkControl(control: Locator, screenshot: string): Promise<void> {
    await expectMapControlVisible(control);
    // These reference images were captured on macOS. DOM visibility and native
    // browser hit-testing remain enforced on every platform, including Linux CI.
    if (process.platform === 'darwin') {
        await expect(control).toHaveScreenshot(screenshot, { maxDiffPixels: 100, threshold: 0.2, style: '.leaflet-pane { opacity: 0 !important; }' });
    }
}

test.describe('Map Controls Visual Regression', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.waitForSelector('.leaflet-container');
    });

    test('map controls are visible and not obscured by map', async ({ page }) => {
        await expect(page.locator('.map-controls-overlay')).toBeVisible();
        await checkControl(page.locator('button.search-button'), 'search-button.png');
        await checkControl(page.locator('button.geolocation-button'), 'geolocation-button.png');
    });

    test('map controls overlay is above map layers', async ({ page }) => {
        const overlay = page.locator('.map-controls-overlay');
        expect(await overlay.evaluate(el => Number(getComputedStyle(el).zIndex))).toBe(1200);
        await expectMapControlVisible(page.locator('button.search-button'));
        await expectMapControlVisible(page.locator('button.geolocation-button'));
        await expectMapControlVisible(overlay.getByRole('button', { name: 'Zoom in', exact: true }));
        await expectMapControlVisible(overlay.getByRole('button', { name: 'Zoom out', exact: true }));
        if (process.platform === 'darwin') {
            await expect(overlay).toHaveScreenshot('map-controls-overlay.png', {
                maxDiffPixels: 150,
                threshold: 0.2,
                // Exclude live tiles and tracks from the control appearance baseline.
                // Visibility and hit-testing above still run against the actual map.
                style: '.leaflet-pane { opacity: 0 !important; }',
            });
        }
    });

    test('icons are visible on mobile viewport', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 667 });
        await checkControl(page.locator('button.search-button'), 'search-button-mobile.png');
        await checkControl(page.locator('button.geolocation-button'), 'geolocation-button-mobile.png');
    });

    test('icons maintain visibility after map interactions', async ({ page }) => {
        const search = page.locator('button.search-button');
        await checkControl(search, 'search-button-initial.png');
        const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
        await expectMapControlVisible(zoom);
        await zoom.click();
        await checkControl(search, 'search-button-after-zoom.png');
    });
});
