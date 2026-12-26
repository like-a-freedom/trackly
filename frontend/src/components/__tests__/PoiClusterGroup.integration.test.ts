import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { isProxy, nextTick, shallowRef } from 'vue';
vi.unmock('leaflet');
vi.unmock('leaflet.markercluster');
import L from 'leaflet';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import PoiClusterGroup from '../PoiClusterGroup.vue';

const maps: L.Map[] = [];
afterEach(() => {
    maps.forEach(map => { const container = map.getContainer(); map.remove(); container.remove(); });
    maps.length = 0;
});
function createMap() {
    const container = document.createElement('div');
    document.body.append(container);
    const map = L.map(container, { maxZoom: 20 }).setView([50, 30], 10);
    maps.push(map);
    return map;
}
function groups(map: L.Map): MarkerClusterGroup[] {
    const result: MarkerClusterGroup[] = [];
    map.eachLayer(layer => { if (layer instanceof MarkerClusterGroup) result.push(layer); });
    return result;
}

describe('POI layer lifecycle with native Leaflet', () => {
    it('adds selectable POIs after delayed map readiness and removes its native group on unmount', async () => {
        const map = shallowRef<L.Map | null>(null);
        const poi = { name: 'Spring', geom: { type: 'Point', coordinates: [30, 50] } };
        const wrapper = mount(PoiClusterGroup, { props: { pois: [poi] }, global: { provide: { leafletMap: map } } });
        map.value = createMap();
        await nextTick();
        const group = groups(map.value)[0]!;
        expect(group).toBeDefined();
        expect(isProxy(group)).toBe(false);
        const marker = group.getLayers()[0] as L.Marker;
        expect(marker.getLatLng()).toEqual(L.latLng(50, 30));
        marker.fire('click');
        expect(wrapper.emitted('poi-click')).toEqual([[poi]]);
        wrapper.unmount();
        expect(groups(map.value)).toHaveLength(0);
    });
});
