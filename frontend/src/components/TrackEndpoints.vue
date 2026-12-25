<template>
  <div style="display: contents;">
    <!-- Combined Start/Finish marker for loop tracks -->
    <LMarker
      v-if="isLoop"
      :options="{ alt: 'Route start and finish', title: 'Route start and finish' }"
      :lat-lng="(startPosition as unknown) as L.LatLngExpression"
      @click="handleLoopClick"
      @touchstart.stop
      @touchmove.stop
    >
      <LIcon
        :icon-url="loopIconUrl"
        :icon-size="(iconSize as unknown) as [number, number]"
        :icon-anchor="(iconAnchor as unknown) as [number, number]"
        :class-name="'endpoint-marker endpoint-marker--loop'"
      />
      <LTooltip>
        <div class="track-marker-tooltip">
          <div class="track-marker-tooltip__title">
            Start / Finish
          </div>
          <div
            v-if="startTime"
            class="track-marker-tooltip__subtitle"
          >
            {{ formatTime(startTime) }}
          </div>
        </div>
      </LTooltip>
    </LMarker>
  
    <!-- Start marker (non-loop) -->
    <LMarker
      v-if="!isLoop"
      :lat-lng="(startPosition as unknown) as L.LatLngExpression"
      :options="{ alt: 'Route start', title: 'Route start' }"
      @click="handleStartClick"
      @touchstart.stop
      @touchmove.stop
    >
      <LIcon
        :icon-url="startIconUrl"
        :icon-size="(iconSize as unknown) as [number, number]"
        :icon-anchor="(iconAnchor as unknown) as [number, number]"
        :class-name="'endpoint-marker endpoint-marker--start'"
      />
      <LTooltip>
        <div class="track-marker-tooltip">
          <div class="track-marker-tooltip__title">
            Start
          </div>
          <div
            v-if="startTime"
            class="track-marker-tooltip__subtitle"
          >
            {{ formatTime(startTime) }}
          </div>
        </div>
      </LTooltip>
    </LMarker>
  
    <!-- Finish marker (non-loop) -->
    <LMarker
      v-if="!isLoop"
      :lat-lng="(endPosition as unknown) as L.LatLngExpression"
      :options="{ alt: 'Route finish', title: 'Route finish' }"
      @click="handleFinishClick"
      @touchstart.stop
      @touchmove.stop
    >
      <LIcon
        :icon-url="finishIconUrl"
        :icon-size="(iconSize as unknown) as [number, number]"
        :icon-anchor="(iconAnchor as unknown) as [number, number]"
        :class-name="'endpoint-marker endpoint-marker--finish'"
      />
      <LTooltip>
        <div class="track-marker-tooltip">
          <div class="track-marker-tooltip__title">
            Finish
          </div>
          <div
            v-if="endTime"
            class="track-marker-tooltip__subtitle"
          >
            {{ formatTime(endTime) }}
          </div>
        </div>
      </LTooltip>
    </LMarker>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { formatDateTime } from '../utils/format';
import { LMarker, LIcon, LTooltip } from '@vue-leaflet/vue-leaflet';
import type { LatLngTuple } from '@/types';

interface Props {
  startPosition: LatLngTuple;
  endPosition: LatLngTuple;
  isLoop?: boolean;
  startTime?: string | null;
  endTime?: string | null;
}

const props = withDefaults(defineProps<Props>(), {
  isLoop: false,
  startTime: null,
  endTime: null
});

const emit = defineEmits<{
  'marker-click': [payload: { type: string; position: LatLngTuple }];
}>();

// Responsive icon size
const isMobile = computed(() => window.innerWidth <= 640);
const iconSize = computed(() => isMobile.value ? [28, 28] : [32, 32]);
const iconAnchor = computed(() => {
  const size = isMobile.value ? 14 : 16;
  return [size, size];
});

// SVG icons as data URLs - minimalist design
const startIconUrl = computed(() => {
  // Green circle with a play triangle
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">
    <circle cx="16" cy="16" r="13" fill="#10B981" stroke="#fff" stroke-width="2"/>
    <polygon points="13,10 13,22 23,16" fill="#fff"/>
  </svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
});

const finishIconUrl = computed(() => {
  // Red circle with a stop square
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">
    <circle cx="16" cy="16" r="13" fill="#EF4444" stroke="#fff" stroke-width="2"/>
    <rect x="10" y="10" width="12" height="12" rx="2" fill="#fff"/>
  </svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
});

const loopIconUrl = computed(() => {
  // Teal circle with loop symbol (circular arrow)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">
    <circle cx="16" cy="16" r="13" fill="#14B8A6" stroke="#fff" stroke-width="2"/>
    <path d="M16 8 A8 8 0 1 1 8 16" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round"/>
    <polygon points="16,6 19,10 13,10" fill="#fff"/>
  </svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
});

// Format time for tooltip
// uses shared format function - the prop already shows ISO strings or Date objects
function formatTime(isoString: string | undefined): string {
  if (!isoString) return '';
  return formatDateTime(isoString);
}

// Event handlers
function handleStartClick() {
  emit('marker-click', {
    type: 'start',
    position: props.startPosition
  });
}

function handleFinishClick() {
  emit('marker-click', {
    type: 'finish',
    position: props.endPosition
  });
}

function handleLoopClick() {
  emit('marker-click', {
    type: 'loop',
    position: props.startPosition
  });
}
</script>

<style scoped>
/* Import shared styles */
@import '../styles/track-overlays.css';
</style>
