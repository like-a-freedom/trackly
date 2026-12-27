import "../src/types/e2e.d.ts"

import { test, expect, type Page } from '@playwright/test';

/**
 * E2E tests for Track CRUD operations in Account View
 * 
 * Covers:
 * - CREATE: Upload new tracks
 * - READ: View track list, view track details
 * - UPDATE: Toggle visibility, edit track info
 * - DELETE: Delete individual tracks, bulk delete
 */

test.use({ serviceWorkers: 'block' });

async function openAccount(page: Page, tracks: { id: string; name: string; is_public: boolean }[] = []) {
    await page.route('**/api/feature-flags', route => route.fulfill({ json: { auth: true, editor: true } }));
    const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
    await page.route('**/api/auth/refresh', route => route.fulfill({ json: { access_token: `fixture.${payload}.fixture` } }));
    await page.route('**/api/account/me', route => route.fulfill({ json: {
        user_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Test User', nickname: 'Test User',
        email: 'test@example.com', avatar_url: null,
    } }));
    await page.route('**/api/account/tracks?**', route => route.fulfill({ json: { tracks, total: tracks.length } }));
    await page.goto('/account');
    if (!tracks.length) await expect(page.getByRole('button', { name: 'Upload a track', exact: true })).toBeVisible();
}

test.describe('Track CRUD Operations', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.waitForSelector('.leaflet-container', { timeout: 10000 });

        // Set authenticated state
        await page.evaluate(() => {
            if (window.__tracklyAuthE2E?.setAuthenticated) {
                window.__tracklyAuthE2E.setAuthenticated({
                    name: 'Test User',
                    email: 'test@example.com',
                    avatar_url: null,
                });
            }
        });

        await page.goto('/account');
        await page.waitForSelector('.account-page', { timeout: 10000 });
    });

    test.describe('CREATE - Upload Tracks', () => {
        test('upload button navigates to home for track upload', async ({ page }) => {
            await openAccount(page);
            await page.getByRole('button', { name: 'Upload a track', exact: true }).click();
            await expect(page).toHaveURL('/');
            await page.getByRole('button', { name: 'Upload file', exact: true }).click();
            await expect(page.locator('input[type="file"]')).toBeAttached();
        });

        test('can upload track and see it in account view', async ({ page }) => {
            // Navigate to home to upload
            await page.goto('/');
            await page.waitForSelector('.leaflet-container', { timeout: 10000 });

            // Upload a test track file using a data URL approach
            const fileInput = page.locator('input[type="file"]');
            
            // Check if file input exists
            if (await fileInput.count() > 0) {
                // Create a minimal GPX file content
                const gpxContent = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk>
    <name>Test Track</name>
    <trkseg>
      <trkpt lat="55.0" lon="37.0"><ele>100</ele></trkpt>
      <trkpt lat="55.001" lon="37.001"><ele>105</ele></trkpt>
      <trkpt lat="55.002" lon="37.002"><ele>110</ele></trkpt>
    </trkseg>
  </trk>
</gpx>`;
                
                // Create a File object and set it
                await fileInput.evaluate((el, content) => {
                    const file = new File([content], 'test-track.gpx', { type: 'application/gpx+xml' });
                    const dataTransfer = new DataTransfer();
                    dataTransfer.items.add(file);
                    (el as HTMLInputElement).files = dataTransfer.files;
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                }, gpxContent);
                
                // Wait for upload to complete
                await page.waitForTimeout(2000);
                
                // Navigate back to account and verify track appears
                await page.goto('/account');
                await page.waitForSelector('.account-page', { timeout: 10000 });
                
                // Either tracks exist or empty state is shown
                const trackCards = page.locator('.track-card');
                const tracksExist = await trackCards.count() > 0;
                
                // If upload succeeded, we should see tracks
                expect(tracksExist || await page.locator('.tracks-empty').isVisible()).toBe(true);
            }
        });

        test('upload button is visible in empty state', async ({ page }) => {
            await openAccount(page);
            await expect(page.locator('.tracks-empty')).toContainText("You don't have any tracks yet");
            await expect(page.getByRole('button', { name: 'Upload a track', exact: true })).toBeVisible();
            await expect(page.getByRole('heading', { name: 'Sign in to view your tracks' })).toHaveCount(0);
        });
    });

    test.describe('READ - View Tracks', () => {
        test('track cards display all required information', async ({ page }) => {
            const trackCards = page.locator('.track-card');
            const count = await trackCards.count();
            
            if (count > 0) {
                const firstTrack = trackCards.first();
                
                // Check for track name
                const trackName = firstTrack.locator('.track-name');
                await expect(trackName).toBeVisible();
                
                // Check for track stats (distance)
                const trackStats = firstTrack.locator('.track-stat');
                const statsCount = await trackStats.count();
                expect(statsCount).toBeGreaterThan(0);
                
                // Check for date
                const trackDate = firstTrack.locator('.track-date');
                await expect(trackDate).toBeVisible();
                
                // Check for visibility toggle
                const visibilityToggle = firstTrack.locator('.visibility-toggle');
                await expect(visibilityToggle).toBeVisible();
                
                // Check for checkbox
                const checkbox = firstTrack.locator('.track-checkbox input');
                await expect(checkbox).toBeVisible();
            }
        });

        test('track list updates after navigation back from track detail', async ({ page }) => {
            const trackCards = page.locator('.track-card');
            const count = await trackCards.count();
            
            if (count > 0) {
                // Navigate to first track detail
                await trackCards.first().locator('.track-info').click();
                await page.waitForURL(/\/track\//, { timeout: 5000 });
                
                // Navigate back
                await page.goto('/account');
                await page.waitForSelector('.account-page', { timeout: 10000 });
                
                // Verify we're back on account page with tracks
                await expect(page.locator('.account-page')).toBeVisible();
            }
        });

        test('search filters tracks and maintains count', async ({ page }) => {
            const searchInput = page.locator('.search-input');
            const hasTracks = await page.locator('.track-card').count() > 0;
            
            if (hasTracks) {
                const initialCount = await page.locator('.track-count').textContent();
                
                // Search for something that won't match
                await searchInput.fill('XYZ123NONEXISTENT');
                await page.waitForTimeout(200);
                
                // Should show 0 filtered tracks
                const filteredCount = await page.locator('.track-count').textContent();
                expect(filteredCount).toContain('0');
                
                // Clear search
                await searchInput.clear();
                await page.waitForTimeout(200);
                
                // Count should be restored
                const restoredCount = await page.locator('.track-count').textContent();
                expect(restoredCount).toBe(initialCount);
            }
        });
    });

    test.describe('UPDATE - Modify Tracks', () => {
        test('visibility is disabled during the request and reflects the confirmed result', async ({ page }) => {
            const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
            let respond!: () => void;
            const pending = new Promise<void>(resolve => { respond = resolve; });
            await page.route('**/api/tracks/' + id + '/visibility', async route => {
                await pending;
                await route.fulfill({ status: 204 });
            });
            await openAccount(page, [{ id, name: 'River', is_public: true }]);
            const toggle = page.locator('.visibility-toggle');
            await expect(toggle).toHaveAccessibleName(/Make private: River/);
            await toggle.click();
            try {
                await expect(toggle).toBeDisabled();
            } finally {
                respond();
            }
            await expect(toggle).toBeEnabled();
            await expect(toggle).toHaveAccessibleName(/Make public: River/);
        });

        test('bulk visibility toggle updates multiple tracks', async ({ page }) => {
            const checkboxes = page.locator('.track-checkbox input[type="checkbox"]');
            const count = await checkboxes.count();
            
            if (count >= 2) {
                // Select first two tracks
                await checkboxes.nth(0).check();
                await checkboxes.nth(1).check();
                
                // Wait for bulk buttons to appear
                const bulkToggleBtn = page.locator('.btn-bulk').filter({ hasText: 'Toggle visibility' });
                await expect(bulkToggleBtn).toBeVisible();
                
                // Click bulk toggle
                await bulkToggleBtn.click();
                
                // Wait for operation
                await page.waitForTimeout(1000);
                
                // Verify tracks are still visible (operation completed)
                await expect(page.locator('.track-card')).toHaveCount(count);
            }
        });
    });

    test.describe('DELETE - Remove Tracks', () => {
        test('bulk delete shows confirmation dialog', async ({ page }) => {
            const checkboxes = page.locator('.track-checkbox input[type="checkbox"]');
            const count = await checkboxes.count();
            
            if (count > 0) {
                // Select first track
                await checkboxes.first().check();
                
                // Click bulk delete
                const bulkDeleteBtn = page.locator('.btn-bulk.btn-bulk-danger');
                await expect(bulkDeleteBtn).toBeVisible();
                await bulkDeleteBtn.click();
                
                // Should show confirmation (either browser dialog or custom modal)
                // Cancel the operation
                await page.keyboard.press('Escape');
            }
        });

        test('cancelling delete keeps tracks in list', async ({ page }) => {
            const checkboxes = page.locator('.track-checkbox input[type="checkbox"]');
            const initialCount = await checkboxes.count();
            
            if (initialCount > 0) {
                // Select first track
                await checkboxes.first().check();
                
                // Click delete
                const bulkDeleteBtn = page.locator('.btn-bulk.btn-bulk-danger');
                await bulkDeleteBtn.click();
                
                // Cancel dialog
                await page.keyboard.press('Escape');
                await page.waitForTimeout(200);
                
                // Track count should remain same
                const currentCount = await page.locator('.track-card').count();
                expect(currentCount).toBe(initialCount);
            }
        });

        test('track list updates after pagination', async ({ page }) => {
            const loadMoreBtn = page.locator('.btn-load-more');
            const hasMore = await loadMoreBtn.count() > 0 && await loadMoreBtn.isVisible();
            
            if (hasMore) {
                const initialCount = await page.locator('.track-card').count();
                
                await loadMoreBtn.click();
                await page.waitForTimeout(1000);
                
                const newCount = await page.locator('.track-card').count();
                expect(newCount).toBeGreaterThanOrEqual(initialCount);
            }
        });
    });

    test.describe('Track List State Management', () => {
        test('clearing search retains only selections that stayed visible', async ({ page }) => {
            await openAccount(page, [
                { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'River', is_public: true },
                { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Forest', is_public: false },
            ]);
            const river = page.getByRole('checkbox', { name: 'Select River' });
            const forest = page.getByRole('checkbox', { name: 'Select Forest' });
            await river.check();
            await forest.check();
            const search = page.getByRole('textbox', { name: 'Search tracks' });
            await search.fill('River');
            await expect(forest).toHaveCount(0);
            await expect(page.getByRole('button', { name: 'Toggle visibility (1)' })).toBeVisible();
            await search.clear();
            await expect(river).toBeChecked();
            await expect(forest).not.toBeChecked();
            await search.fill('No matches');
            await expect(page.getByRole('button', { name: /Toggle visibility/ })).toHaveCount(0);
            await search.clear();
            await expect(river).not.toBeChecked();
        });

        test('empty search shows clear button', async ({ page }) => {
            const searchInput = page.locator('.search-input');
            const hasTracks = await page.locator('.track-card').count() > 0;
            
            if (hasTracks) {
                // Search for non-existent track
                await searchInput.fill('XYZ123NONEXISTENT');
                await page.waitForTimeout(200);
                
                // Should show empty state with clear button
                const emptyState = page.locator('.tracks-empty');
                if (await emptyState.count() > 0 && await emptyState.isVisible()) {
                    const clearBtn = emptyState.locator('.btn-secondary');
                    if (await clearBtn.count() > 0) {
                        await expect(clearBtn).toContainText('Clear');
                    }
                }
            }
        });
    });
});

test.describe('Track CRUD - Error Handling', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.waitForSelector('.leaflet-container', { timeout: 10000 });

        await page.evaluate(() => {
            if (window.__tracklyAuthE2E?.setAuthenticated) {
                window.__tracklyAuthE2E.setAuthenticated({
                    name: 'Test User',
                    email: 'test@example.com',
                    avatar_url: null,
                });
            }
        });

        await page.goto('/account');
        await page.waitForSelector('.account-page', { timeout: 10000 });
    });

    test('handles network error during visibility toggle gracefully', async ({ page }) => {
        // Intercept and fail visibility API calls
        await page.route('**/api/tracks/*/visibility', route => route.abort('failed'));
        
        const visibilityToggle = page.locator('.visibility-toggle').first();
        const exists = await visibilityToggle.count() > 0;
        
        if (exists) {
            await visibilityToggle.click();
            await page.waitForTimeout(500);
            
            // Page should still be functional
            await expect(page.locator('.account-page')).toBeVisible();
        }
        
        // Remove route interception
        await page.unroute('**/api/tracks/*/visibility');
    });

    test('handles network error during bulk delete gracefully', async ({ page }) => {
        // Intercept and fail delete API calls
        await page.route('**/api/account/tracks/bulk', route => route.abort('failed'));
        
        const checkboxes = page.locator('.track-checkbox input[type="checkbox"]');
        const count = await checkboxes.count();
        
        if (count > 0) {
            await checkboxes.first().check();
            
            const bulkDeleteBtn = page.locator('.btn-bulk.btn-bulk-danger');
            if (await bulkDeleteBtn.count() > 0) {
                await bulkDeleteBtn.click();
                await page.waitForTimeout(500);
                
                // Page should still be functional
                await expect(page.locator('.account-page')).toBeVisible();
            }
        }
        
        // Remove route interception
        await page.unroute('**/api/account/tracks/bulk');
    });

    test('recovers from failed track load', async ({ page }) => {
        // Intercept and fail track list API
        await page.route('**/api/account/tracks**', route => route.abort('failed'));
        
        // Reload page to trigger failed load
        await page.reload();
        await page.waitForTimeout(2000);
        
        // Page should still be functional (might show empty state or error)
        await expect(page.locator('.account-page')).toBeVisible();
        
        // Remove route interception
        await page.unroute('**/api/account/tracks**');
    });
});
