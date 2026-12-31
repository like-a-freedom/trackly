import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startLogin, handleCallback, clearOAuthState } from '../oauth-client';

// Mock pkce module
vi.mock('../pkce', () => ({
    parseJwt: vi.fn().mockReturnValue({ exp: '1234567890' }),
}));

describe('oauth-client', () => {
    beforeEach(() => {
        sessionStorage.clear();

        // Mock fetch
        global.fetch = vi.fn();

        // Mock window.location
        vi.stubGlobal('location', { href: '' });
    });

    afterEach(() => {
        sessionStorage.clear();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    describe('startLogin', () => {
        it('stores the server state while keeping the verifier in the server cookie', async () => {
            (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve({
                    authorization_url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=test-client-id&state=server-state',
                    state:'server-state',
                }),
            });

            await startLogin();

            expect(sessionStorage.getItem('pkce_code_verifier')).toBeNull();
            expect(sessionStorage.getItem('oauth_state')).toBe('server-state');
        });

        it('should call onStateSet callback', async () => {
            (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve({
                    authorization_url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=test-client-id&state=server-state',
                    state:'server-state',
                }),
            });

            const onStateSet = vi.fn();
            await startLogin({ onStateSet });

            expect(onStateSet).toHaveBeenCalledWith('server-state');
        });

        it('should redirect to Google OAuth', async () => {
            (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve({
                    authorization_url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=test-client-id&state=server-state',
                    state:'server-state',
                }),
            });

            await startLogin();

            expect(window.location.href).toContain('https://accounts.google.com/o/oauth2/v2/auth');
            expect(window.location.href).toContain('client_id=test-client-id');
            expect(global.fetch).toHaveBeenCalledWith('/api/auth/google/login',{credentials:'include'});
        });

        it.each([
            'https://accounts.google.com.example.invalid/o/oauth2/v2/auth?state=s',
            'https://accounts.google.com/o/oauth2/v2/auth?state=other',
            'https://accounts.google.com/o/oauth2/v2/auth?state=s&state=other',
        ])('rejects an invalid login target %s', async (authorization_url) => {
            vi.mocked(fetch).mockResolvedValueOnce(Response.json({ authorization_url, state: 's' }));
            await expect(startLogin()).rejects.toThrow();
            expect(sessionStorage.getItem('oauth_state')).toBeNull();
            expect(window.location.href).toBe('');
        });

        it('should throw error when OAuth config fetch fails', async () => {
            (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
                ok: false,
            });

            await expect(startLogin()).rejects.toThrow('Failed to get OAuth configuration');
        });
    });

    describe('handleCallback', () => {
        beforeEach(() => {
            // Set up sessionStorage with valid state
            sessionStorage.setItem('oauth_state', 'test-state');
            sessionStorage.setItem('pkce_code_verifier', 'test-verifier');
        });

        it('should exchange code for tokens', async () => {
            (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve({
                    access_token: 'test-token',
                    user: { id: '1', email: 'test@example.com' },
                }),
            });

            const result = await handleCallback('test-code', 'test-state');

            expect(global.fetch).toHaveBeenCalledWith('/api/auth/google/callback', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ code: 'test-code', state: 'test-state' }),
            });
            expect(result.expiresAt).toBe(1234567890000);
            expect(result.accessToken).toBe('test-token');
            expect(result.user).toEqual({ id: '1', email: 'test@example.com' });
            expect(sessionStorage.getItem('oauth_state')).toBeNull();
            expect(sessionStorage.getItem('pkce_code_verifier')).toBeNull();
        });

        it('should throw error for invalid state', async () => {
            await expect(handleCallback('test-code', 'wrong-state'))
                .rejects.toThrow('Invalid OAuth state');
        });

        it('exchanges code using the server cookie without a browser-held verifier', async () => {
            sessionStorage.removeItem('pkce_code_verifier');
            vi.mocked(fetch).mockResolvedValueOnce({ok:true,json:async()=>({access_token:'test-token'})} as Response);
            expect((await handleCallback('test-code','test-state')).accessToken).toBe('test-token');
        });

        it('should throw error when callback fails', async () => {
            (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
                ok: false,
                json: () => Promise.resolve({ message: 'Invalid code' }),
            });

            await expect(handleCallback('test-code', 'test-state'))
                .rejects.toThrow('Failed to exchange authorization code');
            expect(sessionStorage.getItem('oauth_state')).toBeNull();
            expect(sessionStorage.getItem('pkce_code_verifier')).toBeNull();
            await expect(handleCallback('test-code', 'test-state')).rejects.toThrow('Invalid OAuth state');
            expect(fetch).toHaveBeenCalledTimes(1);
        });

        it('should handle missing user in response', async () => {
            (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve({
                    access_token: 'test-token',
                }),
            });

            const result = await handleCallback('test-code', 'test-state');

            expect(result.user).toBeNull();
        });
    });

    describe('clearOAuthState', () => {
        it('should clear all OAuth state from sessionStorage', () => {
            sessionStorage.setItem('oauth_state', 'test');
            sessionStorage.setItem('pkce_code_verifier', 'test');
            sessionStorage.setItem('pending_migration_session_id', 'test');

            clearOAuthState();

            expect(sessionStorage.getItem('oauth_state')).toBeNull();
            expect(sessionStorage.getItem('pkce_code_verifier')).toBeNull();
            expect(sessionStorage.getItem('pending_migration_session_id')).toBeNull();
        });
    });

    it('does not redirect when a cancelled login returns valid metadata late', async () => {
        const controller = new AbortController();
        vi.mocked(fetch).mockResolvedValueOnce(Response.json({
            authorization_url: 'https://id.example.org/authorize?state=late', state: 'late',
        }));
        const login = startLogin({ issuer: 'https://id.example.org', signal: controller.signal });
        controller.abort();
        await expect(login).rejects.toMatchObject({ name: 'AbortError' });
        expect(sessionStorage.getItem('oauth_state')).toBeNull();
        expect(window.location.href).toBe('');
    });

    it('pins custom OIDC to the issuer origin and rejects callbacks on the Google path', async () => {
        const issuer = 'https://id.example.org/auth/v1';
        const mock = vi.mocked(fetch);
        for (const host of ['https://id.example.org.evil.invalid', 'http://id.example.org']) {
            mock.mockResolvedValueOnce(Response.json({ authorization_url: host + '/authorize?state=s', state: 's' }));
            await expect(startLogin({ issuer })).rejects.toThrow();
        }
        mock.mockResolvedValueOnce(Response.json({ authorization_url: issuer + '/oidc/authorize?state=s', state: 's' }));
        await startLogin({ issuer });
        expect(mock).toHaveBeenLastCalledWith('/api/auth/oidc/login', { credentials: 'include' });
        mock.mockClear();
        vi.stubGlobal('location', { pathname: '/auth/google/callback' });
        await expect(handleCallback('abc', 's')).rejects.toThrow('Unexpected sign-in provider');
        expect(mock).not.toHaveBeenCalled();
        vi.stubGlobal('location', { pathname: '/auth/oidc/callback' });
        mock.mockResolvedValueOnce(Response.json({ access_token: 'jwt' }));
        await handleCallback('abc', 's');
        expect(mock).toHaveBeenLastCalledWith('/api/auth/oidc/callback', expect.anything());
        expect(sessionStorage.getItem('oauth_provider')).toBeNull();
    });
});
