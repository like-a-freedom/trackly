<template>
  <section data-testid="inspector-segments">
    <button
      class="editor-control mb-2 w-full gap-2 text-action"
      v-tooltip="'New segment'"
      aria-keyshortcuts="N"
      data-testid="add-segment-btn"
      @click="$emit('addSegment')"
    >
      <Plus :size="17" aria-hidden="true" /> New segment
    </button>
    <ul ref="list" class="m-0 list-none space-y-2 p-0">
      <li
        v-for="(stat, i) in segmentStats"
        :key="i"
        class="segment-item rounded-lg border px-2 pb-1"
        :class="{
          'active border-action bg-soft': i === activeSegmentIndex,
          'border-line bg-surface': i !== activeSegmentIndex,
          highlighted: i === highlightedSegmentIndex,
        }"
        data-testid="segment-item"
        @click="$emit('setActiveSegment', i)"
        @mouseenter="$emit('hoverSegment', i)"
        @mouseleave="$emit('leaveSegment')"
      >
        <button
          class="editor-control w-full flex-wrap justify-between gap-x-2 px-1 text-[13px]"
          :aria-pressed="i === activeSegmentIndex"
        >
          <span class="inline-flex items-center gap-1 font-semibold text-action">
            <Check v-if="i === activeSegmentIndex" :size="15" aria-hidden="true" />
            {{ i === activeSegmentIndex ? "Active" : "Select" }}
          </span>
          <span class="font-normal tabular-nums text-muted">
            {{ geometryLabel(stat.pointCount) }} · {{ formatDistance(stat.distanceKm) }}
          </span>
          <span class="sr-only">{{ stat.displayName }}</span>
        </button>
        <div class="flex items-center gap-2">
          <input
            class="segment-name-input ui-field box-border h-11 min-w-0"
            type="text"
            :value="stat.name"
            :aria-label="`Segment ${i + 1} name`"
            :placeholder="`Day ${i + 1}`"
            maxlength="80"
            @click.stop
            @input="$emit('updateSegmentName', i, ($event.target as HTMLInputElement).value)"
          />
          <input
            class="segment-color-input size-11 shrink-0 cursor-pointer rounded-control border border-line bg-surface p-1"
            type="color"
            :aria-label="`Segment ${i + 1} color`"
            :value="stat.color"
            @click.stop
            @input="$emit('updateSegmentColor', i, ($event.target as HTMLInputElement).value)"
          />
        </div>
        <p v-if="stat.pointCount < 2" class="mx-1 mb-0 mt-2 text-[13px] text-muted">
          {{ stat.pointCount ? "Add 1 more point" : "Add 2 points" }} to create a track or reverse this segment.
        </p>
        <div class="mt-1 grid" :class="i < segmentStats.length - 1 ? 'grid-cols-2' : 'grid-cols-3'">
          <button
            class="editor-control"
            aria-label="New track from segment"
            data-testid="new-track-from-segment-btn"
            :disabled="stat.pointCount < 2"
            @click.stop="handleNewTrack($event, i)"
          >
            New track
          </button>
          <button
            class="editor-control"
            aria-label="Reverse segment"
            :disabled="stat.pointCount < 2"
            @click.stop="$emit('reverseSegment', i)"
          >
            Reverse
          </button>
          <button
            v-if="i < segmentStats.length - 1"
            class="editor-control"
            data-testid="join-segment-btn"
            @click.stop="handleRowChange('merge', i)"
          >
            Merge with next
          </button>
          <button
            class="editor-control text-danger"
            aria-label="Delete segment"
            @click.stop="handleRowChange('delete', i)"
          >
            Delete
          </button>
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { nextTick, ref } from "vue";
import { Check, Plus } from "lucide-vue-next";
import type { SegmentStats } from "@/types";

const props = withDefaults(defineProps<{
  segmentStats?: SegmentStats[];
  activeSegmentIndex?: number;
  highlightedSegmentIndex?: number | null;
}>(), { segmentStats: () => [], activeSegmentIndex: 0, highlightedSegmentIndex: null });

const emit = defineEmits([
  "addSegment",
  "setActiveSegment",
  "hoverSegment",
  "leaveSegment",
  "updateSegmentName",
  "updateSegmentColor",
  "joinSegments",
  "newTrackFromSegment",
  "reverseSegment",
  "deleteSegment",
]);

const list = ref<HTMLUListElement>();
async function handleRowChange(action: "merge" | "delete", index: number) {
  const count = props.segmentStats.length;
  if (action === "merge") emit("joinSegments", index, index + 1);
  else emit("deleteSegment", index);
  await nextTick();
  if (action === "merge" && count === props.segmentStats.length) return;
  const row = list.value?.children[Math.min(index, props.segmentStats.length - 1)];
  row?.querySelector<HTMLButtonElement>("button[aria-pressed]")?.focus();
}

function handleNewTrack(event: MouseEvent, index: number) {
  // Safari doesn't focus buttons on click. Give the dialog a return target.
  (event.currentTarget as HTMLButtonElement).focus({ preventScroll: true });
  emit("newTrackFromSegment", index);
}

function geometryLabel(count: number) {
  return `${count} geometry ${count === 1 ? "point" : "points"}`;
}

function formatDistance(km: number) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(2)} km`;
}
</script>

<style scoped>
.segment-item .editor-control:disabled {
  color: var(--color-muted);
  opacity: 1;
  font-weight: 400;
}

.highlighted {
  outline: 2px solid var(--color-action);
  outline-offset: -2px;
}
</style>
