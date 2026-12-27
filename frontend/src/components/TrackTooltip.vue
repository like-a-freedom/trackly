<template>
  <div
    v-if="visible && data"
    class="custom-tooltip ui-surface ui-reveal"
    :style="{
      insetInlineStart: x + 'px',
      insetBlockStart: y + 'px',
      position: 'fixed',
      zIndex: 2000,
      translate: `${horizontalOffset} min(0px, calc(100dvh - ${y + 8}px - 100%))`,
    }"
  >
    <div class="upload-form">
      <div
        v-if="data.name"
        class="upload-label name"
      >
        {{ data.name }}
      </div>
      <div
        v-if="data.description"
        class="upload-label description"
      >
        {{ data.description }}
      </div>
      <div
        v-if="data.length_km != null"
        class="upload-label"
      >
        Distance: {{ data.length_km.toFixed(2) }} km
      </div>
      <div
        v-if="data.recorded_at"
        class="upload-label meta"
      >
        Recorded: {{ formatDateTime(data.recorded_at) }}
      </div>
      <div
        v-if="data.created_at"
        class="upload-label meta"
      >
        Added: {{ formatDateTime(data.created_at) }}
      </div>
      <div
        v-if="data.updated_at"
        class="upload-label meta"
      >
        Updated: {{ formatDateTime(data.updated_at) }}
      </div>
      <div v-if="data.elevation_gain != null">
        <div class="upload-label">
          Elevation gain: {{ Math.round(data.elevation_gain) }} m
        </div>
        <div
          v-if="data.elevation_dataset"
          class="upload-label"
        >
          Data source: {{ formatDataset(data.elevation_dataset) }}
        </div>
      </div>
      <div
        v-if="data.categories && data.categories.length"
        class="upload-label categories-section"
      >
        Categories:
        <span class="category-tags">
          <span
            v-for="cat in data.categories"
            :key="cat"
            class="category-tag track-tag"
          >{{ trackCategoryLabel(cat) }}</span>
        </span>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, toRefs } from 'vue';
import { formatDateTime } from '../utils/format';
import { trackCategoryLabel } from '../domain/trackCategories';

interface TrackData {
  name?: string;
  description?: string;
  length_km?: number;
  recorded_at?: string;
  created_at?: string;
  updated_at?: string;
  elevation_gain?: number;
  elevation_dataset?: string;
  categories?: string[];
}

interface Props {
  visible: boolean;
  x: number;
  y: number;
  data: TrackData | null;
}

const props = defineProps<Props>();
const { visible, x, y, data } = toRefs(props);
const horizontalOffset = computed(() => {
  if (window.innerWidth < 800) return `min(18px, calc(100dvw - ${x.value + 8}px - 100%))`;
  return x.value > window.innerWidth / 2 ? 'calc(-100% - 18px)' : '18px';
});

// Format dataset name for display
function formatDataset(dataset: string | undefined): string {
  if (!dataset) return 'Unknown';

  // Handle common dataset names
  const datasetNames: Record<string, string> = {
    'original_gpx': 'Original GPX',
    'original': 'Original',
    'aster30m': 'ASTER 30m',
    'srtm30m': 'SRTM 30m',
    'srtm90m': 'SRTM 90m',
    'mapzen': 'Mapzen',
    'eudem25m': 'EU-DEM 25m',
    'ned10m': 'NED 10m',
    'open-elevation': 'Open-Elevation'
  };

  return datasetNames[dataset] || dataset.charAt(0).toUpperCase() + dataset.slice(1);
}
</script>
<style scoped>
.custom-tooltip {
  pointer-events: none;
  padding: 12px 16px;
  font: 400 var(--text-sm)/var(--leading-snug) system-ui, sans-serif;
  width: max-content;
  max-width: min(500px, calc(100dvw - 16px));
  max-height: min(440px, calc(100dvh - 16px));
  white-space: normal;
  box-sizing: border-box;
  overflow: hidden;
}
.upload-form { background: none; box-shadow: none; border-radius: 0; padding: 0; gap: 0; height: auto; }

/* Metric rows: distance, elevation, dates. Distances and elevations are
   read against each other, so they get tabular figures — proportional
   digits make two values of equal length look different widths. */
.upload-label {
  font-size: var(--text-xs);
  margin-block-end: 4px;
  line-height: var(--leading-snug);
  padding: 0 1px;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.upload-label:last-child { margin-block-end: 0; }
.upload-label.name, .upload-label.description {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
@media (min-width: 800px) {
  .custom-tooltip { max-width: min(410px, calc(50dvw - 26px)); }
}
.upload-label.name {
  font-weight: var(--weight-bold);
  font-size: var(--text-md);
  line-height: var(--leading-tight);
  text-wrap: balance;
  margin-block-start: 4px;
  margin-block-end: 4px;
  font-variant-numeric: normal;
}
.upload-label.description {
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  color: var(--color-ink);
  margin-block-end: 10px;
  text-wrap: pretty;
}
.upload-label.meta {
  font-size: var(--text-xs);
  color: var(--color-muted);
  margin-block-end: 4px;
}
.upload-label.categories-section {
  margin-block-end: 4px;
  margin-block-start: 8px;
}
.upload-label.share-section {
  margin-block-start: 8px;
  margin-block-end: 4px;
}
.category-tags {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-inline-start: 4px;
  vertical-align: middle;
}
@media (max-width: 600px) {
  .custom-tooltip {
    padding: 8px 12px;
  }
}
</style>
