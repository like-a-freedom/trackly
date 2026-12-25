<template>
  <div
    class="zoom-control pointer-events-none flex flex-col gap-2"
    role="group"
    aria-label="Map zoom"
  >
    <button
      class="zoom-btn map-tool pointer-events-auto"
      type="button"
      v-tooltip="'Zoom in'"
      aria-label="Zoom in"
      @click="zoomBy(1)"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <line x1="12" y1="5" x2="12" y2="19" />
        <line x1="5" y1="12" x2="19" y2="12" />
      </svg>
    </button>
    <button
      class="zoom-btn map-tool pointer-events-auto"
      type="button"
      v-tooltip="'Zoom out'"
      aria-label="Zoom out"
      @click="zoomBy(-1)"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <line x1="5" y1="12" x2="19" y2="12" />
      </svg>
    </button>
  </div>
</template>

<script setup lang="ts">
import type { Map } from "leaflet";

// The map arrives as a prop rather than an injection: this control sits in
// HomeView's overlay layer, outside TrackMap, so TrackMap's provide() would
// never reach it. HomeView already holds the instance from onMapReady.
const props = defineProps<{ map?: Map | null }>();

const MAX_ZOOM = 19;

function zoomBy(delta: number): void {
  const map = props.map;
  if (!map || typeof map.getZoom !== "function") return;
  const next = Math.min(MAX_ZOOM, map.getZoom() + delta);
  map.setZoom(next);
}

defineExpose({ zoomBy });
</script>
