<template>
  <section
    class="sidebar-section"
    data-testid="elevation-section"
  >
    <div class="section-header">
      <h3 class="section-title">
        Elevation profile
      </h3>
    </div>
    <div
      v-if="elevationLoading"
      class="elevation-status"
    >
      Loading profile...
    </div>
    <ErrorNotice
      v-else-if="elevationError"
      class="elevation-status error"
    >
      {{ elevationError }}
    </ErrorNotice>
    <ElevationChart
      v-else
      :elevation-data="elevationProfile"
      :elevation-stats="elevationStats"
      :total-distance="totalDistanceKm"
      :coordinate-data="coordinateData"
      chart-mode="elevation"
      @chart-point-hover="$emit('chart-point-hover', $event)"
      @chart-point-leave="$emit('chart-point-leave', $event)"
      @chart-point-click="$emit('chart-point-click', $event)"
    />
  </section>
</template>

<script setup>
import ErrorNotice from "../ErrorNotice.vue";
import ElevationChart from "../ElevationChart.vue";

defineProps({
  elevationProfile: { type: Array, default: () => [] },
  elevationStats: { type: Object, default: () => ({}) },
  totalDistanceKm: { type: Number, default: 0 },
  coordinateData: { type: Array, default: () => [] },
  elevationLoading: { type: Boolean, default: false },
  elevationError: { type: String, default: null },
});

defineEmits(["chart-point-hover", "chart-point-leave", "chart-point-click"]);
</script>

<style scoped>
.sidebar-section {
  padding: 12px;
  border-block-end: 1px solid oklch(95.5% 0 none);
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-ink);
  margin: 0 0 8px;
}

.elevation-status {
  font-size: 12px;
  color: var(--color-muted);
  padding: 6px 0;
}


</style>
