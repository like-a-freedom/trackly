<template>
  <aside
    class="track-editor-left-panel flex h-full min-h-0 flex-col bg-surface"
    data-testid="track-editor-left-panel"
  >
    <!-- ─── Tabs ─── -->
    <nav class="panel-tabs" aria-label="Panel sections">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        class="panel-tab"
        :class="{ 'panel-tab--active': activeTab === tab.id }"
        :aria-pressed="activeTab === tab.id"
        :data-testid="`panel-tab-${tab.id}`"
        @click="$emit('changeTab', tab.id)"
      >
        {{ tab.label }}
      </button>
      <button class="editor-control" aria-label="Close panel" @click="$emit('close')"><X :size="18" /></button>
    </nav>

    <!-- ─── Tab content ─── -->
    <div class="panel-content">
      <!-- Segments tab -->
      <div v-show="activeTab === 'route'" class="panel-tab-body ui-reveal">
        <slot name="context" />
        <details
          class="border-t border-line"
          :open="segmentsExpanded"
          @toggle="segmentsExpanded = $event.target.open"
        >
          <summary class="box-border min-h-11 cursor-pointer py-3 text-sm font-semibold">Segments ({{ segmentStats.length }})</summary>
          <TrackEditorSegmentsCard
            :segment-stats="segmentStats"
            :active-segment-index="activeSegmentIndex"
            :highlighted-segment-index="highlightedSegmentIndex"
            @add-segment="$emit('addSegment')"
            @set-active-segment="$emit('setActiveSegment', $event)"
            @hover-segment="$emit('hoverSegment', $event)"
            @leave-segment="$emit('leaveSegment')"
            @update-segment-name="(index, name) => $emit('updateSegmentName', index, name)"
            @update-segment-color="(index, color) => $emit('updateSegmentColor', index, color)"
            @join-segments="(first, second) => $emit('joinSegments', first, second)"
            @new-track-from-segment="$emit('newTrackFromSegment', $event)"
            @reverse-segment="$emit('reverseSegment', $event)"
            @delete-segment="$emit('deleteSegment', $event)"
          />
        </details>
      </div>

      <!-- Info tab: metadata + actions -->
      <div v-show="activeTab === 'description'" class="panel-tab-body ui-reveal">
        <TrackEditorMetaCard
          :track-name="trackName"
          :name-placeholder="namePlaceholder"
          :track-description="trackDescription"
          :track-categories="trackCategories"
          :total-points="totalPoints"
          @update:track-name="$emit('update:trackName', $event)"
          @update:track-description="$emit('update:trackDescription', $event)"
          @update:track-categories="$emit('update:trackCategories', $event)"
        />
      </div>

      <!-- Route tools -->
      <div v-show="activeTab === 'review'" class="panel-tab-body ui-reveal">
        <TrackEditorActionsCard
          :can-duplicate="canDuplicate"
          :total-distance-km="totalDistanceKm"
          :estimated-time-minutes="estimatedTimeMinutes"
          :total-points="totalPoints"
          :segment-count="segmentStats.length"
          :poi-count="pois.length"
          :fragment-info="fragmentInfo"
          :optimizer-target-ratio="optimizerTargetRatio"
          :optimizer-preview="optimizerPreview"
          :optimizer-stats="optimizerStats"
          :optimizer-loading="optimizerLoading"
          :optimizer-error="optimizerError"
          @duplicate-track="$emit('duplicateTrack')"
          @reverse-track="$emit('reverseTrack')"
          @close-loop="$emit('closeLoop')"
          @close-loop-same-way="$emit('closeLoopSameWay')"
          @close-loop-different-route="$emit('closeLoopDifferentRoute')"
          @update:optimizer-target-ratio="$emit('update:optimizerTargetRatio', $event)"
          @preview-optimization="$emit('previewOptimization')"
          @apply-optimization="$emit('applyOptimization')"
          @clear-optimization="$emit('clearOptimization')"
          @download-optimization="$emit('downloadOptimization')"
          @clear-fragment="$emit('clearFragment')"
          @reroute-fragment="$emit('rerouteFragment')"
          @delete-fragment-connect="$emit('deleteFragmentConnect')"
          @delete-fragment-split="$emit('deleteFragmentSplit')"
          @reverse-fragment="$emit('reverseFragment')"
          @export-fragment="$emit('exportFragment')"
        />
      </div>
    </div>
  </aside>
</template>

<script setup>
import { ref, watch } from "vue";
import { X } from "lucide-vue-next";
import TrackEditorActionsCard from "./TrackEditorActionsCard.vue";
import TrackEditorMetaCard from "./TrackEditorMetaCard.vue";
import TrackEditorSegmentsCard from "./TrackEditorSegmentsCard.vue";

const props = defineProps({
  activeTab: { type: String, default: "route" },
  namePlaceholder: { type: String, default: "" },
  // Track identity
  trackName: { type: String, default: "" },
  trackDescription: { type: String, default: "" },
  trackCategories: { type: Array, default: () => [] },
  canDuplicate: { type: Boolean, default: true },
  totalPoints: { type: Number, default: 0 },
  totalDistanceKm: { type: Number, default: 0 },
  estimatedTimeMinutes: { type: Number, default: 0 },
  // Segments
  segmentStats: { type: Array, default: () => [] },
  activeSegmentIndex: { type: Number, default: 0 },
  highlightedSegmentIndex: { type: Number, default: null },
  // POIs
  pois: { type: Array, default: () => [] },
  // Fragment & optimizer
  fragmentInfo: { type: Object, default: null },
  optimizerTargetRatio: { type: Number, default: 0.1 },
  optimizerPreview: { type: Object, default: null },
  optimizerStats: { type: Object, default: null },
  optimizerLoading: { type: Boolean, default: false },
  optimizerError: { type: String, default: null },
});

const segmentsExpanded = ref(props.segmentStats.length > 1);
watch(() => props.segmentStats.length, (count, previous) => {
  if (count > previous) segmentsExpanded.value = true;
});

defineEmits([
  "changeTab",
  "close",
  "update:trackName",
  "update:trackDescription",
  "update:trackCategories",
  "updateSegmentName",
  "updateSegmentColor",
  "addSegment",
  "deleteSegment",
  "reverseSegment",
  "setActiveSegment",
  "joinSegments",
  "newTrackFromSegment",
  "hoverSegment",
  "leaveSegment",
  "clearFragment",
  "deleteFragmentConnect",
  "deleteFragmentSplit",
  "reverseFragment",
  "rerouteFragment",
  "exportFragment",
  "closeLoop",
  "closeLoopSameWay",
  "closeLoopDifferentRoute",
  "reverseTrack",
  "duplicateTrack",
  "update:optimizerTargetRatio",
  "previewOptimization",
  "applyOptimization",
  "clearOptimization",
  "downloadOptimization",
]);

const tabs = [
  { id: "route", label: "Points" },
  { id: "description", label: "Details" },
  { id: "review", label: "Tools" },
];
</script>

<style scoped>
.panel-tabs {
  display: flex;
  flex-shrink: 0;
  border-block-end: 1px solid var(--color-line);
}
.panel-tab {
  flex: 1;
  min-height: 44px;
  background: transparent;
  border: 0;
  border-block-end: 3px solid transparent;
  color: var(--color-muted);
  cursor: pointer;
}
.panel-tab:active {
  background: oklch(97% 0 none);
}
.panel-tab--active {
  color: var(--color-action);
  border-block-end-color: var(--color-action);
  font-weight: 600;
}
.panel-content {
  flex: 1;
  min-height: 0;
  overflow: clip;
}
.panel-tab-body {
  height: 100%;
  overflow: auto;
  padding: 16px;
  box-sizing: border-box;
}
</style>
