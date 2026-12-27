import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import TrackSearch from '../TrackSearch.vue';
import { useSearchStore } from '../../stores/search';
vi.mock('../../http-instance', () => ({ http: vi.fn() }));
import { http } from '../../http-instance';

const mockHttp = vi.mocked(http);
const mounted: VueWrapper[] = [];
afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    vi.useRealTimers();
    vi.resetAllMocks();
});
function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
        resolve = done;
    });
    return { resolve, promise };
}
function dialog(initialQuery = '', visible = false) {
    const pinia = createPinia();
    const store = useSearchStore(pinia);
    if (initialQuery) store.saveSearchState(initialQuery, []);
    const wrapper = mount(TrackSearch, { props: { isVisible: visible }, global: { plugins: [pinia] } });
    mounted.push(wrapper);
    return { wrapper, store };
}
const oldTrack = { id: 'old', name: 'Old route' };
const newTrack = { id: 'new', name: 'New route' };
const response = (tracks: (typeof oldTrack)[]) => new Response(JSON.stringify(tracks));

describe('search during navigation and rapid keyboard input', () => {
    it('restores a saved query when the dialog is mounted already open', async () => {
        mockHttp.mockResolvedValueOnce(response([newTrack]));
        const { wrapper } = dialog('forest', true);
        await flushPromises();
        expect(mockHttp).toHaveBeenCalledWith('/api/tracks/search?query=forest', expect.any(Object));
        expect(wrapper.get('[role="option"]').text()).toContain('New route');
    });

    it('does not select a hidden previous result while a reopened search is pending', async () => {
        mockHttp.mockResolvedValueOnce(response([oldTrack]));
        const { wrapper } = dialog('forest');
        await wrapper.setProps({ isVisible: true });
        await flushPromises();
        await wrapper.setProps({ isVisible: false });
        const pending = deferred<Response>();
        mockHttp.mockReturnValueOnce(pending.promise);
        await wrapper.setProps({ isVisible: true });
        await flushPromises();
        await wrapper.get('input').trigger('keydown.down');
        await wrapper.get('input').trigger('keydown.enter');
        expect(wrapper.emitted('track-selected')).toBeUndefined();
        expect(mockHttp).toHaveBeenCalledTimes(2);
        pending.resolve(response([newTrack]));
        await flushPromises();
        await wrapper.get('input').trigger('keydown.enter');
        expect(wrapper.emitted('track-selected')).toEqual([[newTrack]]);
    });

    it('invalidates results when the shared query changes and Enter searches the new query', async () => {
        vi.useFakeTimers();
        mockHttp.mockResolvedValueOnce(response([oldTrack]));
        const { wrapper, store } = dialog('forest');
        await wrapper.setProps({ isVisible: true });
        await flushPromises();
        mockHttp.mockResolvedValueOnce(response([newTrack]));
        store.searchQuery = 'river';
        await wrapper.get('input').trigger('keydown.enter');
        await flushPromises();
        expect(wrapper.emitted('track-selected')).toBeUndefined();
        expect(mockHttp).toHaveBeenLastCalledWith('/api/tracks/search?query=river', expect.any(Object));
        expect(wrapper.get('[role="option"]').text()).toContain('New route');
    });

    it('cancels the request as soon as Cancel is clicked and cannot save its late response', async () => {
        const pending = deferred<Response>();
        mockHttp.mockReturnValueOnce(pending.promise);
        const { wrapper, store } = dialog('forest');
        await wrapper.setProps({ isVisible: true });
        await flushPromises();
        const signal = mockHttp.mock.calls[0]![1]!.signal;
        await wrapper.get('button[aria-keyshortcuts="Escape"]').trigger('click');
        expect(signal?.aborted).toBe(true);
        pending.resolve(response([oldTrack]));
        await flushPromises();
        expect(store.searchResults).toEqual([]);
        expect(wrapper.emitted('close')).toHaveLength(1);
    });
});
