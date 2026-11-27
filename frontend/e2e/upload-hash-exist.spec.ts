import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

test('upload form shows duplicate and navigates to the exact existing track', async ({ page, request }) => {
    const session = randomUUID();
    const latitude = 45 + Math.random();
    const gpx = `<gpx version="1.1" creator="E2E"><trk><name>Duplicate test</name><trkseg><trkpt lat="${latitude}" lon="37"><ele>100</ele></trkpt><trkpt lat="${latitude + 0.0001}" lon="37.0001"><ele>105</ele></trkpt></trkseg></trk></gpx>`;
    const uploaded = await request.post('/api/tracks/upload', {
        multipart: {
            file: { name: 'duplicate.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(gpx) },
            name: 'Original duplicate test', categories: 'hiking', session_id: session,
        },
    });
    expect(uploaded.ok(), await uploaded.text()).toBe(true);
    const trackId = (await uploaded.json()).id;
    expect(trackId).toBeTruthy();

    try {
        await page.context().addCookies([{ name: 'session_id', value: session, domain: 'localhost', path: '/' }]);
        await page.addInitScript(value => localStorage.setItem('trackly_session_id', value), session);
        await page.goto('/');
        await page.getByRole('button', { name: 'Upload track file', exact: true }).click();
        await page.getByLabel('Choose GPX or KML track').setInputFiles({
            name: 'duplicate.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(gpx),
        });
        await page.getByRole('textbox', { name: 'Track name', exact: true }).fill('Duplicate attempt');
        await page.getByRole('checkbox', { name: 'Hiking', exact: true }).check();
        const duplicateResponse = page.waitForResponse(response => response.url().endsWith('/api/tracks/upload') && response.request().method() === 'POST');
        await page.locator('button.upload-btn').click();
        const response = await duplicateResponse;
        const warning = page.locator('.upload-warning').filter({ hasText: 'Track already exists' });
        await expect(warning).toBeVisible();
        expect(response.status()).toBe(409);
        expect((await response.json()).existing_track_id).toBe(trackId);
        await warning.getByRole('button', { name: 'View existing track', exact: true }).click();
        await expect(page).toHaveURL(`/track/${trackId}`);
        await expect(page.locator('.track-detail-flyout')).toBeVisible();
        await expect(page.locator('.track-detail-flyout')).toContainText('Original duplicate test');
    } finally {
        const deleted = await request.delete(`/api/tracks/${trackId}`, { data: { session_id: session } });
        expect(deleted.ok(), await deleted.text()).toBe(true);
    }
});
