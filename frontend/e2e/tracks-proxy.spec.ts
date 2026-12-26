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
  await expect(panel).toContainText('/api/tracks, HTTP 404');
  await expect(panel).not.toContainText('No tracks here yet');
  available = true;
  await panel.getByRole('button', { name: 'Retry loading tracks' }).click();
  await expect(panel).toContainText('No tracks here yet');
  await expect(panel).not.toContainText('HTTP 404');
});
