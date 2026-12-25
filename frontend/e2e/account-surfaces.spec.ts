import { test, expect } from '@playwright/test';
import { revealTarget } from './helpers/surfaceTargets';

const user = {
    user_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    name: 'A long account name for narrow screens',
    nickname: 'A long account name for narrow screens',
    email: 'account@example.invalid',
};
const tracks = [
    {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        name: 'Длинное название трека вдоль леса и через мост',
        length_km: 5.4,
        elevation_gain: 120,
        created_at: '2026-10-05T10:00:00Z',
        is_public: true,
    },
    {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        name: 'Evening ride',
        length_km: 12.3,
        elevation_gain: 240,
        created_at: '2026-10-06T10:00:00Z',
        is_public: false,
    },
];
const token =
    'fixture.' +
    Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') +
    '.fixture';

test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === '/api/feature-flags') return route.fulfill({ json: { auth: true, editor: true } });
        if (url.pathname === '/api/auth/refresh') return route.fulfill({ json: { access_token: token } });
        if (url.pathname === '/api/account/me') return route.fulfill({ json: user });
        if (url.pathname === '/api/account/tracks')
            return route.fulfill({ json: { tracks, total: tracks.length } });
        return route.fulfill({ json: { type: 'FeatureCollection', features: [] } });
    });
});
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
for (const width of [320, 390, 844, 1280]) {
    test(`account controls and nickname workflow retain accessible sizes at ${width}px`, async ({
        page,
    }, info) => {
        await page.setViewportSize({ width, height: width === 844 ? 390 : 800 });
        await page.goto('/account');
        await expect(page.locator('.track-card')).toHaveCount(2);
        await revealTarget(page.getByRole('button', { name: 'Settings', exact: true }));
        await revealTarget(page.getByRole('button', { name: 'Back to map', exact: true }));
        await revealTarget(page.getByRole('button', { name: 'Make private: ' + tracks[0].name }));
        if (width <= 390) {
            const lines = await page
                .locator('.track-name')
                .first()
                .evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight));
            expect(lines).toBeCloseTo(2, 1);
        }
        await page.getByRole('checkbox', { name: 'Select ' + tracks[0].name, exact: true }).check();
        await revealTarget(page.getByRole('button', { name: 'Toggle visibility (1)', exact: true }));
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.screenshot({
            path: info.outputPath(`account-${width}.png`),
            fullPage: true,
            animations: 'disabled',
        });
        await page.getByRole('button', { name: 'Settings', exact: true }).click();
        await page.getByRole('button', { name: 'Edit Nickname', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Edit nickname' });
        await expect(dialog).toBeVisible();
        await revealTarget(page.getByRole('button', { name: 'Close nickname editor', exact: true }));
        const fieldBounds = await page.getByLabel('Nickname', { exact: true }).boundingBox();
        const dialogBounds = await dialog.boundingBox();
        expect(fieldBounds!.x + fieldBounds!.width).toBeLessThanOrEqual(
            dialogBounds!.x + dialogBounds!.width - 16,
        );
        await expect(page.getByRole('button', { name: 'Close nickname editor', exact: true })).toBeFocused();
        await page.getByRole('button', { name: 'Close nickname editor', exact: true }).press('Tab');
        await expect(page.getByLabel('Nickname', { exact: true })).toBeFocused();
        await expect(page.locator('#nickname-hint')).toContainText('3-30 characters');
        await page.getByLabel('Nickname', { exact: true }).fill('a');
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(page.getByRole('alert')).toContainText('3-30 characters');
        await expect(page.getByLabel('Nickname', { exact: true })).toHaveAttribute('aria-invalid', 'true');
        await expect(page.locator('#nickname-hint')).toBeHidden();
        await expect(page.getByLabel('Nickname', { exact: true })).toHaveAccessibleDescription(
            await page.getByRole('alert').innerText(),
        );
        await page.screenshot({ path: info.outputPath(`nickname-${width}.png`), animations: 'disabled' });
        await page.getByLabel('Nickname', { exact: true }).press('Escape');
        await expect(dialog).toBeHidden();
        await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeFocused();
    });
    test(`callback failure remains readable and recoverable at ${width}px`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: width === 844 ? 390 : 800 });
        await page.goto(
            '/auth/callback?error=access_denied&error_description=' +
                encodeURIComponent('Sign in was cancelled. You can return to the map and try again.'),
        );
        await expect(page.getByRole('alert')).toContainText('Sign in failed');
        await revealTarget(page.getByRole('button', { name: 'Return to Home', exact: true }));
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.screenshot({ path: info.outputPath(`callback-${width}.png`), animations: 'disabled' });
        await page.getByRole('button', { name: 'Return to Home', exact: true }).click();
        await expect(page).toHaveURL('/');
    });
}
test('account button has the same target size as map tools', async ({ page }, info) => {
    await page.goto('/');
    const account = page.getByRole('button', { name: user.name, exact: true });
    await revealTarget(account);
    await page.screenshot({ path: info.outputPath('account-entry.png'), animations: 'disabled' });
    await account.click();
    await expect(page).toHaveURL('/account');
});

test('callback announces loading and success before completing the existing redirect', async ({ page }, info) => {
    await page.addInitScript(() => sessionStorage.setItem('oauth_state', 'fixture-state'));
    let refreshes = 0;
    page.on('request', request => { if (new URL(request.url()).pathname === '/api/auth/refresh') refreshes++; });
    let complete!: () => void;
    const waiting = new Promise<void>((resolve) => {
        complete = resolve;
    });
    await page.route('**/api/auth/google/callback', async (route) => {
        await waiting;
        return route.fulfill({ json: { access_token: token, user } });
    });
    await page.goto('/auth/google/callback?code=fixture-code&state=fixture-state');
    await expect(page.getByRole('status')).toContainText('Completing sign in');
    await page.screenshot({ path: info.outputPath('callback-loading.png'), animations: 'disabled' });
    complete();
    await expect(page).toHaveURL('/auth/google/callback');
    expect(refreshes).toBe(0);
    await expect(page.locator('.callback-success')).toContainText('Signed in successfully!');
    await page.screenshot({ path: info.outputPath('callback-success.png'), animations: 'disabled' });
    await expect(page).toHaveURL('/');
});

test('signed-out account offers sign in and announces a failed attempt', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.route('**/api/auth/refresh', (route) =>
        route.fulfill({ status: 401, json: { error: 'No session' } }),
    );
    await page.route('**/api/auth/google/login', (route) =>
        route.fulfill({ status: 503, json: { error: 'Unavailable' } }),
    );
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'Sign in to view your tracks' })).toBeVisible();
    const signIn = page.getByRole('button', { name: 'Sign in with Google', exact: true });
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0);
    await expect(page.locator('.header-profile')).toHaveCount(0);
    await expect(signIn).not.toHaveAttribute('data-tooltip', 'Sign in with Google');
    await revealTarget(signIn);
    await expect(signIn).toHaveText('Sign in with Google');
    await signIn.click();
    await expect(page.getByRole('alert')).toContainText('Could not start sign-in. Please try again.');
    await expect(signIn).toBeEnabled();
    await page.screenshot({ path: info.outputPath('account-signed-out.png'), animations: 'disabled' });
});

test('collection loading and retry retain their roles and empty upload path', async ({ page }, info) => {
    let refreshes = 0;
    page.on('request', request => { if (new URL(request.url()).pathname === '/api/auth/refresh') refreshes++; });
    let complete!: () => void;
    const waiting = new Promise<void>((resolve) => {
        complete = resolve;
    });
    let fail = true;
    await page.route('**/api/account/tracks?**', async (route) => {
        if (fail) {
            await waiting;
            return route.fulfill({ status: 503, json: { error: 'Unavailable' } });
        }
        return route.fulfill({ json: { tracks: [], total: 0 } });
    });
    await page.goto('/account');
    await expect(page.getByRole('status')).toContainText('Loading tracks');
    await page.screenshot({ path: info.outputPath('account-loading.png'), animations: 'disabled' });
    complete();
    await expect(page.getByRole('alert')).toContainText('Could not load your tracks');
    await page.screenshot({ path: info.outputPath('account-error.png'), animations: 'disabled' });
    fail = false;
    await page.getByRole('button', { name: 'Retry loading tracks', exact: true }).click();
    await expect(page.getByText("You don't have any tracks yet", { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('account-empty.png'), animations: 'disabled' });
    await page.getByRole('button', { name: 'Upload a track', exact: true }).click();
    await expect(page).toHaveURL('/');
});

test('account deletion can be cancelled in a short viewport with large text', async ({ page }, info) => {
    await page.setViewportSize({ width: 568, height: 320 });
    await page.goto('/account');
    await page.addStyleTag({ content: 'html { font-size: 125% !important; }' });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const settings = page.getByRole('button', { name: 'Settings', exact: true });
    const top = (await settings.boundingBox())!.y;
    await page.getByText('Delete Account', { exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete Account?' });
    await expect(dialog).toHaveAccessibleDescription(/permanently delete/);
    expect((await page.locator('.account-page button[aria-label="Settings"]').boundingBox())!.y).toBeCloseTo(top);
    const cancel = dialog.getByRole('button', { name: 'Cancel' });
    await expect(cancel).toBeFocused();
    await revealTarget(cancel);
    await revealTarget(dialog.getByRole('button', { name: 'Delete Account' }));
    await page.screenshot({ path: info.outputPath('account-confirm.png'), animations: 'disabled' });
    await cancel.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL('/account');
});

test('sign in feedback fits a narrow map and keeps attribution accessible', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.route('**/api/auth/refresh', (route) =>
        route.fulfill({ status: 401, json: { error: 'No session' } }),
    );
    await page.route('**/api/auth/google/login', (route) =>
        route.fulfill({ status: 503, json: { error: 'Unavailable' } }),
    );
    await page.goto('/');
    const login = page.locator('.login-button');
    await login.click();
    const feedback = page.getByRole('alert');
    await expect(feedback).toContainText('Could not start sign-in. Please try again.');
    await expect(feedback).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.leaflet-control-attribution')).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('map-signin.png'), animations: 'disabled' });
});

test('nickname and deletion use one backdrop and keep their actions reachable on short screens', async ({
    page,
}) => {
    await page.setViewportSize({ width: 844, height: 320 });
    await page.goto('/account');
    const settings = page.getByRole('button', { name: 'Settings', exact: true });
    await settings.click();
    await page.getByRole('button', { name: 'Edit Nickname' }).click();
    const modal = page.getByRole('dialog', { name: 'Edit nickname' });
    await page.getByLabel('Nickname', { exact: true }).fill('a');
    await modal.getByRole('button', { name: 'Save' }).click();
    await expect(modal.getByRole('alert')).toBeVisible();
    const backdrop = () =>
        page.getByRole('dialog').evaluate((el) => getComputedStyle(el.parentElement!).backgroundColor);
    const shade = await backdrop();
    const { y, height } = (await modal.boundingBox())!;
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y + height).toBeLessThanOrEqual(320);
    await revealTarget(modal.getByRole('button', { name: 'Cancel' }));
    await modal.getByRole('button', { name: 'Cancel' }).click();
    await settings.click();
    await page.getByText('Delete Account', { exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Delete Account?' })).toBeVisible();
    expect(await backdrop()).toBe(shade);
});

test('settings discloses state and Escape returns focus from its first action', async ({ page }) => {
    await page.goto('/account');
    const settings = page.getByRole('button', { name: 'Settings', exact: true });
    await settings.press('Enter');
    const edit = page.getByRole('button', { name: 'Edit Nickname' });
    await expect(edit).toBeVisible();
    await expect(settings).toHaveAttribute('aria-expanded', 'true');
    await expect(settings).toHaveAttribute('aria-controls', 'account-settings');
    await edit.press('Escape');
    await expect(edit).toBeHidden();
    await expect(settings).toBeFocused();
    await expect(settings).toHaveAttribute('aria-expanded', 'false');
    await settings.press('Enter');
    await settings.press('Escape');
    await expect(edit).toBeHidden();
});

test('selection reveals a complete long name and zero metrics remain distinct from missing data', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.route('**/api/account/tracks*', r => r.fulfill({ json: { tracks: [
        { ...tracks[0], length_km: 0, elevation_gain: 0 },
        { ...tracks[1], length_km: null, elevation_gain: null },
    ], total: 2 } }));
    await page.goto('/account');
    const item = page.locator('.track-card').first();
    await item.getByRole('checkbox').check();
    const name = item.locator('.track-name');
    expect(await name.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await expect(item).toContainText('0.0 km');
    await expect(item).toContainText('0 m');
    await expect(page.locator('.track-card').last()).not.toContainText(/N\/A|0\.0 km|0 m/);
});

test('deletion identifies exactly which long names are selected before confirmation', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/account');
    await page.getByRole('checkbox', { name: 'Select ' + tracks[0].name, exact: true }).check();
    await page.getByRole('button', { name: 'Delete (1)' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete Tracks' });
    await expect(dialog.getByRole('listitem')).toHaveText([tracks[0].name]);
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.track-card')).toHaveCount(2);
});

test('linking guest tracks can be retried without replaying the Google code', async ({ page }) => {
    await page.addInitScript(() => {
        sessionStorage.setItem('oauth_state', 'fixture-state');
        sessionStorage.setItem('auth_return_to', '/account');
        sessionStorage.setItem('pending_migration_session_id', 'guest');
    });
    let exchanges = 0;
    let attempts = 0;
    await page.route('**/api/auth/google/callback', route => {
        exchanges++;
        return route.fulfill({ json: { access_token: token, user } });
    });
    await page.route('**/api/auth/migrate-session-tracks', route => {
        attempts++;
        return attempts === 1
            ? route.fulfill({ status: 503 })
            : route.fulfill({ json: { tracks_migrated: 2, pois_migrated: 1 } });
    });
    await page.goto('/auth/callback?code=fixture-code&state=fixture-state');
    await page.getByRole('button', { name: 'Link tracks' }).click();
    await expect(page.getByRole('dialog')).toContainText('Could not link tracks');
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByRole('status')).toContainText('Linked 2 tracks and 1 POI.');
    await expect(page).toHaveURL('/account');
    expect(exchanges).toBe(1);
    expect(attempts).toBe(2);
    expect(await page.evaluate(() => sessionStorage.getItem('pending_migration_session_id'))).toBeNull();
});

test('two tabs serialize refresh before the browser rotates a shared cookie', async ({ context, page }) => {
    const second = await context.newPage();
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const requests: string[] = [];
    for (const [label, tab] of [['first', page], ['second', second]] as const) {
        tab.on('request', request => {
            if (request.url().endsWith('/api/auth/refresh')) requests.push(label);
        });
        await tab.route('**/api/feature-flags', route => route.fulfill({ json: { auth: true, editor: true } }));
        await tab.route('**/api/auth/refresh', async route => {
            await pending;
            await route.fulfill({ status: 204 });
        });
    }
    try {
        await page.goto('/account');
        await expect.poll(() => requests).toEqual(['first']);
        await second.goto('/account');
        await expect.poll(() => second.evaluate(async () => {
            const locks = await navigator.locks.query();
            return locks.pending?.some(lock => lock.name === 'trackly-session');
        })).toBe(true);
        expect(requests).toEqual(['first']);
    } finally {
        release();
    }
    await expect.poll(() => requests).toEqual(['first', 'second']);
    await expect(second.getByRole('heading', { name: 'Sign in to view your tracks' })).toBeVisible();
    await second.close();
});
