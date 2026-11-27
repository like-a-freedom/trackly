import { expect, it, vi } from 'vitest';
import { shallowMount } from '@vue/test-utils';
import L from 'leaflet';
import type { MapAdapter } from '../../map/MapAdapter';
import TrackMap from '../TrackMap.vue';

vi.unmock('leaflet');

it('fits tuple bounds from track views through the domain adapter boundary', () => {
    const container = document.createElement('div');
    document.body.append(container);
    const map = L.map(container).setView([50, 30], 5);
    const wrapper = shallowMount(TrackMap, { props: { polylines: [], center: [50, 30], zoom: 5 } });
    try {
        const vm = wrapper.vm as unknown as {
            leafletAdapter: MapAdapter;
            fitBoundsWithPadding(bounds: number[][], options: { animate: boolean; maxZoom: number }): void;
        };
        vm.leafletAdapter.setMap(map);
        vm.fitBoundsWithPadding([[10, 20], [12, 22]], { animate: false, maxZoom: 5 });
        expect(map.getCenter().lat).toBeCloseTo(11, 1);
        expect(map.getCenter().lng).toBeCloseTo(21, 8);
    } finally {
        wrapper.unmount();
        map.remove();
        container.remove();
    }
});
