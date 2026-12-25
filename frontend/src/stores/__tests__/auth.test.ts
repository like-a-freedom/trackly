import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';

vi.mock('../../auth/refresh.js', () => ({
    logout: vi.fn().mockResolvedValue(undefined),
    refreshToken: vi.fn()
}));

vi.mock('../../auth/oauth-client.js', () => ({
    startLogin: vi.fn(),
    handleCallback: vi.fn(),
    clearOAuthState: vi.fn()
}));

vi.mock('../../auth/profile.js', () => ({
    fetchProfile: vi.fn(),
    updateProfile: vi.fn(),
    deleteAccount: vi.fn()
}));

vi.mock('../../auth/migration.js', () => ({
    migrateSessionTracks: vi.fn()
}));

import { useAuthStore } from '../auth';

describe('useAuthStore', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
        sessionStorage.clear();
    });

    it('rechecks the clock for each protected operation', async () => {
        const { refreshToken } = await import('../../auth/refresh');
        const store = useAuthStore();
        store.setE2EAuthenticated();
        const now = Date.now();
        const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
        try {
            vi.mocked(refreshToken).mockResolvedValueOnce({ accessToken: 'new', expiresAt: now + 7200000 });
            await store.ensureValidToken();
            clock.mockReturnValue(now + 3500000);
            await store.ensureValidToken();
            expect(store.accessToken).toBe('new');
        } finally { clock.mockRestore(); }
    });

    it('does not reattach the previous user if a new login cannot load a profile', async () => {
        const { handleCallback } = await import('../../auth/oauth-client');
        const { fetchProfile } = await import('../../auth/profile');
        const store = useAuthStore();
        store.setE2EAuthenticated();
        vi.mocked(handleCallback).mockResolvedValueOnce({ accessToken: 'other', expiresAt: null, user: null });
        vi.mocked(fetchProfile).mockRejectedValueOnce(new Error('offline'));
        expect(await store.handleCallback('code','state')).toBe(false);
        expect(store.isAuthenticated).toBe(false);
    });

    it('has correct initial state', () => {
        const store = useAuthStore();
        expect(store.accessToken).toBeNull();
        expect(store.user).toBeNull();
        expect(store.isInitialized).toBe(false);
        expect(store.isLoading).toBe(false);
    });

    it('isAuthenticated is false when no user', () => {
        const store = useAuthStore();
        expect(store.isAuthenticated).toBe(false);
    });

    it('isAuthenticated is true when user and token present', () => {
        const store = useAuthStore();
        store.accessToken = 'test-token';
        store.user = { id: 'u1', name: 'Test', email: 'test@example.com' };
        expect(store.isAuthenticated).toBe(true);
    });

    it('logout clears state', async () => {
        const store = useAuthStore();
        store.accessToken = 'test-token';
        store.user = { id: 'u1', name: 'Test', email: 'test@example.com' };
        store.tokenExpiresAt = Date.now() + 60000;

        await store.logout();
        expect(store.accessToken).toBeNull();
        expect(store.user).toBeNull();
        expect(store.tokenExpiresAt).toBeNull();
    });

    it('isTokenExpiringSoon is true when no expiry', () => {
        const store = useAuthStore();
        store.tokenExpiresAt = null;
        expect(store.isTokenExpiringSoon).toBe(true);
    });

    it('isTokenExpiringSoon is true when expiring soon', () => {
        const store = useAuthStore();
        store.tokenExpiresAt = Date.now() + 1000; // 1 second from now
        expect(store.isTokenExpiringSoon).toBe(true);
    });

    it('isTokenExpiringSoon is false when not expiring soon', () => {
        const store = useAuthStore();
        store.tokenExpiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes from now
        expect(store.isTokenExpiringSoon).toBe(false);
    });

    it('setE2EAuthenticated sets state', () => {
        const store = useAuthStore();
        store.setE2EAuthenticated();
        expect(store.accessToken).toBe('e2e-access-token');
        expect(store.isAuthenticated).toBe(true);
    });

    it('setE2EAuthenticated with custom user', () => {
        const store = useAuthStore();
        const customUser = { id: 'custom', name: 'Custom', email: 'custom@test.com' };
        store.setE2EAuthenticated(customUser);
        expect(store.user).toEqual(customUser);
    });

    it('updateProfile updates user', async () => {
        const store = useAuthStore();
        store.accessToken = 'test-token';
        store.tokenExpiresAt = Date.now() + 10 * 60 * 1000;
        const updatedUser = { id: 'u1', name: 'Updated', email: 'updated@test.com' };

        const { updateProfile } = await import('../../auth/profile.js');
        vi.mocked(updateProfile).mockResolvedValue(updatedUser);

        const result = await store.updateProfile({ name: 'Updated' });
        expect(result).toEqual(updatedUser);
        expect(store.user).toEqual(updatedUser);
    });

    it('deleteAccount clears state', async () => {
        const store = useAuthStore();
        store.accessToken = 'test-token';
        store.user = { id: 'u1', name: 'Test', email: 'test@example.com' };
        store.tokenExpiresAt = Date.now() + 10 * 60 * 1000;

        await store.deleteAccount();
        expect(store.accessToken).toBeNull();
        expect(store.user).toBeNull();
    });

    it('migrateSessionTracks calls migration', async () => {
        const store = useAuthStore();
        store.accessToken = 'test-token';

        const { migrateSessionTracks } = await import('../../auth/migration.js');
        vi.mocked(migrateSessionTracks).mockResolvedValue({ tracks_migrated: 5, pois_migrated: 3 });

        const result = await store.migrateSessionTracks('session-123');
        expect(result).toEqual({ tracks_migrated: 5, pois_migrated: 3 });
    });

    it('initialize sets initialized state', async () => {
        const store = useAuthStore();
        await store.initialize();
        expect(store.isInitialized).toBe(true);
    });

    it('reset clears all state', () => {
        const store = useAuthStore();
        store.accessToken = 'test-token';
        store.user = { id: 'u1', name: 'Test', email: 'test@example.com' };
        store.tokenExpiresAt = Date.now() + 60000;
        store.isInitialized = true;
        store.isLoading = true;
        store.error = 'Some error';

        store.$reset();

        expect(store.accessToken).toBeNull();
        expect(store.user).toBeNull();
        expect(store.tokenExpiresAt).toBeNull();
        expect(store.isInitialized).toBe(false);
        expect(store.isLoading).toBe(false);
        expect(store.error).toBeNull();
    });
});

it('shares concurrent initialization without replaying a refresh cookie',async()=>{
 setActivePinia(createPinia());
 const {refreshToken}=await import('../../auth/refresh.js');
 const {fetchProfile}=await import('../../auth/profile.js');
 let resolveRefresh!: (value: {accessToken:string;expiresAt:number})=>void;
 vi.mocked(refreshToken).mockClear();
 vi.mocked(refreshToken).mockImplementation(()=>new Promise(resolve=>{resolveRefresh=resolve;}));
 vi.mocked(fetchProfile).mockResolvedValue({id:'user',name:'Test',email:'test@example.invalid'});
 const store=useAuthStore();
 const first=store.initialize(); const second=store.initialize();
 expect(refreshToken).toHaveBeenCalledTimes(1);
 resolveRefresh({accessToken:'token',expiresAt:Date.now()+60000});
 await Promise.all([first,second]);
 expect(store.isAuthenticated).toBe(true);
});

 it('shares concurrent token renewal for authenticated requests', async () => {
 setActivePinia(createPinia());
 const { refreshToken } = await import('../../auth/refresh.js');
 let resolveRefresh!: (value: { accessToken: string; expiresAt: number }) => void;
 vi.mocked(refreshToken).mockClear();
 vi.mocked(refreshToken).mockImplementation(() => new Promise(resolve => { resolveRefresh = resolve; }));
 const store = useAuthStore();
 store.accessToken = 'expiring-token';
 store.tokenExpiresAt = Date.now();
 const first = store.ensureValidToken();
 const second = store.ensureValidToken();
 expect(refreshToken).toHaveBeenCalledTimes(1);
 resolveRefresh({ accessToken: 'renewed-token', expiresAt: Date.now() + 3600000 });
 await Promise.all([first, second]);
 expect(store.accessToken).toBe('renewed-token');
 });

it('does not restore a session when refresh finishes after logout', async () => {
 setActivePinia(createPinia());
 const { refreshToken } = await import('../../auth/refresh.js');
 let resolveRefresh!: (value: { accessToken: string; expiresAt: number }) => void;
 vi.mocked(refreshToken).mockImplementation(() => new Promise(resolve => { resolveRefresh = resolve; }));
 const store = useAuthStore();
 store.accessToken = 'expiring-token';
 store.user = { id: 'user', name: 'Test', email: 'test@example.invalid' };
 const renewal = store.refresh();
 await store.logout();
 resolveRefresh({ accessToken: 'late-token', expiresAt: Date.now() + 3600000 });
 expect(await renewal).toBe(false);
 expect(store.accessToken).toBeNull();
 expect(store.user).toBeNull();
});
