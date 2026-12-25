import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import TrackDistanceMarkers from '../TrackDistanceMarkers.vue';

vi.mock('@vue-leaflet/vue-leaflet', () => ({
    LMarker: { name: 'LMarker', props: ['options'], template: '<div><slot /></div>' },
    LIcon: { template: '<span />' },
}));

describe('TrackDistanceMarkers accessibility', () => {
    it('keeps every decorative dot and label out of keyboard navigation', () => {
        const wrapper = mount(TrackDistanceMarkers, {
            props: {
                latlngs: [
                    [56, 37],
                    [56, 37.1],
                ],
                trackId: 'decorative',
                zoom: 14,
                trackLengthKm: 6,
            },
        });
        const markers = wrapper.findAllComponents({ name: 'LMarker' });
        expect(markers.length).toBeGreaterThan(0);
        for (const marker of markers) {
            expect(marker.props('options')).toMatchObject({ keyboard: false, alt: '' });
        }
    });
});
