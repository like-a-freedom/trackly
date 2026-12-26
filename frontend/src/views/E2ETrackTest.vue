// @ts-nocheck - Test mocks don't need full type fidelity
<template>
  <div class="h-dvh">
    <h2 class="sr-only">Track E2E Test Route</h2>
    <TrackMap
      url="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='256' height='256'/%3E"
      :selected-track-detail="track"
      :polylines="polylines"
      :bounds="trackBounds"
      :zoom="12"
      :center="center"
      :marker-lat-lng="markerLatLng"
      :auto-pan-on-chart-hover="true"
    />
  </div>
</template>

<!-- eslint-disable vue/block-lang -->
<script setup lang="ts">
// @ts-nocheck - Complex Vue component types
import { ref, computed } from 'vue';
import TrackMap from '../components/TrackMap.vue';
import type { LatLngTuple } from '@/types';

// Minimal fixture track with known latlngs
const track: {
  id: string;
  name: string;
  latlngs: LatLngTuple[];
} = {
  id: 'e2e-track-1',
  name: 'E2E Test Track',
  latlngs: [
    [37.7749, -122.4194], // San Francisco
    [37.7750, -122.4180],
    [37.7755, -122.4170]
  ]
};

const polylines = computed(() => [{ latlngs: track.latlngs, color: '#e74c3c', properties: { id: track.id } }]);
const markerLatLng = ref(null);
const center = ref(track.latlngs[0]);
const trackBounds = computed(() => [
  [Math.min(...track.latlngs.map(p => p[0])), Math.min(...track.latlngs.map(p => p[1]))],
  [Math.max(...track.latlngs.map(p => p[0])), Math.max(...track.latlngs.map(p => p[1]))]
]);

// Expose test hooks
if (import.meta.env.MODE !== 'production') {
  // Simulate chart hover by index
  window.__e2e = window.__e2e || {};
  window.__e2e.hoverAtIndex = (index) => {
    const latlng = track.latlngs[index];
    markerLatLng.value = { latlng, segmentIndex: 0, index };
  };
  window.__e2e.setMarker = (payload) => { markerLatLng.value = payload; };
  window.__e2e.clearMarker = () => { markerLatLng.value = null; };
}
</script>
