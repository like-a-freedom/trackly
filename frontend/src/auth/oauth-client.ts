import { parseJwt } from './pkce';
import { sessionRequest } from './session-request';
import type { OAuthCallbackResult, User } from '@/types';

const API_BASE = '';

/**
 * Start OAuth2 login flow with the selected provider.
 * Stores the server-generated state and redirects; PKCE remains in an HttpOnly cookie.
 *
 * @param opts - Options object with optional onStateSet callback
 */
export async function startLogin({ issuer, signal, onStateSet }: {
    issuer?: string;
    signal?: AbortSignal;
    onStateSet?: (state: string) => void;
} = {}): Promise<void> {
    const provider = issuer ? 'oidc' : 'google';
    const response = await fetch(`${API_BASE}/api/auth/${provider}/login`, { credentials: 'include', signal });
    if (!response.ok) throw new Error('Failed to get OAuth configuration');
    const flow: { authorization_url: string; state: string } = await response.json();
    signal?.throwIfAborted();
    const target = new URL(flow.authorization_url);
    const trusted = issuer
        ? target.protocol === 'https:' && target.origin === new URL(issuer).origin
        : target.origin === 'https://accounts.google.com' && target.pathname === '/o/oauth2/v2/auth';
    if (!trusted || target.hash ||
        target.username || target.password || !flow.state || target.searchParams.getAll('state').length !== 1 ||
        target.searchParams.get('state') !== flow.state) {
        throw new Error('Invalid OAuth authorization response');
    }
    sessionStorage.setItem('oauth_provider', provider);
    sessionStorage.setItem('oauth_state', flow.state);
    onStateSet?.(flow.state);
    window.location.href = target.href;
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
    if (!state || state !== savedState) {
        throw new Error('Invalid OAuth state - possible CSRF attack');
    }

    const provider = sessionStorage.getItem('oauth_provider') ?? 'google';
    if ((provider !== 'google' && provider !== 'oidc') ||
        (provider === 'oidc') !== (window.location.pathname === '/auth/oidc/callback')) {
        throw new Error('Unexpected sign-in provider');
    }
    // Consume this attempt before awaiting I/O. A late response must not erase a newer login.
    sessionStorage.removeItem('oauth_provider');
    sessionStorage.removeItem('oauth_state');
    sessionStorage.removeItem('pkce_code_verifier');
    const response = await sessionRequest(`${API_BASE}/api/auth/${provider}/callback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
            code,
            state
        })
    });

    if (!response.ok) {
        throw new Error('Failed to exchange authorization code');
    }
    const data: { access_token: string; user?: User } = await response.json();
    if (typeof data.access_token !== 'string' || !data.access_token.trim()) {
        throw new Error('Invalid login response');
    }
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
    sessionStorage.removeItem('oauth_provider');
    sessionStorage.removeItem('oauth_state');
    sessionStorage.removeItem('pkce_code_verifier');
    sessionStorage.removeItem('pending_migration_session_id');
    sessionStorage.removeItem('auth_return_to');
}
