// @ts-nocheck - Test mocks don't need full type fidelity
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, provide, shallowRef, nextTick } from 'vue';

// Mock the leaflet.markercluster plugin (not available in jsdom).
const mockGroup = { addLayer: vi.fn(), clearLayers: vi.fn(), addLayers: vi.fn() };
vi.mock('leaflet.markercluster', () => ({
  MarkerClusterGroup: vi.fn(function (this: unknown) {
    return mockGroup;
  }),
}));
vi.mock('leaflet', () => {
  const L = {
    markerClusterGroup: vi.fn(() => mockGroup),
    marker: vi.fn(() => ({ addTo: vi.fn(), remove: vi.fn() })),
    divIcon: vi.fn(() => ({})),
    icon: vi.fn(() => ({})),
    point: vi.fn((x, y) => ({ x, y })),
    latLngBounds: vi.fn(() => ({})),
  };
  return { default: L };
});

import PoiClusterGroup from '../PoiClusterGroup.vue';

// Provide the resolved L.Map under the 'leafletMap' key (a shallowRef wrapping
// the real map, not the Vue Leaflet wrapper). The component should NOT fall
// back to setInterval polling when the map is present.
function mountWithMap(mapInstance) {
  const Parent = defineComponent({
    setup() {
      const map = shallowRef(mapInstance);
      provide('leafletMap', map);
      return () => h(PoiClusterGroup, { pois: [] });
    },
  });
  return mount(Parent);
}

describe('PoiClusterGroup inject race (stage 0.5b)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('does not call setInterval when a real map is provided', () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const fakeMap = {
      on: vi.fn(), off: vi.fn(), addLayer: vi.fn(), removeLayer: vi.fn(),
      clearLayers: vi.fn(), getCenter: vi.fn(() => ({ lat: 0, lng: 0 })),
      getZoom: vi.fn(() => 10), eachLayer: vi.fn(),
    };
    mountWithMap(fakeMap);
    // With a real map provided, the polling fallback must not fire.
    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(setTimeoutSpy).not.toHaveBeenCalled();
  });
  it('initializes when the provided map ref becomes ready after mount', async () => {
    const map = shallowRef(null);
    const fakeMap = { getZoom: () => 10, addLayer: vi.fn(), removeLayer: vi.fn() };
    const wrapper = mount(PoiClusterGroup, { props: { pois: [] }, global: { provide: { leafletMap: map } } });
    map.value = fakeMap;
    await nextTick();
    expect(fakeMap.addLayer).toHaveBeenCalledWith(mockGroup);
    wrapper.unmount();
    expect(fakeMap.removeLayer).toHaveBeenCalledWith(mockGroup);
  });

  it('moves the POI group to a replacement map and removes it from its owner', async () => {
    const first = { getZoom: () => 10, addLayer: vi.fn(), removeLayer: vi.fn() };
    const second = { getZoom: () => 10, addLayer: vi.fn(), removeLayer: vi.fn() };
    const map = shallowRef(first);
    const wrapper = mount(PoiClusterGroup, { props: { pois: [] }, global: { provide: { leafletMap: map } } });
    expect(first.addLayer).toHaveBeenCalledWith(mockGroup);
    map.value = second;
    await nextTick();
    expect(first.removeLayer).toHaveBeenCalledWith(mockGroup);
    expect(second.addLayer).toHaveBeenCalledWith(mockGroup);
    wrapper.unmount();
    expect(second.removeLayer).toHaveBeenCalledWith(mockGroup);
  });

});
