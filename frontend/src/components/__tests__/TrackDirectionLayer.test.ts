import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { shallowRef } from 'vue';
import type { Map } from 'leaflet';

let wrappers: VueWrapper[] = [];
let resolvePlugin: () => void;
let pluginReady: Promise<void>;
const decorator = vi.fn();
const polyline = vi.fn();
const layers: Array<{ addTo: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn>; removeFrom: ReturnType<typeof vi.fn> }> = [];
const points: [number, number][] = [[50, 30], [51, 31]];

beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.useFakeTimers();
    layers.length = 0;
    pluginReady = new Promise(resolve => { resolvePlugin = resolve; });
    decorator.mockImplementation(() => {
        const layer = { addTo: vi.fn().mockReturnThis(), remove: vi.fn(), removeFrom: vi.fn() };
        layers.push(layer);
        return layer;
    });
    vi.doMock('leaflet', () => ({ default: { polylineDecorator: decorator, polyline, Symbol: { arrowHead: vi.fn() } } }));
    vi.doMock('leaflet-polylinedecorator', async () => { await pluginReady; return {}; });
});
afterEach(() => {
    wrappers.forEach(wrapper => wrapper.unmount());
    wrappers = [];
    resolvePlugin();
    vi.useRealTimers();
});
type InjectedMap = Map | { leafletObject: Map };
const legacyMap = () => shallowRef<InjectedMap | null>({ leafletObject: { getZoom: vi.fn() } as unknown as Map });
async function createLayer(map = shallowRef<InjectedMap | null>({ getZoom: vi.fn() } as unknown as Map)) {
    const { default: Component } = await import('../TrackDirectionLayer.vue');
    const wrapper = mount(Component, { props: { latlngs: points, zoom: 14 }, global: { provide: { leafletMap: map } } });
    wrappers.push(wrapper);
    await vi.advanceTimersByTimeAsync(100);
    await flushPromises();
    return { wrapper, map };
}

describe('track direction layer lifecycle', () => {
    it('decorates coordinates on the injected native map without creating a duplicate polyline', async () => {
        const { map } = await createLayer();
        resolvePlugin();
        await flushPromises();
        expect(decorator).toHaveBeenCalledWith(points, expect.any(Object));
        expect(layers[0]?.addTo).toHaveBeenCalledWith(map.value);
        expect(polyline).not.toHaveBeenCalled();
    });

    it('waits reactively for delayed map readiness', async () => {
        const { map } = await createLayer(shallowRef<Map | null>(null));
        resolvePlugin();
        await flushPromises();
        expect(decorator).not.toHaveBeenCalled();
        map.value = { getZoom: vi.fn() } as unknown as Map;
        await flushPromises();
        expect(layers[0]?.addTo).toHaveBeenCalledWith(map.value);
    });

    it('discards pending imports when the component unmounts', async () => {
        const { wrapper } = await createLayer(legacyMap());
        wrapper.unmount();
        resolvePlugin();
        await flushPromises();
        expect(decorator).not.toHaveBeenCalled();
    });

    it('only adds the latest geometry after overlapping asynchronous updates', async () => {
        const { wrapper } = await createLayer(legacyMap());
        const latest: [number, number][] = [[52, 32], [53, 33]];
        await wrapper.setProps({ latlngs: latest });
        resolvePlugin();
        await flushPromises();
        expect(decorator).toHaveBeenCalledTimes(1);
        expect(decorator).toHaveBeenCalledWith(latest, expect.any(Object));
    });

    it('removes the old decorator from its owning map when the map changes or disappears', async () => {
        const { map } = await createLayer();
        resolvePlugin();
        await flushPromises();
        const originalMap = map.value;
        map.value = { getZoom: vi.fn() } as unknown as Map;
        await flushPromises();
        expect(layers[0]?.removeFrom).toHaveBeenCalledWith(originalMap);
        expect(layers[1]?.addTo).toHaveBeenCalledWith(map.value);
        const secondMap = map.value;
        map.value = null;
        await flushPromises();
        expect(layers[1]?.removeFrom).toHaveBeenCalledWith(secondMap);
    });

    it('does not add arrows after zoom hides them while an import is pending', async () => {
        const { wrapper } = await createLayer(legacyMap());
        await wrapper.setProps({ zoom: 10 });
        resolvePlugin();
        await flushPromises();
        expect(decorator).not.toHaveBeenCalled();
    });
});
