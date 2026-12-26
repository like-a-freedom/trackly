import { test, expect } from '@playwright/test';

test('a proxy error is distinct from an empty map until retry succeeds', async ({ page }) => {
  let available = false;
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/tracks' && available) {
      return route.fulfill({ json: { type: 'FeatureCollection', features: [] } });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto('/');
  const panel = page.getByRole('group', { name: 'Track filters' });
  if (!await panel.isVisible()) await page.getByRole('button', { name: 'Show filters' }).click();
  const diagnostics = panel.getByText('Tracks unavailable', { exact: true });
  await expect(diagnostics).toBeVisible();
  await expect(panel.getByText(/api\/tracks, HTTP 404/)).toBeHidden();
  await diagnostics.click();
  await expect(panel.getByText(/api\/tracks, HTTP 404/)).toBeVisible();
  await expect(panel).not.toContainText('No tracks here yet');
  available = true;
  await panel.getByRole('button', { name: 'Retry loading tracks' }).click();
  await expect(panel).toContainText('No tracks here yet');
  await expect(panel).not.toContainText('HTTP 404');
});

test('mobile settings and track failures keep map actions and retries reachable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route('**/api/**', route => route.fulfill({ status: 503 }));
  await page.goto('/');
  const settings = page.getByRole('button', { name: 'Retry settings' });
  await expect(settings).toBeVisible();
  for (const selector of ['.search-button', '.geolocation-button', '.filter-button-compact', '.upload-button-compact']) {
    await page.locator(selector).click({ trial: true, timeout: 1500 });
  }
  const retry = page.getByRole('button', { name: 'Retry loading tracks' });
  await expect(retry).toBeVisible();
  expect((await retry.boundingBox())!.height).toBe(44);
  await page.getByText('Tracks unavailable', { exact: true }).click();
  await expect(page.getByText(/api\/tracks, HTTP 503/)).toBeVisible();
  await retry.click({ trial: true });
  await page.locator('.filter-button-compact').click();
  await expect(page.getByRole('button', { name: 'Retry loading tracks' })).toHaveCount(1);
  await page.getByTestId('retry-tracks').click({ trial: true });
  await settings.click({ trial: true });
});

test('a saved filter with no results is reversible on the first mobile visit', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => localStorage.setItem('trackFiltersVue', JSON.stringify({ myTracks: true })));
  await page.route('**/api/**', route => route.fulfill({ json: route.request().url().includes('feature-flags')
    ? { auth: false, editor: true } : { type: 'FeatureCollection', features: [] } }));
  await page.goto('/');
  await expect(page.getByText('No tracks match these filters')).toBeVisible();
  await page.getByRole('button', { name: 'Show filters' }).click();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page.getByText('No tracks here yet')).toBeVisible();
  await page.getByRole('button', { name: 'Collapse filters' }).click();
  await expect(page.getByText('No tracks in this area')).toBeVisible();
});
