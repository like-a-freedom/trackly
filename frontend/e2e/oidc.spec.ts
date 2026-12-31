import { test, expect } from '@playwright/test';

const issuer = 'https://id.example.org/auth/v1';
for (const google of [true, false]) {
    test(`custom sign-in with Google ${google ? 'enabled' : 'disabled'}`, async ({ page }) => {
        const name = google ? 'Example ID' : 'Rauthy';
        const provider = google ? 'https://login.example.net/realms/trails' : issuer;
        const authorize = provider + (google ? '/protocol/openid-connect/auth' : '/oidc/authorize');
        await page.route('**/api/**', route => {
            const path = new URL(route.request().url()).pathname;
            if (path === '/api/feature-flags') return route.fulfill({ json: {
                auth: true, editor: true, google, oidc: { name, issuer: provider },
            } });
            if (path === '/api/auth/oidc/login') return route.fulfill({ json: {
                authorization_url: authorize + '?state=flow', state: 'flow',
            } });
            if (path === '/api/auth/oidc/callback') return route.fulfill({ json: {
                access_token: 'fixture.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.fixture',
                user: { id: 'fixture', name: name + ' user', email: 'user@example.org' },
            } });
            return route.fulfill({ status: 401, json: {} });
        });
        await page.route(authorize + '*', route => route.fulfill({
            status: 302, headers: { location: new URL('/auth/oidc/callback?code=abc&state=flow', page.url()).href },
        }));
        await page.goto('/');
        const callback = page.waitForRequest('**/api/auth/oidc/callback');
        const signIn = page.locator('.login-button');
        if (google) {
            await signIn.click();
            const dialog = page.getByRole('dialog', { name: 'Sign in' });
            await expect(dialog.getByText('Sign in with Google')).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(dialog).toBeHidden();
            await signIn.click();
            await dialog.getByText('Sign in with ' + name).click();
        } else {
            await expect(signIn).toHaveAccessibleName('Sign in with ' + name);
            await signIn.click();
        }
        expect((await callback).postDataJSON()).toEqual({ code: 'abc', state: 'flow' });
        await expect(page).toHaveURL('/auth/oidc/callback');
        const skip = page.getByRole('button', { name: 'Skip' });
        await expect(skip.or(page.locator('.callback-success')).first()).toBeVisible();
        if (await skip.isVisible()) await skip.click();
        await expect(page).toHaveURL('/');
        await expect(page.locator('.user-button')).toHaveAccessibleName(name + ' user');
    });
}

for (const width of [320, 1440]) {
    test(`provider selection keeps a failed login recoverable at ${width}px`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
        const name = width === 320 ? 'MountainRoutePlanningCommunity' : 'Rauthy';
        const attempts: string[] = [];
        await page.route('**/api/**', route => {
            const path = new URL(route.request().url()).pathname;
            if (path === '/api/feature-flags') return route.fulfill({ json: {
                auth: true, editor: true, google: true, oidc: { name, issuer },
            } });
            if (path.endsWith('/login')) attempts.push(path);
            return route.fulfill({ status: path.endsWith('/login') ? 503 : 401, json: {} });
        });
        await page.goto('/account');
        const trigger = page.locator('.login-button');
        await trigger.click();
        const dialog = page.getByRole('dialog', { name: 'Sign in' });
        await page.screenshot({ path: info.outputPath('providers.png') });
        expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        await expect(dialog).toContainText('separate');
        const custom = dialog.getByRole('button', { name: 'Sign in with ' + name });
        await custom.click();
        await expect(dialog.getByRole('alert')).toContainText(name);
        await page.screenshot({ path: info.outputPath('retry.png') });
        await dialog.getByRole('button', { name: 'Sign in with Google' }).click();
        await expect(dialog.getByRole('alert')).toContainText('Google');
        expect(attempts).toEqual(['/api/auth/oidc/login', '/api/auth/google/login']);
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
        await expect(page.getByRole('alert')).toHaveCount(0);
    });
}

test('cancelling while the provider responds prevents a late redirect', async ({ page }) => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/**', async route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/feature-flags') return route.fulfill({ json: {
            auth: true, editor: true, google: true, oidc: { name: 'Rauthy', issuer },
        } });
        if (path === '/api/auth/oidc/login') {
            await pending;
            return route.fulfill({ status: 503 });
        }
        return route.fulfill({ status: 401 });
    });
    await page.goto('/account');
    const trigger = page.locator('.login-button');
    await trigger.click();
    const started = page.waitForRequest('**/api/auth/oidc/login');
    await page.getByRole('button', { name: 'Sign in with Rauthy' }).click();
    await started;
    await page.keyboard.press('Escape');
    try {
        await expect(trigger).toBeEnabled({ timeout: 2000 });
        await expect(trigger).toBeFocused();
    } finally { release(); }
});
