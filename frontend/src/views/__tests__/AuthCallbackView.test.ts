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

    it.each(['code', 'state'] as const)('rejects repeated %s query parameters before token exchange', async (parameter) => {
        mocks.query = { code: 'code', state: 'state', [parameter]: ['first', 'second'] };
        const wrapper = mount(AuthCallbackView);
        await flushPromises();
        expect(mocks.handleCallback).not.toHaveBeenCalled();
        expect(wrapper.text()).toContain('Invalid callback - missing required parameters');
    });

    it('renders a safe fallback for a non-Error rejection', async () => {
        mocks.query = { code: 'code', state: 'state' };
        mocks.handleCallback.mockRejectedValue(null);
        const wrapper = mount(AuthCallbackView);
        await flushPromises();
        expect(wrapper.text()).toContain('Failed to complete sign in');
    });
});
