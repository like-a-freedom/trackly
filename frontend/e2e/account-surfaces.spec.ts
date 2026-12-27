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
        await revealTarget(page.getByRole('button', { name: 'Public. Make private: ' + tracks[0].name }));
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
        await expect(page.getByLabel('Nickname', { exact: true })).toHaveAttribute('maxlength', '30');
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
        await expect(page.getByRole('status')).toContainText('Sign-in cancelled');
        await revealTarget(page.getByRole('button', { name: 'Back to map', exact: true }));
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.screenshot({ path: info.outputPath(`callback-${width}.png`), animations: 'disabled' });
        await page.getByRole('button', { name: 'Back to map', exact: true }).click();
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
    await expect(page.locator('.track-count')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('account-loading.png'), animations: 'disabled' });
    complete();
    await expect(page.getByRole('alert')).toContainText('Could not load your tracks');
    await expect(page.locator('.track-count')).toHaveCount(0);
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
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const requests: string[] = [];
    // Keep the delayed response inside the browser. WebKit can bypass network
    // interception in a second tab while the first tab's route is pending.
    await context.exposeBinding('waitForRefresh', async ({ page: source }) => {
        requests.push(source === page ? 'first' : 'second');
        await pending;
    });
    await context.addInitScript(() => {
        const send = window.fetch;
        window.fetch = async (input, init) => {
            const url = new URL(input instanceof Request ? input.url : input, location.href);
            if (url.pathname === '/api/feature-flags') return Response.json({ auth: true, editor: true });
            if (url.pathname !== '/api/auth/refresh') return send(input, init);
            await (window as Window & { waitForRefresh(): Promise<void> }).waitForRefresh();
            return new Response(null, { status: 204 });
        };
    });
    const second = await context.newPage();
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

for (const width of [320, 844]) {
    test(`signed-out invitation has a compact readable rhythm at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 844 ? 320 : 568 });
        await page.route('**/api/auth/refresh', route => route.fulfill({ status: 401, json: { error: 'No session' } }));
        await page.goto('/account');
        const heading = page.getByRole('heading', { name: 'Sign in to view your tracks' });
        await expect(heading).toBeVisible();
        const title = await heading.boundingBox();
        const description = await page.getByText('Access your saved collection and account settings.').boundingBox();
        const action = await page.getByRole('button', { name: 'Sign in with Google', exact: true }).boundingBox();
        expect(description!.y - title!.y - title!.height).toBeLessThanOrEqual(20);
        expect(action!.y - description!.y - description!.height).toBeLessThanOrEqual(24);
        expect(action!.y + action!.height).toBeLessThanOrEqual(width === 844 ? 320 : 568);
    });
}

test('account collection keeps count concise and updates the saved nickname immediately', async ({ page }) => {
    await page.route('**/api/auth/me/nickname', route => route.fulfill({ status: 204 }));
    await page.goto('/account');
    await expect(page.locator('.track-count')).toHaveText('2 tracks');
    await expect(page.locator('#account-search-scope')).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Search tracks' }).fill('Evening');
    await expect(page.locator('.track-count')).toHaveText('1 of 2 tracks');
    await expect(page.getByRole('textbox', { name: 'Search tracks' })).toHaveAccessibleDescription('Searching all 2 tracks.');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Edit Nickname', exact: true }).click();
    await page.getByLabel('Nickname', { exact: true }).fill('Trail_runner');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Edit nickname' })).toBeHidden();
    await expect(page.locator('.header-user-name')).toHaveText('Trail_runner');
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeFocused();
});

test('paginated account search keeps its loaded scope and the remaining tracks reachable', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.route('**/api/account/tracks?**', route => {
        const offset = Number(new URL(route.request().url()).searchParams.get('offset'));
        return route.fulfill({ json: { tracks: offset ? [{ ...tracks[1], id: 'later', name: 'Later track' }] : tracks, total: 3 } });
    });
    await page.goto('/account');
    await expect(page.locator('.track-count')).toHaveText('2 tracks loaded');
    const search = page.getByRole('textbox', { name: 'Search tracks' });
    await search.fill('Later');
    await expect(search).toHaveAccessibleDescription('Searching 2 loaded tracks. 1 track not loaded yet.');
    await expect(page.getByText('No loaded tracks match your search', { exact: true })).toBeVisible();
    const more = page.getByRole('button', { name: 'Load more tracks to search', exact: true });
    const scope = await page.locator('#account-search-scope').boundingBox();
    const field = await search.boundingBox();
    expect(scope!.y).toBeGreaterThan(field!.y + field!.height);
    await revealTarget(more);
    await more.click();
    await expect(page.getByRole('link', { name: /Later track/ })).toBeVisible();
    await expect(page.locator('.track-count')).toHaveText('1 of 3 tracks');
    await expect(search).toHaveAccessibleDescription('Searching all 3 tracks.');
    await expect(more).toHaveCount(0);
});

for (const width of [320, 390]) {
    test(`account selection keeps rows steady and visibility states readable at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/account');
        const row = page.locator('.track-card').last();
        await expect(row.locator('.mobile-visibility')).toBeVisible();
        await expect(row.locator('.mobile-visibility')).toHaveText('Private');
        const before = await row.boundingBox();
        await row.locator('.track-info').focus();
        expect((await row.boundingBox())!.height).toBeCloseTo(before!.height);
        await row.getByRole('checkbox').check();
        expect((await row.boundingBox())!.y).toBeCloseTo(before!.y);
        await expect(row.getByRole('heading', { level: 3 })).toHaveText('Evening ride');
    });
}

test('visibility failure stays beside the track and retries the visibility action', async ({ page }) => {
    let attempts = 0;
    await page.route('**/api/tracks/*/visibility', route => ++attempts === 1
        ? route.fulfill({ status: 503 }) : route.fulfill({ status: 204 }));
    await page.goto('/account');
    const row = page.locator('.track-card').first();
    await row.getByRole('button', { name: /Make private:/ }).click();
    await expect(page.locator('.track-card')).toHaveCount(2);
    await expect(row.getByRole('alert')).toContainText('Could not change visibility');
    await row.getByRole('button', { name: 'Retry visibility change', exact: true }).click();
    await expect(row.getByRole('alert')).toHaveCount(0);
    await expect(row.getByRole('button', { name: /Make public:/ })).toBeVisible();
    await expect(row.getByRole('button', { name: /Make public:/ })).toBeFocused();
    await expect(page.getByRole('status')).toContainText(`${tracks[0].name} is now private.`);
    expect(attempts).toBe(2);
});

test('mixed visibility explains publication before changing any track', async ({ page }) => {
    let writes = 0;
    await page.route('**/api/account/tracks/bulk/visibility', route => {
        writes++;
        return route.fulfill({ json: { updated: tracks.map(track => ({ ...track, is_public: !track.is_public })) } });
    });
    await page.goto('/account');
    await page.getByRole('checkbox', { name: 'Select shown tracks', exact: true }).check();
    await page.getByRole('button', { name: 'Toggle visibility (2)', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Change track visibility?' });
    await expect(dialog).toContainText('1 track will become public and 1 track will become private.');
    expect(writes).toBe(0);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect(writes).toBe(0);
    await page.getByRole('button', { name: 'Toggle visibility (2)', exact: true }).click();
    await dialog.getByRole('button', { name: 'Change visibility', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Make public: ' + tracks[0].name })).toBeVisible();
    expect(writes).toBe(1);
});

for (const viewport of [{ width: 844, height: 390 }, { width: 320, height: 568 }]) {
    test(`a failed visibility change reveals its explanation and retry at ${viewport.width}px`, async ({ page }, info) => {
        await page.setViewportSize(viewport);
        let attempts = 0;
        await page.route('**/api/tracks/*/visibility', route => ++attempts === 1
            ? route.fulfill({ status: 503 }) : route.fulfill({ status: 204 }));
        await page.goto('/account');
        const row = page.locator('.track-card').last();
        await row.getByRole('button', { name: /Make public:/ }).click();
        await page.getByRole('dialog', { name: 'Make track public?' }).getByRole('button', { name: 'Make public', exact: true }).click();
        const failure = row.getByRole('alert');
        await expect(failure).toContainText('Could not change visibility. Please retry.');
        await expect(failure).toBeInViewport({ ratio: 1 });
        await expect(failure).toBeFocused();
        const retry = row.getByRole('button', { name: 'Retry visibility change', exact: true });
        await expect(retry).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: info.outputPath('account-feedback.png'), animations: 'disabled' });
        await retry.click();
        await page.getByRole('dialog', { name: 'Make track public?' }).getByRole('button', { name: 'Make public', exact: true }).click();
        await expect(failure).toHaveCount(0);
        expect(attempts).toBe(2);
    });
}

test('desktop selection actions remain usable at the end of a long list', async ({ page }) => {
    const many = Array.from({ length: 40 }, (_, i) => ({ ...tracks[i % 2], id: String(i), name: 'Route ' + i }));
    await page.route('**/api/account/tracks?**', route => route.fulfill({ json: { tracks: many, total: many.length } }));
    await page.setViewportSize({ width: 1366, height: 650 });
    await page.goto('/account');
    await page.getByRole('checkbox', { name: 'Select Route 39' }).check();
    const actions = page.locator('.tracks-toolbar');
    await expect(actions).toBeInViewport({ ratio: 1 });
    const header = (await page.locator('.account-header').boundingBox())!;
    expect((await actions.boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height);
    const remove = page.getByRole('button', { name: 'Delete (1)', exact: true });
    const box = (await remove.boundingBox())!;
    // Click the sticky action where it is displayed, without auto-scrolling the page.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole('dialog')).toContainText('Route 39');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('link').last()).toBeInViewport({ ratio: 1 });
    await expect(remove).toBeFocused();
});

for (const path of ['/auth/callback?error=access_denied', '/auth/google/callback']) {
    test('a zoomed browser can scroll to recovery on ' + path, async ({ page }) => {
        await page.setViewportSize({ width: 680, height: 230 });
        await page.goto(path);
        const back = page.getByRole('button', { name: 'Back to map' });
        await expect(back).toBeVisible();
        await page.mouse.move(260, 100);
        await page.mouse.wheel(0, 550);
        await expect(back).toBeInViewport({ ratio: 1 });
    });
}

test('partial account selection selects every shown track then clears consistently', async ({page}) => {
 await page.goto('/account');
 await page.locator('.track-checkbox input').first().check();
 const all=page.getByRole('checkbox',{name:'Select shown tracks',exact:true});
 await all.check();
 await expect(page.locator('.track-checkbox input:checked')).toHaveCount(2);
 await expect(all).toBeChecked();
 await all.uncheck();
 await expect(page.locator('.track-checkbox input:checked')).toHaveCount(0);
 await expect(all).not.toBeChecked();
});

test('backward keyboard navigation clears the variable account toolbar', async ({page}) => {
 await page.setViewportSize({width:1024,height:600});
 await page.route('**/api/account/tracks*',r=>r.fulfill({json:{tracks:Array.from({length:20},(_,i)=>({...tracks[0],id:`route-${i}`,name:`Route ${i+1}`})),total:35}}));
 await page.goto('/account');
 await page.getByRole('textbox',{name:'Search tracks',exact:true}).fill('Route');
 await page.locator('.track-checkbox input').last().check();
 for(let i=0;i<7;i++) {
  await page.keyboard.press('Shift+Tab');
  await expect.poll(()=>page.evaluate(()=>{
   const e=document.activeElement; if(!(e instanceof HTMLElement))return false;
   const b=e.getBoundingClientRect();
   return [b.top+2,b.top+b.height/2,b.bottom-2].every(y=>e.contains(document.elementFromPoint(b.x+b.width/2,y)));
  })).toBe(true);
 }
});

for (const action of ['visibility', 'deletion']) {
 test(`successful bulk ${action} announces the result and keeps keyboard focus`, async ({page}) => {
  await page.route('**/api/account/tracks/bulk**', route => route.fulfill({json:action==='visibility'
   ? {updated:[{...tracks[0],is_public:false}]} : {deleted:[tracks[0].id]}}));
  await page.goto('/account');
  await page.getByRole('checkbox',{name:'Select '+tracks[0].name,exact:true}).check();
  const button=page.getByRole('button',{name:action==='visibility'?'Toggle visibility (1)':'Delete (1)',exact:true});
  await button.focus();
  await button.press('Enter');
  if(action==='deletion') await page.getByRole('dialog').getByRole('button',{name:'Delete',exact:true}).click();
  await expect(page.getByRole('status')).toContainText(action==='visibility'?'Visibility changed for 1 track.':'1 track deleted.');
  await expect(page.getByRole('checkbox',{name:'Select shown tracks',exact:true})).toBeFocused();
 });
}

test('deleting the last selected track announces completion and focuses the list heading', async ({page}) => {
 await page.route('**/api/account/tracks?**', route=>route.fulfill({json:{tracks:[tracks[0]],total:1}}));
 await page.route('**/api/account/tracks/bulk', route=>route.fulfill({json:{deleted:[tracks[0].id]}}));
 await page.goto('/account');
 await page.getByRole('checkbox',{name:'Select shown tracks',exact:true}).check();
 await page.getByRole('button',{name:'Delete (1)',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Delete',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('1 track deleted.');
 await expect(page.getByRole('heading',{name:'My Tracks',exact:true})).toBeFocused();
});

test('private bulk selection explains public access and can be cancelled before writing', async ({page}) => {
 let writes=0;
 await page.route('**/api/account/tracks/bulk/visibility', route=>{writes++;return route.fulfill({json:{updated:[{...tracks[1],is_public:true}]}});});
 await page.goto('/account');
 await page.getByRole('checkbox',{name:'Select '+tracks[1].name,exact:true}).check();
 await page.getByRole('button',{name:'Toggle visibility (1)',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Change track visibility?'});
 await expect(dialog).toContainText('1 track will become public. Public tracks are visible to anyone.');
 await expect(dialog).toContainText('Evening ride → Public');
 expect(writes).toBe(0);
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
 expect(writes).toBe(0);
 await expect(page.getByRole('checkbox',{name:'Select '+tracks[1].name,exact:true})).toBeChecked();
 await page.getByRole('button',{name:'Toggle visibility (1)',exact:true}).click();
 await dialog.getByRole('button',{name:'Change visibility',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('Visibility changed for 1 track.');
 expect(writes).toBe(1);
 await page.getByRole('checkbox',{name:'Select '+tracks[1].name,exact:true}).check();
 await expect(page.getByText('Visibility changed for 1 track.',{exact:true})).toHaveCount(0);
});

for(const width of [390,1280]) {
 test(`account search focuses from its full surface at ${width}px`, async ({page})=>{
  await page.setViewportSize({width,height:800});
  await page.goto('/account');
  const box=page.locator('.search-box');
  const input=page.getByRole('textbox',{name:'Search tracks',exact:true});
  const rect=await box.boundingBox();
  for(const [x,y] of [[rect!.width/2,3],[rect!.width/2,rect!.height-3],[20,rect!.height/2]]) {
   await input.blur();
   await box.click({position:{x,y}});
   await expect(input).toBeFocused();
  }
 });
}

test('single private track publication can be cancelled and confirmed before writing', async ({ page }) => {
    let writes = 0;
    await page.route('**/api/tracks/*/visibility', (route) => {
        writes++;
        return route.fulfill({ status: 204 });
    });
    await page.goto('/account');
    const control = page.getByRole('button', { name: 'Private. Make public: Evening ride', exact: true });
    await control.click();
    const dialog = page.getByRole('dialog', { name: 'Make track public?' });
    await expect(dialog).toContainText('Anyone will be able to view this track.');
    await expect(dialog).toContainText('Evening ride');
    await expect(dialog).toHaveAccessibleDescription(/Anyone.*Evening ride/);
    expect(writes).toBe(0);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(control).toBeFocused();
    expect(writes).toBe(0);
    await control.click();
    await dialog.getByRole('button', { name: 'Make public', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Public. Make private: Evening ride', exact: true })).toBeVisible();
    expect(writes).toBe(1);
});

test('visibility completion preserves a deliberate move to search', async ({ page }) => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
        release = resolve;
    });
    await page.route('**/api/tracks/*/visibility', async (route) => {
        await pending;
        await route.fulfill({ status: 204 });
    });
    await page.goto('/account');
    await page
        .locator('.track-card')
        .first()
        .getByRole('button', { name: /Make private:/ })
        .click();
    const search = page.getByRole('textbox', { name: 'Search tracks', exact: true });
    await search.focus();
    release();
    await expect(page.getByRole('status')).toContainText(`${tracks[0].name} is now private.`);
    await expect(search).toBeFocused();
});

test('a late visibility error does not take focus from the same track checkbox', async ({ page }) => {
    let respond!: () => void;
    await page.route('**/api/tracks/*/visibility', async (route) => {
        await new Promise<void>((resolve) => { respond = resolve; });
        await route.fulfill({ status: 503 });
    });
    await page.goto('/account');
    const row = page.locator('.track-card').first();
    const checkbox = row.getByRole('checkbox');
    for (const name of [/Make private:/, /Retry visibility change/]) {
        const request = page.waitForRequest('**/api/tracks/*/visibility');
        await row.getByRole('button', { name }).click();
        await request;
        await expect(row.getByRole('alert')).toHaveCount(0);
        await checkbox.press('Space');
        await expect(checkbox).toBeFocused();
        respond();
        await expect(row.getByRole('alert')).toContainText('Could not change visibility');
        await expect(checkbox).toBeFocused();
    }
});

test('desktop track links provide a full 44px target', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/account');
    const link = page.locator('.track-card .track-info').last();
    const rect = await link.boundingBox();
    expect(rect!.height).toBeGreaterThanOrEqual(44);
});
