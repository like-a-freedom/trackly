import { test, expect } from '@playwright/test';

test('Escape closes search while its input is focused after clicking the hinted search button', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Search tracks', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Search tracks by name' });
  await expect(input).toBeFocused();
  await input.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Search tracks' })).not.toBeVisible();
});
