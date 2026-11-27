import { expect, test } from '@playwright/test';

for (const width of [1280, 375]) {
  test(`hovered map hints leave adjacent controls reachable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    const search = page.getByRole('button', { name: 'Search tracks', exact: true });
    await search.hover();
    const hint = page.getByRole('tooltip', { name: 'Search tracks', exact: true });
    await expect(hint).toBeVisible();
    await hint.hover();
    await expect(hint).toBeVisible();
    await page.getByRole('button', { name: 'Center map on current location', exact: true }).click({ trial: true });
  });
}
