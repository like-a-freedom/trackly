import { expect, type Locator } from '@playwright/test';

/** Verify map controls are visible and remain usable above map layers. */
export async function expectMapControlVisible(control: Locator, timeout = 5000): Promise<void> {
    await expect(control).toBeVisible({ timeout });
    await expect(control.locator('svg')).toBeVisible({ timeout });
    await control.click({ trial: true, timeout });
}
