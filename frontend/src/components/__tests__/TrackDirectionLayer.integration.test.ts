import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { shallowRef } from 'vue';
// The CommonJS plugin and the component must share the same native Leaflet instance.
vi.mock('leaflet', async () => {
    const { createRequire } = await import('node:module');
    return { default: createRequire(import.meta.url)('leaflet') };
});
vi.unmock('leaflet-polylinedecorator');
import L from 'leaflet';
import TrackDirectionLayer from '../TrackDirectionLayer.vue';

let wrapper: VueWrapper | null = null;
const maps: L.Map[] = [];
afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    maps.forEach(map => { const container = map.getContainer(); map.remove(); container.remove(); });
    maps.length = 0;
});
function createMap() {
    const container = document.createElement('div');
    Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
    document.body.append(container);
    const map = L.map(container).setView([50, 30], 14);
    maps.push(map);
    return map;
}
function arrows(map: L.Map) {
    const result: L.Polyline[] = [];
    map.eachLayer(layer => {
        if (layer instanceof L.Polyline && layer.options.className === 'track-direction-arrow') result.push(layer);
    });
    return result;
}

describe('track directions with native Leaflet and its decorator plugin', () => {
    it('renders only arrow paths and removes them on map replacement, zoom hiding and unmount', async () => {
        const svg = L.Browser.svg;
        Object.defineProperty(L.Browser, 'svg', { value: true, configurable: true });
        try {
            const map = shallowRef(createMap());
            wrapper = mount(TrackDirectionLayer, { props: { latlngs: [[50, 30], [50.01, 30.01]], zoom: 14 }, global: { provide: { leafletMap: map } } });
            await flushPromises();
            await vi.waitUntil(() => arrows(map.value).length > 0);
            expect(arrows(map.value).length).toBeGreaterThan(0);
            let pathCount = 0;
            map.value.eachLayer(layer => { if (layer instanceof L.Polyline) pathCount++; });
            expect(pathCount).toBe(arrows(map.value).length);
            const original = map.value;
            map.value = createMap();
            await flushPromises();
            expect(arrows(original)).toHaveLength(0);
            await vi.waitUntil(() => arrows(map.value).length > 0);
            expect(arrows(map.value).length).toBeGreaterThan(0);
            await wrapper.setProps({ zoom: 10 });
            await flushPromises();
            expect(arrows(map.value)).toHaveLength(0);
            await wrapper.setProps({ zoom: 14 });
            await flushPromises();
            await vi.waitUntil(() => arrows(map.value).length > 0);
            expect(arrows(map.value).length).toBeGreaterThan(0);
            wrapper.unmount();
            wrapper = null;
            expect(arrows(map.value)).toHaveLength(0);
        } finally {
            Object.defineProperty(L.Browser, 'svg', { value: svg, configurable: true });
        }
    });
});
