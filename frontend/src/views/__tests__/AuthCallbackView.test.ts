import { mount, flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocationQuery } from 'vue-router';
import AuthCallbackView from '../AuthCallbackView.vue';

const mocks = vi.hoisted(() => ({
    query: {} as LocationQuery,
    handleCallback: vi.fn(),
    replace: vi.fn(),
}));
vi.mock('vue-router', () => ({
    useRouter: () => ({ replace: mocks.replace }),
    useRoute: () => ({ query: mocks.query }),
}));
vi.mock('../../composables/useAuth', () => ({
    useAuth: () => ({ handleCallback: mocks.handleCallback, migrateSessionTracks: vi.fn() }),
}));
vi.mock('../../composables/useConfirm', () => ({
    useConfirm: () => ({ showConfirm: vi.fn() }),
}));

describe('AuthCallbackView', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.query = {};
        sessionStorage.clear();
    });

    it('announces token exchange progress without requiring a visual spinner', async () => {
        mocks.query = { code: 'code', state: 'state' };
        mocks.handleCallback.mockReturnValue(new Promise(() => {}));
        const wrapper = mount(AuthCallbackView);
        expect(wrapper.find('[role="status"]').text()).toContain('Completing sign in');
        wrapper.unmount();
    });

    it('announces a callback error and exposes recovery', async () => {
        const wrapper = mount(AuthCallbackView);
        await flushPromises();
        expect(wrapper.find('[role="alert"]').text()).toContain('Sign in failed');
        await wrapper.find('button').trigger('click');
        expect(mocks.replace).toHaveBeenCalledWith('/');
        wrapper.unmount();
    });

    it('keeps provider diagnostics out of the recovery message', async () => {
        mocks.query = { error: 'access_denied', error_description: 'Internal error AUTH42' };
        const wrapper = mount(AuthCallbackView);
        await flushPromises();
        expect(wrapper.text()).toContain('Sign in was cancelled');
        expect(wrapper.find('[role="status"]').text()).toContain('Sign-in cancelled');
        expect(wrapper.find('[role="alert"]').exists()).toBe(false);
        expect(wrapper.text()).not.toContain('AUTH42');
    });

    it.each(['code', 'state'] as const)('rejects repeated %s query parameters before token exchange', async (parameter) => {
        mocks.query = { code: 'code', state: 'state', [parameter]: ['first', 'second'] };
        const wrapper = mount(AuthCallbackView);
        await flushPromises();
        expect(mocks.handleCallback).not.toHaveBeenCalled();
        expect(wrapper.text()).toContain('Please return to the map and sign in again.');
    });

    it('consumes canceled login data but preserves a different pending flow', async () => {
        for (const state of ['earlier', 'current']) {
            mocks.query = { error: 'access_denied', state };
            sessionStorage.setItem('oauth_state', 'current');
            sessionStorage.setItem('auth_return_to', '/account');
            sessionStorage.setItem('pending_migration_session_id', 'guest');
            const wrapper = mount(AuthCallbackView);
            await flushPromises();
            expect(sessionStorage.length).toBe(state === 'current' ? 0 : 3);
            wrapper.unmount();
        }
    });

    it('never reports a superseded login as successful', async () => {
        mocks.query = { state: 's', code: 'c' };
        mocks.handleCallback.mockResolvedValue(false);
        const wrapper = mount(AuthCallbackView);
        await flushPromises();
        expect(wrapper.find('[role="alert"]').exists()).toBe(true);
        expect(wrapper.text()).not.toContain('Signed in successfully');
        wrapper.unmount();
    });

    it('cancels the redirect if the callback has unmounted', async () => {
        vi.useFakeTimers();
        try {
            mocks.query = { state: 's', code: 'c' };
            mocks.handleCallback.mockResolvedValue(true);
            const wrapper = mount(AuthCallbackView);
            await flushPromises();
            wrapper.unmount();
            await vi.advanceTimersByTimeAsync(1500);
            expect(mocks.replace).not.toHaveBeenCalled();
        } finally { vi.useRealTimers(); }
    });

    it('renders a safe fallback for a non-Error rejection', async () => {
        mocks.query = { code: 'code', state: 'state' };
        mocks.handleCallback.mockRejectedValue(null);
        const wrapper = mount(AuthCallbackView);
        await flushPromises();
        expect(wrapper.text()).toContain('Please return to the map and sign in again.');
    });
});
