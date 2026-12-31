import { test, expect } from '@playwright/test';

const issuer = 'https://id.example.org/auth/v1';
for (const google of [true, false]) {
    test(`custom sign-in with Google ${google ? 'enabled' : 'disabled'}`, async ({ page }) => {
        await page.route('**/api/**', route => {
            const path = new URL(route.request().url()).pathname;
            if (path === '/api/feature-flags') return route.fulfill({ json: {
                auth: true, editor: true, google, oidc: { name: 'Rauthy', issuer },
            } });
            if (path === '/api/auth/oidc/login') return route.fulfill({ json: {
                authorization_url: issuer + '/oidc/authorize?state=flow', state: 'flow',
            } });
            if (path === '/api/auth/oidc/callback') return route.fulfill({ json: {
                access_token: 'fixture.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.fixture',
                user: { id: 'fixture', name: 'Rauthy user', email: 'user@example.org' },
            } });
            return route.fulfill({ status: 401, json: {} });
        });
        await page.route(issuer + '/oidc/authorize*', route => route.fulfill({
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
            await dialog.getByText('Sign in with Rauthy').click();
        } else {
            await expect(signIn).toHaveAccessibleName('Sign in with Rauthy');
            await signIn.click();
        }
        expect((await callback).postDataJSON()).toEqual({ code: 'abc', state: 'flow' });
        await expect(page).toHaveURL('/auth/oidc/callback');
        const skip = page.getByRole('button', { name: 'Skip' });
        await expect(skip.or(page.locator('.callback-success')).first()).toBeVisible();
        if (await skip.isVisible()) await skip.click();
        await expect(page).toHaveURL('/');
        await expect(page.locator('.user-button')).toHaveAccessibleName('Rauthy user');
    });
}
