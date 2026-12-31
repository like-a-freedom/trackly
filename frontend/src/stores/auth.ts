import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import {
    startLogin as oauthStartLogin,
    handleCallback as oauthHandleCallback,
    clearOAuthState
} from '../auth/oauth-client';
import { refreshToken, logout as authLogout } from '../auth/refresh';
import {
    fetchProfile,
    updateProfile as authUpdateProfile,
    deleteAccount as authDeleteAccount
} from '../auth/profile';
import { migrateSessionTracks as authMigrateSessionTracks } from '../auth/migration';
import { getSessionId } from '../utils/session';
import type { User } from '@/types';

const REFRESH_THRESHOLD_MS = 5 * 60 * 1000;

export const useAuthStore = defineStore('auth', () => {
    const accessToken = ref<string | null>(null);
    const tokenExpiresAt = ref<number | null>(null);
    const user = ref<User | null>(null);
    const isInitialized = ref<boolean>(false);
    const isLoading = ref<boolean>(false);
    const error = ref<string | null>(null);

    const isAuthenticated = computed(() => !!accessToken.value && !!user.value);
    const needsRefresh = () => !tokenExpiresAt.value || Date.now() >= tokenExpiresAt.value - REFRESH_THRESHOLD_MS;
    const isTokenExpiringSoon = computed(needsRefresh);

    let authGeneration = 0;
    let initialization: Promise<void> | null = null;
    async function initialize(): Promise<void> {
        if (isInitialized.value) return;
        if (initialization) return initialization;
        initialization = (async () => {
            isLoading.value = true;
            error.value = null;
            try {
                if (await _doRefresh()) await _doFetchProfile();
            } catch {
                /* no session */
            } finally {
                isLoading.value = false;
                isInitialized.value = true;
            }
        })();
        try { await initialization; } finally { initialization = null; }
    }

    async function login(issuer?: string, signal?: AbortSignal): Promise<void> {
        isLoading.value = true;
        error.value = null;
        try {
            await oauthStartLogin({
                issuer, signal,
                onStateSet: () => {
                    const sessionId = getSessionId();
                    if (sessionId) {
                        sessionStorage.setItem('pending_migration_session_id', sessionId);
                    }
                }
            });
        } catch (e: unknown) {
            if (!signal?.aborted) error.value = e instanceof Error ? e.message : 'Failed to start login';
            isLoading.value = false;
            throw e;
        }
    }

    async function handleCallback(code: string, state: string): Promise<boolean> {
        const generation = ++authGeneration;
        isLoading.value = true;
        error.value = null;
        try {
            const result = await oauthHandleCallback(code, state);
            if (generation !== authGeneration) return false;
            accessToken.value = result.accessToken;
            tokenExpiresAt.value = result.expiresAt;
            user.value = result.user ?? null;
            if (!user.value) await _doFetchProfile();
            if (generation !== authGeneration) return false;
            if (!user.value) {
                accessToken.value = null;
                tokenExpiresAt.value = null;
                return false;
            }
            isInitialized.value = true;
            return true;
        } catch (e: unknown) {
            if (generation !== authGeneration) return false;
            error.value = 'Sign in failed';
            throw e;
        } finally {
            if (generation === authGeneration) isLoading.value = false;
        }
    }

    async function logout(): Promise<void> {
        authGeneration += 1;
        refreshInFlight = null;
        isLoading.value = true;
        error.value = null;
        try {
            await authLogout(accessToken.value);
        } finally {
            accessToken.value = null;
            tokenExpiresAt.value = null;
            user.value = null;
            isLoading.value = false;
            clearOAuthState();
        }
    }

    async function refresh(): Promise<boolean> {
        return _doRefresh();
    }

    async function fetchUserProfile(): Promise<User | null> {
        return _doFetchProfile();
    }

    async function updateProfile(updates: Partial<User>): Promise<User> {
        await ensureValidToken();
        const generation = authGeneration;
        const result = await authUpdateProfile(accessToken.value!, updates);
        if (generation !== authGeneration) throw new Error('Session changed');
        user.value = result;
        return result;
    }

    async function migrateSessionTracks(sessionId: string): Promise<{ tracks_migrated: number; pois_migrated: number }> {
        if (!accessToken.value) throw new Error('Not authenticated');
        return authMigrateSessionTracks(accessToken.value, sessionId);
    }

    async function deleteAccount(): Promise<void> {
        await ensureValidToken();
        await authDeleteAccount(accessToken.value!);
        authGeneration += 1;
        accessToken.value = null;
        tokenExpiresAt.value = null;
        user.value = null;
    }

    async function ensureValidToken(): Promise<void> {
        if (!accessToken.value) throw new Error('Not authenticated');
        if (needsRefresh()) {
            if (!(await _doRefresh())) throw new Error('Session expired');
        }
    }

    // Dev-only E2E hook
    function setE2EAuthenticated(testUser?: User): void {
        accessToken.value = 'e2e-access-token';
        tokenExpiresAt.value = Date.now() + 60 * 60 * 1000;
        user.value = testUser || {
            id: 'e2e-user-id',
            name: 'E2E User',
            email: 'e2e@example.com'
        };
        isInitialized.value = true;
    }

    let refreshInFlight: Promise<boolean> | null = null;
    async function _doRefresh(): Promise<boolean> {
        if (refreshInFlight) return refreshInFlight;
        const generation = authGeneration;
        const renewal = (async () => {
            const result = await refreshToken();
            if (generation !== authGeneration) return false;
            if (!result) {
                accessToken.value = null;
                tokenExpiresAt.value = null;
                user.value = null;
                return false;
            }
            accessToken.value = result.accessToken;
            tokenExpiresAt.value = result.expiresAt;
            return true;
        })();
        refreshInFlight = renewal;
        try { return await renewal; } finally {
            if (refreshInFlight === renewal) refreshInFlight = null;
        }
    }

    async function _doFetchProfile(): Promise<User | null> {
        if (!accessToken.value) return null;
        const generation = authGeneration;
        try {
            const profile = await fetchProfile(accessToken.value);
            if (generation !== authGeneration) return null;
            user.value = profile;
            return user.value;
        } catch (e) {
            console.error('Failed to fetch user profile:', e);
            return null;
        }
    }

    // Custom $reset for setup store (required for testing)
    function $reset(): void {
        authGeneration += 1;
        refreshInFlight = null;
        accessToken.value = null;
        tokenExpiresAt.value = null;
        user.value = null;
        isInitialized.value = false;
        isLoading.value = false;
        error.value = null;
    }

    return {
        // State
        accessToken,
        tokenExpiresAt,
        user,
        isInitialized,
        isLoading,
        error,

        // Getters
        isAuthenticated,
        isTokenExpiringSoon,

        // Actions
        initialize,
        login,
        handleCallback,
        logout,
        refresh,
        fetchUserProfile,
        updateProfile,
        migrateSessionTracks,
        deleteAccount,
        ensureValidToken,
        setE2EAuthenticated,

        // Testing utility
        $reset
    };
});
