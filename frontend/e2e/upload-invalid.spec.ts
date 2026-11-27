import { test, expect } from '@playwright/test';

const FRONTEND = 'http://localhost:81';
const TEST_SESSION = process.env.E2E_SESSION_ID || '11111111-1111-1111-1111-111111111111';

test('upload invalid GPX shows user error', async ({ page }) => {
    test.setTimeout(60_000);
    await page.context().addCookies([{ name: 'session_id', value: TEST_SESSION, domain: 'localhost', path: '/' }]);
    await page.addInitScript(() => { try { localStorage.setItem('trackly_session_id', (window as any).E2E_SESSION_ID || '11111111-1111-1111-1111-111111111111'); } catch (e) { void 0; } });

    await page.goto(FRONTEND);
    await page.waitForLoadState('networkidle');

    // Open upload UI
    await page.locator('.upload-button-compact').click();
    await page.waitForSelector('input#track-upload', { state: 'attached', timeout: 3000 });

    const invalidGpx = "<gpx><trk><name>Broken</name><trkseg><trkpt lat=\"1\" lon=\"2\"></gpx>"; // malformed
    const input = page.locator('input#track-upload');
    await input.setInputFiles({ name: 'invalid.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(invalidGpx, 'utf8') });

    // Ensure name + category to avoid "Please select" message
    await page.fill('#track-name-input', 'Invalid GPX Test');
    await page.locator('.track-category-select').getByRole('checkbox', { name: 'Hiking', exact: true }).check();

    const uploadBtn = page.locator('button.upload-btn');
    await expect(uploadBtn).toBeEnabled({ timeout: 3000 });
    await uploadBtn.click();

    const error = page.getByRole('alert');
    await expect(error).toBeVisible({ timeout: 15000 });
    await expect(error).toContainText('Track was not uploaded');
    await expect(error).toContainText('This file does not contain a usable track');

    // Invalid GPX must not create a track.
    const results = await page.evaluate(async (name) => {
        const res = await fetch(`/api/tracks/search?query=${encodeURIComponent(name)}`);
        if (!res.ok) return [];
        return await res.json();
    }, 'Invalid GPX Test');
    expect(results).toEqual([]);
});
