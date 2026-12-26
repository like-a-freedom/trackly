import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { h, KeepAlive, nextTick, reactive, ref } from 'vue';
import { events } from '../../events';
import TrackView from '../TrackView.vue';

const state = vi.hoisted(() => ({
    route: null as unknown as { params: { id?: string }; query: object; viewer?: string },
    fetch: vi.fn(),
    cancelDetail: vi.fn(),
    clearPois: vi.fn(),
    fetchPois: vi.fn(),
}));
vi.mock('vue-router', () => ({ useRoute: () => state.route, useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../../composables/useTracks', () => ({
    useTracks: () => ({
        currentViewerIdentity: () => state.route.viewer,
        fetchTrackDetail: state.fetch,
        cancelTrackDetail: state.cancelDetail,
    }),
}));
vi.mock('../../composables/usePois', () => ({
    usePois: () => ({ pois: { value: [] }, clearPois: state.clearPois, fetchTrackPois: state.fetchPois }),
}));
vi.mock('../../composables/useTrackViewE2E', () => ({
    useTrackViewE2E: () => ({ initE2E: vi.fn(), cleanup: vi.fn() }),
}));
vi.mock('../../stores/search.js', () => ({ useSearchStore: () => ({ hasSearchState: false }) }));
vi.mock('../../stores/toast.js', () => ({ useToastStore: () => ({ showToast: vi.fn() }) }));

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<T>((a, b) => {
        resolve = a;
        reject = b;
    });
    return { promise, resolve, reject };
}
function detail(id: string, name = id) {
    return {
        id,
        name,
        is_owner: true,
        length_km: 1,
        geom_geojson: {
            type: 'LineString',
            coordinates: [
                [30, 60],
                [31, 61],
            ],
        },
    };
}
let wrapper: VueWrapper;
async function advance() {
    await nextTick();
    await vi.advanceTimersByTimeAsync(350);
    await flushPromises();
}
async function navigate(id: string) {
    state.route.params.id = id;
    await advance();
}
function create(props = {}) {
    wrapper = mount(TrackView, {
        props,
        global: {
            stubs: {
                TrackMap: true,
                TrackDetailPanel: true,
                Toast: true,
                TrackEndpoints: true,
                TrackDirectionLayer: true,
                TrackDistanceMarkers: true,
                PoiClusterGroup: true,
                LPolyline: true,
                LCircleMarker: true,
                LTooltip: true,
            },
        },
    });
    return wrapper;
}
beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    state.fetch.mockReset();
    state.route = reactive({ params: { id: 'A' }, query: {} });
    state.fetchPois.mockResolvedValue([]);
});
afterEach(() => {
    wrapper?.unmount();
    vi.clearAllTimers();
    vi.useRealTimers();
});

describe('track detail navigation requests', () => {
    it('immediately clears the old viewer’s track while rechecking access', async () => {
        const response = deferred<null>();
        state.fetch.mockResolvedValueOnce(detail('A', 'Private route')).mockReturnValueOnce(response.promise);
        create();
        await advance();
        expect(wrapper.getComponent({ name: 'TrackDetailPanel' }).props('track').name).toBe('Private route');
        state.route.viewer = 'guest';
        await advance();
        expect(wrapper.findComponent({ name: 'TrackDetailPanel' }).exists()).toBe(false);
        expect(state.fetch).toHaveBeenCalledTimes(2);
        response.resolve(null);
        await flushPromises();
        expect(wrapper.text()).toContain('Track not found');
    });

    it('keeps the most recent A after A → B → A even when the first A resolves last', async () => {
        const first = deferred<ReturnType<typeof detail>>(),
            second = deferred<ReturnType<typeof detail>>(),
            latest = deferred<ReturnType<typeof detail>>();
        state.fetch
            .mockReturnValueOnce(first.promise)
            .mockReturnValueOnce(second.promise)
            .mockReturnValueOnce(latest.promise);
        create();
        await advance();
        await navigate('B');
        await navigate('A');
        latest.resolve(detail('A', 'latest A'));
        await flushPromises();
        first.resolve(detail('A', 'old A'));
        second.resolve(detail('B'));
        await flushPromises();
        expect(wrapper.findComponent({ name: 'TrackDetailPanel' }).props('track').name).toBe('latest A');
    });
    it('does not replace a newly loaded track with an older failed request for the same id', async () => {
        const first = deferred<ReturnType<typeof detail>>(),
            second = deferred<ReturnType<typeof detail>>(),
            latest = deferred<ReturnType<typeof detail>>();
        state.fetch
            .mockReturnValueOnce(first.promise)
            .mockReturnValueOnce(second.promise)
            .mockReturnValueOnce(latest.promise);
        create();
        await advance();
        await navigate('B');
        await navigate('A');
        latest.resolve(detail('A', 'latest A'));
        await flushPromises();
        first.reject(new Error('old network failure'));
        await flushPromises();
        expect(wrapper.findComponent({ name: 'TrackDetailPanel' }).props('track').name).toBe('latest A');
        second.resolve(detail('B'));
        await flushPromises();
    });
    it('loads a different track after the initial track has been displayed', async () => {
        state.fetch.mockImplementation(async (id: string) => detail(id));
        create();
        await advance();
        await vi.advanceTimersByTimeAsync(3100);
        await navigate('B');
        expect(state.fetch.mock.calls.map((args) => args[0])).toEqual(['A', 'B']);
        expect(state.cancelDetail).toHaveBeenCalledTimes(1);
        expect(wrapper.findComponent({ name: 'TrackDetailPanel' }).props('track').id).toBe('B');
    });
    it('loads the router prop and reacts when it changes', async () => {
        state.route.params.id = undefined;
        state.fetch.mockImplementation(async (id: string) => detail(id));
        create({ id: 'A' });
        await advance();
        expect(wrapper.findComponent({ name: 'TrackDetailPanel' }).props('track').id).toBe('A');
        await wrapper.setProps({ id: 'B' });
        await advance();
        expect(wrapper.findComponent({ name: 'TrackDetailPanel' }).props('track').id).toBe('B');
    });
    it('keeps the full profile and locally saved metadata when the map zoom changes', async () => {
        state.fetch.mockImplementation(async (id: string) => detail(id));
        create();
        await advance();
        await vi.advanceTimersByTimeAsync(3100);
        wrapper.findComponent({ name: 'TrackDetailPanel' }).vm.$emit('name-updated', 'Saved A');
        await nextTick();
        wrapper.findComponent({ name: 'TrackMap' }).vm.$emit('update:zoom', 4);
        await advance();
        wrapper.findComponent({ name: 'TrackMap' }).vm.$emit('update:zoom', 20);
        await vi.advanceTimersByTimeAsync(2000);
        await flushPromises();
        expect(state.fetch).toHaveBeenCalledTimes(1);
        expect(state.fetch).toHaveBeenCalledWith('A', null, 'profile');
        expect(wrapper.findComponent({ name: 'TrackDetailPanel' }).props('track').name).toBe('Saved A');
    });
    it.each(['track-deleted', 'track-geometry-updated'])('invalidates a cached detail on %s', async (event) => {
        const deleted = event === 'track-deleted';
        state.fetch
            .mockResolvedValueOnce(detail('A', 'Original'))
            .mockResolvedValueOnce(deleted ? null : detail('A', 'New'));
        const shown = ref(true);
        wrapper = mount(
            {
                setup: () => () =>
                    h(KeepAlive, null, {
                        default: () => (shown.value ? h(TrackView, { id: 'A' }) : h('div', 'Other screen')),
                    }),
            },
            { global: { stubs: { TrackMap: true, TrackDetailPanel: true, Toast: true } } },
        );
        await advance();
        if (deleted) events.emit(event, { id: 'A' });
        shown.value = false;
        await advance();
        if (!deleted) events.emit(event, { id: 'A' });
        expect(state.fetch).toHaveBeenCalledTimes(1);
        shown.value = true;
        await advance();
        expect(state.fetch).toHaveBeenCalledTimes(2);
        if (deleted) expect(wrapper.text()).toContain('Track not found');
        else expect(wrapper.getComponent({ name: 'TrackDetailPanel' }).props('track').name).toBe('New');
    });

    it('restores track places when returning to the same cached track', async () => {
        state.fetch.mockImplementation(async (id: string) => detail(id));
        const shown = ref(true);
        wrapper = mount(
            {
                setup: () => () =>
                    h(KeepAlive, null, {
                        default: () => (shown.value ? h(TrackView, { id: 'A' }) : h('div', 'Other screen')),
                    }),
            },
            { global: { stubs: { TrackMap: true, TrackDetailPanel: true, Toast: true } } },
        );
        await advance();
        expect(state.fetchPois).toHaveBeenCalledTimes(1);
        shown.value = false;
        await advance();
        shown.value = true;
        await advance();
        expect(state.fetchPois).toHaveBeenCalledTimes(2);
        expect(state.fetch).toHaveBeenCalledTimes(1);
    });
    it('does not publish late data or start POI requests after unmount', async () => {
        const response = deferred<ReturnType<typeof detail>>();
        state.fetch.mockReturnValue(response.promise);
        create();
        await advance();
        const component = wrapper.vm as unknown as { track: unknown };
        wrapper.unmount();
        response.resolve(detail('A'));
        await flushPromises();
        expect(state.cancelDetail).toHaveBeenCalled();
        expect(component.track).toBeNull();
        expect(state.fetchPois).not.toHaveBeenCalled();
    });
});
