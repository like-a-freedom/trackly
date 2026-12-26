vi.unmock('vue-router');
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia } from 'pinia';
import { flushPromises, mount, enableAutoUnmount } from '@vue/test-utils';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import { http } from '../../http-instance';
import { resetTracksCaches } from '../../composables/useTracks';
import { useTracksStore } from '../../stores/tracks';
import { useAuthStore } from '../../stores/auth';
import { events } from '../../events';
import HomeView from '../HomeView.vue';

vi.mock('../../http-instance', () => ({ http: vi.fn() }));
const request = vi.mocked(http);
const data = (id: string) => ({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: { id }, geometry: { type: 'LineString', coordinates: [[37, 55], [38, 56]] } }],
});
const area = (lng: number) => ({
    getSouthWest: () => ({ lat: 55, lng }),
    getNorthEast: () => ({ lat: 56, lng: lng + 1 }),
});
async function openHome() {
    const router = createRouter({ history: createMemoryHistory(), routes: [
        { path: '/', name: 'Home', component: HomeView },
        { path: '/track/:id', component: { template: '<main>Track</main>' } },
    ] });
    await router.push('/?lat=55&lng=37&zoom=13');
    const app = mount({
        components: { RouterView },
        template: '<RouterView v-slot="{Component}"><KeepAlive><component :is="Component" /></KeepAlive></RouterView>',
    }, { global: { plugins: [createPinia(), router], stubs: {
        'router-view': false, KeepAlive: false, TrackSearch: true, MapZoomControl: true, GeolocationButton: true,
    } } });
    const map = app.getComponent({ name: 'TrackMap' });
    const instance = {
        getBounds: () => area(37), invalidateSize: vi.fn(),
        getCenter: () => ({ lat: 55, lng: 37 }), getZoom: () => 13,
    };
    map.vm.$emit('mapReady', instance);
    await flushPromises();
    return { app, router, map, store: useTracksStore(), instance };
}

enableAutoUnmount(afterEach);
describe('home map lifecycle', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        resetTracksCaches();
        request.mockReset().mockImplementation(async () => Response.json(data('a')));
    });
    afterEach(() => { vi.useRealTimers(); });

    it('clears private layers when the cached home view is evicted', async () => {
        const { app, store } = await openHome();
        expect(store.polylines).toHaveLength(1);
        store.heatmapPoints = [{ lat: 55, lon: 37, weight: 5 }];
        app.unmount();
        expect(store.polylines).toHaveLength(0);
        expect(store.heatmapPoints).toHaveLength(0);
    });

    it.each(['before', 'during'])('does not let a move %s slow navigation cancel it', async when => {
        const { map, router } = await openHome();
        let finish!: () => void;
        const loading = new Promise<void>(resolve => { finish = resolve; });
        router.addRoute({ path: '/slow', component: async () => {
            await loading;
            return { template: '<main>Editor</main>' };
        } });
        if (when === 'before') map.vm.$emit('update:center', [56, 38]);
        const navigation = router.push('/slow');
        await flushPromises();
        if (when === 'during') map.vm.$emit('update:center', [56, 38]);
        await vi.advanceTimersByTimeAsync(500);
        finish();
        await navigation;
        expect(router.currentRoute.value.path).toBe('/slow');
    });

    it('resumes at the actual camera when a flight finished while hidden', async () => {
        const { map, router, instance } = await openHome();
        await router.push('/track/a');
        Object.assign(instance, {
            getZoom: () => 14,
            getCenter: () => ({ lat: 55, lng: 45 }),
            getBounds: () => area(45),
        });
        router.back();
        await flushPromises();
        await vi.advanceTimersByTimeAsync(500);
        expect(map.props('center')).toEqual([55, 45]);
        expect(map.props('zoom')).toBe(14);
        expect(router.currentRoute.value.query.lng).toBe('45.000000');
        const url = new URL(String(request.mock.calls.at(-1)?.[0]), 'https://example.invalid');
        expect(url.searchParams.get('zoom')).toBe('14');
    });

    it('never restores pre-filter options from a pending pan', async () => {
        const { map } = await openHome();
        map.vm.$emit('update:bounds', area(39));
        map.vm.$emit('filter-changed', { myTracks: true });
        await vi.advanceTimersByTimeAsync(1200);
        const urls = request.mock.calls.map(([url]) => new URL(String(url), 'https://example.invalid'));
        expect(urls.slice(1).map(url => [url.searchParams.get('bbox'), url.searchParams.get('mine')]))
            .toEqual([['39,55,40,56', 'true']]);
    });

    it('invalidates an old request immediately while the new viewport is debouncing', async () => {
        const { map, store } = await openHome();
        let finish!: (response: Response) => void;
        request.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
        map.vm.$emit('update:bounds', area(41));
        await vi.advanceTimersByTimeAsync(501);
        map.vm.$emit('update:bounds', area(42));
        finish(Response.json(data('old')));
        await flushPromises();
        expect(store.polylines[0]?.properties.id).toBe('a');
    });

    it('keeps URL and work on the home route and restores the last gesture on return', async () => {
        const { map, router, instance } = await openHome();
        map.vm.$emit('update:center', [55, 39]);
        map.vm.$emit('update:zoom', 15);
        map.vm.$emit('update:bounds', area(39));
        await router.push('/track/a');
        await vi.advanceTimersByTimeAsync(1200);
        await flushPromises();
        expect(router.currentRoute.value.fullPath).toBe('/track/a');
        expect(request).toHaveBeenCalledTimes(1);
        instance.getBounds = () => area(39);
        instance.getCenter = () => ({ lat: 55, lng: 39 });
        instance.getZoom = () => 15;
        router.back();
        await flushPromises();
        await vi.advanceTimersByTimeAsync(1200);
        await flushPromises();
        expect(map.props('center')).toEqual([55, 39]);
        expect(map.props('zoom')).toBe(15);
        expect(router.currentRoute.value.query.lng).toBe('39.000000');
        expect(request.mock.calls.at(-1)?.[0]).toContain('39%2C55%2C40%2C56');
    });

    it('fetches bounds emitted during a programmatic jump and ignores old pending URL writes', async () => {
        const { map, router } = await openHome();
        map.vm.$emit('update:center', [55, 43]);
        await router.replace('/?lat=56&lng=44&zoom=16');
        map.vm.$emit('update:bounds', area(44));
        await vi.advanceTimersByTimeAsync(1100);
        await flushPromises();
        expect(request.mock.calls.at(-1)?.[0]).toContain('44%2C55%2C45%2C56');
        expect(router.currentRoute.value.query.lng).toBe('44');
    });

    it('drops private lines immediately when the viewer changes', async () => {
        const { store } = await openHome();
        request.mockReturnValueOnce(new Promise(() => {}));
        useAuthStore().accessToken = 'another-login';
        await flushPromises();
        expect(store.polylines).toEqual([]);
        expect(request).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['track-name-updated', { trackId: 'a', newName: 'Saved' }],
        ['track-description-updated', { trackId: 'a', newDescription: 'Saved' }],
        ['track-categories-updated', { trackId: 'a' }],
    ] as const)('discards the previous viewport cache after a late %s', async (event, payload) => {
        const { map, store } = await openHome();
        const saved = data('a');
        Object.assign(saved.features[0]!.properties, { name: 'Saved' });
        request.mockImplementation(async () => Response.json(saved));
        events.emit(event, payload);
        await flushPromises();
        for (const lng of [42, 37]) {
            map.vm.$emit('update:bounds', area(lng));
            await vi.advanceTimersByTimeAsync(510);
        }
        expect(store.polylines[0]?.properties.name).toBe('Saved');
    });

    it('does not reintroduce deleted tracks from a cached area', async () => {
        const { map, store, router } = await openHome();
        map.vm.$emit('update:bounds', area(40));
        await vi.advanceTimersByTimeAsync(510);
        await router.push('/track/a');
        request.mockImplementation(async () => Response.json({ type: 'FeatureCollection', features: [] }));
        events.emit('track-deleted', { id: 'a' });
        expect(store.polylines).toEqual([]);
        expect(store.tracksCollection.features).toEqual([]);
        await router.push('/');
        await flushPromises();
        map.vm.$emit('update:bounds', area(37));
        await vi.advanceTimersByTimeAsync(550);
        expect(store.polylines).toEqual([]);
    });
});
