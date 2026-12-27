import { test, expect, type Page } from '@playwright/test';

const tracks = [
    { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Morning walk', length_km: 5.4, elevation_gain: 120, created_at: '2026-10-05T10:00:00Z', is_public: true },
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Evening ride', length_km: 12.3, elevation_gain: 240, created_at: '2026-10-06T10:00:00Z', is_public: false },
];
const avatarUrl = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="10"/></svg>';

async function mockAccount(page: Page) {
    await page.route('**/api/feature-flags', route => route.fulfill({ json: { auth: true, editor: true } }));
    const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
    await page.route('**/api/auth/refresh', route => route.fulfill({ json: { access_token: `fixture.${payload}.fixture` } }));
    await page.route('**/api/account/me', route => route.fulfill({ json: {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Test User', nickname: 'Test User',
        email: 'test@example.com', avatar_url: avatarUrl,
    } }));
    await page.route('**/api/account/tracks?**', route => route.fulfill({ json: { tracks, total: tracks.length } }));
    await page.route('**/api/auth/logout', route => route.fulfill({ status: 204 }));
}

async function openAccount(page: Page) {
    await mockAccount(page);
    await page.goto('/account');
    await expect(page.locator('.track-card')).toHaveCount(tracks.length);
}

test.describe('Account View Features', () => {
    test.beforeEach(async ({ page }) => {
        await openAccount(page);
    });

    test.describe('Track List Display', () => {
        test('displays tracks section with correct header', async ({ page }) => {
            const tracksSection = page.locator('.tracks-section');
            await expect(tracksSection).toBeVisible();

            const header = tracksSection.locator('.section-header h2');
            await expect(header).toHaveText('My Tracks');
        });

        test('the last track is reachable by scrolling the account on a short screen', async ({ page }) => {
            await page.setViewportSize({ width: 844, height: 320 });
            const lastTrack = page.getByRole('link', { name: /Evening ride/ });
            await expect(lastTrack).not.toBeInViewport({ ratio: 1 });
            await page.mouse.move(400, 245);
            await page.mouse.wheel(0, 600);
            await expect(lastTrack).toBeInViewport({ ratio: 1 });
            await lastTrack.click({ trial: true });
        });
    });

    test.describe('Search and Filter', () => {
        test('search input is visible when tracks exist', async ({ page }) => {
            const searchInput = page.locator('.search-input');

            await expect(searchInput).toBeVisible();
        });

        test('search input has correct placeholder', async ({ page }) => {
            const searchInput = page.locator('.search-input');

            await expect(searchInput).toHaveAttribute('placeholder', 'Search tracks...');
        });

        test('search filters tracks by name', async ({ page }) => {
            const searchInput = page.locator('.search-input');

            await searchInput.fill('Morning');
            await expect(page.locator('.track-name')).toHaveText(['Morning walk']);
            await searchInput.fill('UniqueNonExistentTrackName12345');
            await expect(page.locator('.track-card')).toHaveCount(0);
            await expect(page.getByText('No tracks match your search', { exact: true })).toBeVisible();
            await page.getByRole('button', { name: 'Clear search', exact: true }).click();
            await expect(page.locator('.track-card')).toHaveCount(tracks.length);
        });
    });

    test.describe('Track Selection', () => {
        test('each track has a checkbox', async ({ page }) => {
            const trackCards = page.locator('.track-card');

            const checkboxes = page.locator('.track-checkbox input[type="checkbox"]');
            const checkboxCount = await checkboxes.count();
            const trackCount = await trackCards.count();

            expect(checkboxCount).toBe(trackCount);
        });

        test('select all checkbox exists', async ({ page }) => {
            const selectAllLabel = page.locator('.select-all-label');
            await expect(selectAllLabel).toBeVisible();

            const selectAllCheckbox = selectAllLabel.locator('input[type="checkbox"]');
            await expect(selectAllCheckbox).toBeVisible();
        });

        test('bulk action buttons appear when tracks selected', async ({ page }) => {
            // Initially, bulk buttons should not be visible
            const bulkBtn = page.locator('.btn-bulk');
            await expect(bulkBtn).toHaveCount(0);

            // Select a track
            const firstCheckbox = page.locator('.track-checkbox input[type="checkbox"]').first();
            await firstCheckbox.check();

            // Now bulk buttons should appear
            const bulkButtons = page.locator('.btn-bulk');
            const buttonCount = await bulkButtons.count();
            expect(buttonCount).toBeGreaterThan(0);
        });
    });

    test.describe('Visibility Toggle', () => {
        test('each track has a visibility toggle button', async ({ page }) => {
            const trackCards = page.locator('.track-card');

            const visibilityButtons = page.locator('.visibility-toggle');
            const buttonCount = await visibilityButtons.count();
            const trackCount = await trackCards.count();

            expect(buttonCount).toBe(trackCount);
        });

        test('visibility toggle shows correct state', async ({ page }) => {
            const visibilityButton = page.locator('.visibility-toggle').first();

            const buttonText = await visibilityButton.textContent();
            expect(['Public', 'Private']).toContain(buttonText?.trim());
        });

        test('public tracks have green-styled toggle', async ({ page }) => {
            const publicToggle = page.locator('.visibility-toggle.public').first();

            const buttonText = await publicToggle.textContent();
            expect(buttonText?.trim()).toBe('Public');
        });
    });

    test.describe('Track Info Display', () => {
        test('track cards show name, distance, and date', async ({ page }) => {
            const trackCard = page.locator('.track-card').first();

            // Name
            const name = trackCard.locator('.track-name');
            await expect(name).toBeVisible();

            // Distance stat (contains "km")
            const stats = trackCard.locator('.track-stat');
            const statsCount = await stats.count();
            expect(statsCount).toBeGreaterThan(0);

            // Date
            const date = trackCard.locator('.track-date');
            await expect(date).toBeVisible();
        });

        test('track distance is formatted with 1 decimal place', async ({ page }) => {
            const distanceStat = page.locator('.track-stat').first();

            await expect(distanceStat).toHaveText('5.4 km');
        });
    });
});

test('empty accounts offer import on first load', async ({ page }) => {
    await mockAccount(page);
    await page.route('**/api/account/tracks?**', route => route.fulfill({ json: { tracks: [], total: 0 } }));
    await page.goto('/account');
    await expect(page.getByText("You don't have any tracks yet", { exact: true })).toBeVisible();
    await expect(page.locator('.track-card')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Upload a track', exact: true })).toBeVisible();
});

test.describe('Account View Mobile', () => {
    test.use({ viewport: { width: 375, height: 667 } });

    test.beforeEach(async ({ page }) => {
        await openAccount(page);
    });

    test('visibility toggle shows icon only on mobile', async ({ page }) => {
        const visibilityButton = page.locator('.visibility-toggle').first();

        // On mobile, text should be hidden (via CSS display: none)
        const span = visibilityButton.locator('span');

        // Check if span is hidden via CSS
        const display = await span.evaluate((el) =>
            window.getComputedStyle(el).display
        );
        expect(display).toBe('none');
    });

    test('mobile bulk actions sit below search and stay inside the screen', async ({ page }) => {
        const input = (await page.locator('.search-input').boundingBox())!;
        const actions = (await page.locator('.toolbar-actions').boundingBox())!;
        expect(actions.y).toBeGreaterThan(input.y + input.height);
        expect(actions.x + actions.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    });
});

test.describe('Account View - Settings Menu', () => {
    test.beforeEach(async ({ page }) => {
        await openAccount(page);
    });

    test('opens settings menu when clicking settings button', async ({ page }) => {
        const settingsBtn = page.locator('.settings-btn');
        await expect(settingsBtn).toBeVisible();

        await settingsBtn.click();

        const settingsMenu = page.locator('.settings-menu');
        await expect(settingsMenu).toBeVisible();
    });

    test('settings menu contains all expected options', async ({ page }) => {
        await page.locator('.settings-btn').click();

        const menuItems = page.locator('.menu-item');
        await expect(menuItems).toHaveCount(3);

        const menuTexts = await menuItems.allTextContents();
        expect(menuTexts.some(text => text.includes('Edit Nickname'))).toBe(true);
        expect(menuTexts.some(text => text.includes('Delete Account'))).toBe(true);
        expect(menuTexts.some(text => text.includes('Sign Out'))).toBe(true);
    });

    test('delete account option has danger styling', async ({ page }) => {
        await page.locator('.settings-btn').click();

        const deleteMenuItem = page.locator('.menu-item-danger').filter({ hasText: 'Delete Account' });
        await expect(deleteMenuItem).toBeVisible();

        const color = await deleteMenuItem.evaluate(el =>
            window.getComputedStyle(el).color
        );
        const dangerColor = await page.evaluate(() => {
            const probe = document.createElement('span');
            probe.style.color = 'var(--color-danger)';
            document.body.append(probe);
            const resolvedColor = getComputedStyle(probe).color;
            probe.remove();
            return resolvedColor;
        });
        expect(color).toBe(dangerColor);
    });

    test('closes settings menu when clicking outside', async ({ page }) => {
        await page.locator('.settings-btn').click();
        await expect(page.locator('.settings-menu')).toBeVisible();

        // Click outside the menu
        await page.locator('.account-header').click({ position: { x: 10, y: 10 } });

        await expect(page.locator('.settings-menu')).not.toBeVisible();
    });
});

test.describe('Account View - Nickname Editing', () => {
    test.beforeEach(async ({ page }) => {
        await openAccount(page);
    });

    test('opens nickname modal from settings menu', async ({ page }) => {
        await page.locator('.settings-btn').click();
        await page.locator('.menu-item').filter({ hasText: 'Edit Nickname' }).click();

        const modal = page.locator('.modal-overlay');
        await expect(modal).toBeVisible();

        const modalTitle = page.locator('.modal-header h3');
        await expect(modalTitle).toHaveText('Edit Nickname');
    });

    test('closes nickname modal with cancel button', async ({ page }) => {
        await page.locator('.settings-btn').click();
        await page.locator('.menu-item').filter({ hasText: 'Edit Nickname' }).click();

        await expect(page.locator('.modal-overlay')).toBeVisible();

        await page.locator('.btn-cancel').click();
        await expect(page.locator('.modal-overlay')).not.toBeVisible();
    });

    test('closes nickname modal with X button', async ({ page }) => {
        await page.locator('.settings-btn').click();
        await page.locator('.menu-item').filter({ hasText: 'Edit Nickname' }).click();

        await expect(page.locator('.modal-overlay')).toBeVisible();

        await page.locator('.modal-close').click();
        await expect(page.locator('.modal-overlay')).not.toBeVisible();
    });

    test('nickname input has correct placeholder and constraints', async ({ page }) => {
        await page.locator('.settings-btn').click();
        await page.locator('.menu-item').filter({ hasText: 'Edit Nickname' }).click();

        const input = page.locator('#nickname-input');
        await expect(input).toHaveAttribute('maxlength', '30');
        await expect(input).toHaveAttribute('placeholder', 'Enter a nickname...');
    });

    test('shows validation hint for nickname format', async ({ page }) => {
        await page.locator('.settings-btn').click();
        await page.locator('.menu-item').filter({ hasText: 'Edit Nickname' }).click();

        const hint = page.locator('.form-hint');
        await expect(hint).toContainText('3-30 characters');
        await expect(hint).toContainText('Latin letters, numbers, underscores and hyphens');
    });

    test('save button is disabled when nickname is unchanged', async ({ page }) => {
        await page.locator('.settings-btn').click();
        await page.locator('.menu-item').filter({ hasText: 'Edit Nickname' }).click();

        const saveBtn = page.locator('.btn-primary');
        await expect(saveBtn).toBeDisabled();
    });
});

test.describe('Account View - Header Display', () => {
    test.beforeEach(async ({ page }) => {
        await openAccount(page);
    });

    test('displays user name in header', async ({ page }) => {
        const userName = page.locator('.header-user-name');
        await expect(userName).toBeVisible();
        await expect(userName).toHaveText('Test User');
    });

    test('displays user avatar when URL is provided', async ({ page }) => {
        const avatar = page.locator('.header-avatar img');
        await expect(avatar).toBeVisible();
        await expect(avatar).toHaveAttribute('src', avatarUrl);
    });

    test('back button navigates to home page', async ({ page }) => {
        const backBtn = page.locator('.back-btn');
        await expect(backBtn).toBeVisible();

        await backBtn.click();

        await expect(page).toHaveURL('/');
    });
});

test.describe('Account View - Loading States', () => {
    test('shows loading state while initializing', async ({ page }) => {
        await mockAccount(page);
        let releaseProfile!: () => void;
        const profileReady = new Promise<void>(resolve => { releaseProfile = resolve; });
        await page.route('**/api/account/me', async route => {
            await profileReady;
            await route.fallback();
        });
        try {
            await page.goto('/account');
            await expect(page.locator('.loading-container')).toBeVisible();
        } finally {
            releaseProfile();
        }
        await expect(page.locator('.track-card')).toHaveCount(tracks.length);
        await expect(page.locator('.loading-container')).toHaveCount(0);
    });

    test('shows tracks loading indicator when fetching', async ({ page }) => {
        await mockAccount(page);
        let releaseTracks!: () => void;
        const tracksReady = new Promise<void>(resolve => { releaseTracks = resolve; });
        await page.route('**/api/account/tracks?**', async route => {
            await tracksReady;
            await route.fallback();
        });
        try {
            await page.goto('/account');
            await expect(page.locator('.tracks-loading')).toBeVisible();
            await expect(page.locator('.tracks-empty')).toHaveCount(0);
        } finally {
            releaseTracks();
        }
        await expect(page.locator('.track-card')).toHaveCount(tracks.length);
        await expect(page.locator('.tracks-loading')).toHaveCount(0);
    });
});

test.describe('Account View - Track Navigation', () => {
    test.beforeEach(async ({ page }) => {
        await openAccount(page);
    });

    test('clicking track info navigates to track detail', async ({ page }) => {
        const trackCard = page.locator('.track-card').first();

        const trackInfo = trackCard.locator('.track-info');
        await trackInfo.click();

        // Should navigate to track detail page
        await expect(page).toHaveURL(/\/track\//);
    });
});

test.describe('Account View - Track Count Display', () => {
    test.beforeEach(async ({ page }) => {
        await openAccount(page);
    });

    test('displays track count in header', async ({ page }) => {
        const trackCount = page.locator('.track-count');
        await expect(trackCount).toBeVisible();

        const text = await trackCount.textContent();
        expect(text).toBe('2 tracks');
    });

    test('track count updates when filtering', async ({ page }) => {
        const searchInput = page.locator('.search-input');

        await expect(page.locator('.track-count')).toHaveText('2 tracks');
        await searchInput.fill('Morning');
        await expect(page.locator('.track-count')).toHaveText('1 of 2 tracks');
        await searchInput.fill('NonExistentTrack');
        await expect(page.locator('.track-count')).toHaveText('0 of 2 tracks');
    });
});

test.describe('Account View - Logout Flow', () => {
    test.beforeEach(async ({ page }) => {
        await openAccount(page);
    });

    test('sign out option is available in settings menu', async ({ page }) => {
        await page.locator('.settings-btn').click();

        const signOutBtn = page.locator('.menu-item').filter({ hasText: 'Sign Out' });
        await expect(signOutBtn).toBeVisible();
    });

    test('clicking sign out redirects to home', async ({ page }) => {
        await page.locator('.settings-btn').click();
        await page.locator('.menu-item').filter({ hasText: 'Sign Out' }).click();

        // Should redirect to home page
        await expect(page).toHaveURL('/', { timeout: 5000 });
    });
});

test.describe('Account View - Error Handling', () => {
    test('handles network errors gracefully', async ({ page }) => {
        await mockAccount(page);
        await page.route('**/api/account/tracks?**', route => route.abort('failed'));
        await page.goto('/account');
        await expect(page.getByRole('alert')).toHaveText(/Could not load your tracks/);
        await expect(page.getByText("You don't have any tracks yet", { exact: true })).toHaveCount(0);
        await page.unroute('**/api/account/tracks?**');
        await page.route('**/api/account/tracks?**', route => route.fulfill({ json: { tracks, total: tracks.length } }));
        await page.getByRole('button', { name: 'Retry loading tracks', exact: true }).click();
        await expect(page.locator('.track-card')).toHaveCount(tracks.length);
        await expect(page.getByRole('alert')).toHaveCount(0);
    });
});

test.describe('Account View - Accessibility', () => {
    test.beforeEach(async ({ page }) => {
        await openAccount(page);
    });

    test('search input has correct ARIA attributes', async ({ page }) => {
        const searchInput = page.locator('.search-input');

        // Should have placeholder for accessibility
        await expect(searchInput).toHaveAttribute('placeholder', 'Search tracks...');
    });

    test('checkboxes are keyboard accessible', async ({ page }) => {
        const firstCheckbox = page.locator('.track-checkbox input[type="checkbox"]').first();

        await firstCheckbox.focus();
        await expect(firstCheckbox).toBeFocused();

        // Should be checkable via keyboard
        await page.keyboard.press('Space');
        await expect(firstCheckbox).toBeChecked();
    });

    test('buttons have descriptive text', async ({ page }) => {
        const backBtn = page.locator('.back-btn');
        await expect(backBtn).toContainText('Back');

        const settingsBtn = page.locator('.settings-btn');
        await expect(settingsBtn).toHaveAttribute('data-tooltip', 'Settings');
    });
});

async function mockTrackPage(page: Page) {
    await page.route(/https:\/\/.*\.tile\.openstreetmap\.org\//, route => route.fulfill({ status: 204 }));
    await page.route('**/api/tracks/' + tracks[0].id + '**', route => route.fulfill({ json: {
        ...tracks[0], geom_geojson: { type: 'MultiLineString', coordinates: [[[37.82, 56.04], [37.83, 56.05]]] },
    } }));
}

test('returning from a track restores loaded pages, search and only selections still in the account', async ({ page }) => {
    await mockAccount(page);
    await page.route('**/api/account/tracks?**', route => {
        const offset = Number(new URL(route.request().url()).searchParams.get('offset'));
        return route.fulfill({ json: { tracks: [tracks[1 - offset]], total: 2 } });
    });
    await page.goto('/account');
    await mockTrackPage(page);
    await page.locator('.search-input').fill('ing');
    await page.getByRole('button', { name: 'Load more tracks to search' }).click();
    await page.getByLabel('Select Evening ride').check();
    await page.getByLabel('Select Morning walk').check();
    await page.getByRole('link', { name: /Morning walk/ }).click();
    await expect(page.locator('.track-detail-flyout')).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('link', { name: /Morning walk/ })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Delete (2)', exact: true })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('.track-detail-flyout')).toBeVisible();
    await page.route('**/api/account/tracks?**', route => route.fulfill({ json: { tracks: [tracks[0]], total: 1 } }));
    await page.goBack();
    await expect(page.locator('.search-input')).toHaveValue('ing');
    await expect(page.getByLabel('Select Morning walk')).toBeChecked();
    await expect(page.getByRole('button', { name: 'Delete (1)', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /Morning walk/ })).toBeFocused();
});

test('late account pages do not override a new search or select hidden tracks on Back', async ({ page }) => {
    await openAccount(page);
    await mockTrackPage(page);
    await page.getByLabel('Select Evening ride').check();
    await page.getByRole('link', { name: /Morning walk/ }).click();
    await expect(page.locator('.track-detail-flyout')).toBeVisible();
    let release!: () => void;
    const secondPage = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/account/tracks?**', async route => {
        const offset = Number(new URL(route.request().url()).searchParams.get('offset'));
        if (offset > 0) await secondPage;
        await route.fulfill({ json: { tracks: [tracks[offset]], total: 2 } });
    });
    await page.goBack();
    const search = page.locator('.search-input');
    await search.fill('Morning');
    release();
    await expect(page.getByText('1 of 2 tracks', { exact: true })).toBeVisible();
    await expect(search).toBeFocused();
    await expect(page.locator('.btn-bulk')).toHaveCount(0);
});

test('Retry after a failed return to the account restores the selection and focus', async ({ page }) => {
    await openAccount(page);
    await mockTrackPage(page);
    await page.locator('.search-input').fill('Morning');
    await page.getByLabel('Select Morning walk').check();
    const link = page.getByRole('link', { name: /Morning walk/ });
    await link.click();
    await expect(page.locator('.track-detail-flyout')).toBeVisible();
    await page.route('**/api/account/tracks?**', route => route.fulfill({ status: 503 }), { times: 1 });
    await page.goBack();
    await page.getByRole('button', { name: 'Retry loading tracks' }).click();
    await expect(page.locator('.search-input')).toHaveValue('Morning');
    await expect(page.getByLabel('Select Morning walk')).toBeChecked();
    await expect(link).toBeFocused();
});
