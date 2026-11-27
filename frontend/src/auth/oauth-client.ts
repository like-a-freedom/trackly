import { parseJwt } from './pkce';
import type { OAuthCallbackResult, User } from '@/types';

const API_BASE = '';

/**
 * Start OAuth2 login flow with Google.
 * Stores the server-generated state and redirects; PKCE remains in an HttpOnly cookie.
 *
 * @param opts - Options object with optional onStateSet callback
 */
export async function startLogin({ onStateSet }: { onStateSet?: (state: string) => void } = {}): Promise<void> {
    const response = await fetch(`${API_BASE}/api/auth/google/login`, {credentials:'include'});
    if (!response.ok) throw new Error('Failed to get OAuth configuration');
    const flow: {authorization_url:string;state:string} = await response.json();
    sessionStorage.setItem('oauth_state',flow.state);
    onStateSet?.(flow.state);
    window.location.href=flow.authorization_url;
}

/**
 * Handle OAuth callback - exchange code for tokens.
 *
 * @param code - Authorization code from OAuth callback
 * @param state - State parameter for CSRF verification
 * @returns Object with accessToken, expiresAt, and user
 */
export async function handleCallback(code: string, state: string): Promise<OAuthCallbackResult> {
    const savedState = sessionStorage.getItem('oauth_state');
    if (state !== savedState) {
        throw new Error('Invalid OAuth state - possible CSRF attack');
    }

    const response = await fetch(`${API_BASE}/api/auth/google/callback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
            code,
            state
        })
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || 'Failed to exchange authorization code');
    }

    const data: { access_token: string; user?: User } = await response.json();

    // Clean up sessionStorage
    sessionStorage.removeItem('oauth_state');
    sessionStorage.removeItem('pkce_code_verifier');

    const payload = parseJwt(data.access_token);

    return {
        accessToken: data.access_token,
        expiresAt: payload?.exp ? Number(payload.exp) * 1000 : null,
        user: data.user || null
    };
}

/**
 * Clear OAuth state from sessionStorage.
 */
export function clearOAuthState(): void {
    sessionStorage.removeItem('oauth_state');
    sessionStorage.removeItem('pkce_code_verifier');
    sessionStorage.removeItem('pending_migration_session_id');
}
