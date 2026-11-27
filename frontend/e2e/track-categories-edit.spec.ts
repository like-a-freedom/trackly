import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

test.describe('Track categories and description editing', () => {
  let trackId: string;
  let ownerSession: string;

  test.beforeEach(async ({ request }) => {
    trackId = "";
    ownerSession = randomUUID();
    const latitude = 37 + Math.random();
    const gpx = `<gpx version="1.1" creator="E2E"><trk><name>Category test</name><trkseg><trkpt lat="${latitude}" lon="-122.4194"><ele>10</ele></trkpt><trkpt lat="${latitude + 0.0001}" lon="-122.4195"><ele>11</ele></trkpt></trkseg></trk></gpx>`;
    const response = await request.post('/api/tracks/upload', {
      multipart: {
        file: { name: 'categories.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(gpx) },
        name: 'E2E categories', categories: 'running,hiking', session_id: ownerSession,
      },
    });
    expect(response.ok(), await response.text()).toBe(true);
    trackId = (await response.json()).id;
    expect(trackId).toBeTruthy();
  });

  test.afterEach(async ({ request }) => {
    if (trackId) {
      const response = await request.delete(`/api/tracks/${trackId}`, { data: { session_id: ownerSession } });
      expect(response.ok(), await response.text()).toBe(true);
    }
  });

  const openOwnerTrack = async (page: import('@playwright/test').Page) => {
    await page.context().addCookies([{ name: 'session_id', value: ownerSession, domain: 'localhost', path: '/' }]);
    await page.addInitScript(session => localStorage.setItem('trackly_session_id', session), ownerSession);
    await page.goto(`/track/${trackId}`);
    await expect(page.getByRole('button', { name: 'Edit categories', exact: true })).toBeVisible();
  };

  test('owner can explicitly open and cancel category editing', async ({ page }) => {
    await openOwnerTrack(page);
    const section = page.getByRole('region', { name: 'Track categories' });
    await expect(section.getByRole('checkbox')).toHaveCount(0);
    await section.getByRole('button', { name: 'Edit categories', exact: true }).click();
    await expect(section.getByRole('checkbox')).toHaveCount(6);
    const geometry = await section.evaluate(element => {
      const picker = element.querySelector('fieldset')!;
      const bounds = picker.getBoundingClientRect();
      return {
        scrollWidth: picker.scrollWidth,
        width: picker.clientWidth,
        optionsFit: [...picker.querySelectorAll('label')].every(option => {
          const box = option.getBoundingClientRect();
          return box.left >= bounds.left - 1 && box.right <= bounds.right + 1;
        }),
      };
    });
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width + 1);
    expect(geometry.optionsFit).toBe(true);
    await expect(section.getByRole('checkbox', { name: 'Hiking' })).toBeFocused();
    await section.getByRole('checkbox', { name: 'Walking' }).check();
    await section.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(section.getByRole('checkbox')).toHaveCount(0);
    await expect(section.locator('.category-tag')).toHaveText(['Running', 'Hiking']);
    await expect(section.getByRole('button', { name: 'Edit categories', exact: true })).toBeFocused();
  });

  test('non-owner sees read-only category tags', async ({ page }) => {
    await page.goto(`/track/${trackId}`);
    const section = page.getByRole('region', { name: 'Track categories' });
    await expect(section.locator('.category-tag')).toHaveText(['Running', 'Hiking']);
    await expect(section.getByRole('button', { name: 'Edit categories', exact: true })).toHaveCount(0);
    await expect(section.getByRole('checkbox')).toHaveCount(0);
  });

  test('owner can save categories and reload the persisted selection', async ({ page }) => {
    await openOwnerTrack(page);
    const section = page.getByRole('region', { name: 'Track categories' });
    await section.getByRole('button', { name: 'Edit categories', exact: true }).click();
    await section.getByRole('checkbox', { name: 'Walking' }).check();
    await section.getByRole('checkbox', { name: 'Hiking' }).uncheck();
    await section.getByRole('button', { name: 'Save categories', exact: true }).click();
    await expect(section.locator('.category-tag')).toHaveText(['Running', 'Walking']);
    await page.reload();
    await expect(section.locator('.category-tag')).toHaveText(['Running', 'Walking']);
  });

  test('owner opens description editor through the explicit action', async ({ page }) => {
    await openOwnerTrack(page);
    await page.getByRole('button', { name: 'Add description', exact: true }).click();
    await expect(page.locator('.edit-description-input')).toBeVisible();
    await page.locator('.edit-description-input').fill('Unsaved description');
    await page.locator('.description-edit-block').getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.locator('.edit-description-input')).toHaveCount(0);
    await expect(page.locator('.track-description-block')).not.toContainText('Unsaved description');
  });

  test('saving categories disables controls until the request completes', async ({ page }) => {
    await openOwnerTrack(page);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route(`**/api/tracks/${trackId}/categories`, async route => {
      await pending;
      await route.continue();
    });
    const section = page.getByRole('region', { name: 'Track categories' });
    await section.getByRole('button', { name: 'Edit categories', exact: true }).click();
    await section.getByRole('checkbox', { name: 'Walking' }).check();
    await section.getByRole('button', { name: 'Save categories', exact: true }).click();
    try {
      await expect(section.getByRole('button', { name: 'Saving categories…' })).toBeDisabled();
      await expect(section.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
      await expect(section.getByRole('checkbox', { name: 'Walking' })).toBeDisabled();
    } finally { release(); }
    await expect(section.locator('.category-tag')).toHaveText(['Running', 'Hiking', 'Walking']);
  });
});
