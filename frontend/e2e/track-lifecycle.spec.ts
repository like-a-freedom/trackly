import { randomUUID } from 'node:crypto';
import { test, expect, request, type Page } from '@playwright/test';

const backendUrl = process.env.BACKEND_URL || 'http://localhost:8080';
const sessionId = randomUUID();
const trackName = `E2E Lifecycle ${sessionId}`;
let uploadedTrackId: string | null = null;

test.beforeAll(async () => {
  const api = await request.newContext({ baseURL: backendUrl });
  // Isolate geometry as well as ownership: exact duplicates belong to the first uploader.
  const offset = Number.parseInt(sessionId.replaceAll('-', '').slice(0, 12), 16) / 0xffffffffffff * 0.01;
  const points = [150, 155, 160, 158, 162].map((elevation, index) =>
    `<trkpt lat="${(55.75 + offset + index * 0.001).toFixed(12)}" lon="${(37.62 + index * 0.001).toFixed(12)}"><ele>${elevation}</ele></trkpt>`
  ).join('');
  const gpx = `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Trackly E2E"><trk><name>${trackName}</name><trkseg>${points}</trkseg></trk></gpx>`;
  try {
    const response = await api.post('/api/tracks/upload', {
      multipart: {
        file: { name: 'e2e-lifecycle.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(gpx) },
        name: trackName,
        categories: 'e2e-lifecycle',
        session_id: sessionId,
      },
    });
    expect(response.ok(), `Required lifecycle upload failed: ${response.status()} ${await response.text()}`).toBeTruthy();
    const data = await response.json();
    uploadedTrackId = data.id;
    expect(uploadedTrackId).toMatch(/^[0-9a-f-]{36}$/);
    const detail = await api.get(`/api/tracks/${uploadedTrackId}`);
    expect(detail.ok()).toBeTruthy();
    expect(await detail.json()).toMatchObject({ id: uploadedTrackId, name: trackName });
  } finally {
    await api.dispose();
  }
});

test.afterAll(async () => {
  if (!uploadedTrackId) return;
  const api = await request.newContext({ baseURL: backendUrl });
  try {
    const response = await api.delete(`/api/tracks/${uploadedTrackId}`, {
      data: { name: 'delete', session_id: sessionId },
    });
    expect(response.ok(), `Lifecycle cleanup failed: ${response.status()} ${await response.text()}`).toBeTruthy();
    const deleted = await api.get(`/api/tracks/${uploadedTrackId}`);
    expect(deleted.status()).toBe(404);
  } finally {
    await api.dispose();
  }
});

async function findUploadedTrack(page: Page) {
  await page.goto('/');
  await expect(page.locator('.leaflet-container')).toBeVisible();
  await page.getByRole('button', { name: 'Search tracks', exact: true }).click();
  const searchInput = page.locator('.search-modal .search-input');
  await expect(searchInput).toBeVisible();
  await searchInput.fill(trackName);
  const result = page.locator(`#search-result-${uploadedTrackId}`);
  await expect(result).toBeVisible();
  await expect(result).toContainText(trackName);
  return result;
}

test.describe('Track Lifecycle — Upload to View', () => {
  test('uploaded track can be found via search', async ({ page }) => {
    const result = await findUploadedTrack(page);
    await expect(result).toHaveCount(1);
  });

  test('clicking uploaded track result navigates to track view with detail panel', async ({ page }) => {
    const result = await findUploadedTrack(page);
    await result.click();
    await expect(page).toHaveURL(new RegExp(`/track/${uploadedTrackId}(?:\\?|$)`));
    await expect(page.locator('.track-detail-flyout')).toBeVisible();
    await expect(page.locator('.track-name-block h2')).toHaveText(trackName);
  });

  test('uploaded track detail panel shows correct sections', async ({ page }) => {
    await page.goto(`/track/${uploadedTrackId}`);
    await expect(page.locator('.leaflet-container')).toBeVisible();
    const panel = page.locator('.track-detail-flyout');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Basic info', exact: true })).toBeVisible();
    await expect(panel.getByText('Distance', { exact: true })).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Elevation', exact: true })).toBeVisible();
    await expect(panel.locator('.elevation-chart-container canvas')).toBeVisible();
  });

  test('uploaded track shows endpoint markers on map', async ({ page }) => {
    await page.goto(`/track/${uploadedTrackId}`);
    await expect(page.locator('.leaflet-container')).toBeVisible();
    await expect(page.locator('.endpoint-marker--start')).toBeVisible();
    await expect(page.locator('.endpoint-marker--finish')).toBeVisible();
  });

  test('navigating back to home shows the map with default view', async ({ page }) => {
    await page.goto(`/track/${uploadedTrackId}`);
    await expect(page.locator('.track-detail-flyout')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL('/');
    await expect(page.locator('.leaflet-container')).toBeVisible();
    await expect(page.locator('.track-detail-flyout')).toHaveCount(0);
  });
});
