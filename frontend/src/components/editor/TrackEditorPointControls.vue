<template>
  <section ref="root" class="min-w-0 text-ink" data-testid="editor-point-controls" aria-label="Route points">
    <div class="flex items-baseline justify-between gap-3">
      <h3 class="m-0 text-base font-semibold">Route points</h3>
      <span class="text-[13px] tabular-nums text-muted"
        >{{ anchorRows.length }} {{ anchorRows.length === 1 ? "anchor" : "anchors" }}</span
      >
    </div>
    <p v-if="!anchorRows.length" class="my-3 text-sm text-muted">
      Add points on the map, or enter coordinates below.
    </p>
    <template v-else>
      <p class="mb-3 mt-1 text-[13px] text-muted">Distances follow the route in this segment.</p>
      <ol class="m-0 list-none space-y-2 p-0" :start="page * PAGE_SIZE + 1" aria-label="Route anchor points">
        <li
          v-for="row in visibleRows"
          :key="row.index"
          class="overflow-hidden rounded-lg border"
          :class="selectedIndex === row.index ? 'border-action bg-soft' : 'border-line bg-surface'"
          data-testid="anchor-row"
        >
          <button
            type="button"
            class="flex min-h-14 w-full items-center gap-3 border-0 bg-transparent px-3 py-2 text-left text-ink"
            :data-testid="`anchor-select-${row.index}`"
            :aria-current="selectedIndex === row.index ? 'true' : undefined"
            @click="handleSelect(row.index)"
          >
            <span
              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums"
              :class="selectedIndex === row.index ? 'bg-action text-white' : 'bg-canvas text-muted'"
              aria-hidden="true"
              >{{ row.position + 1 }}</span
            >
            <span class="min-w-0 flex-1 text-sm font-semibold">{{ pointLabel(row.position) }}</span>
            <span class="shrink-0 text-[13px] tabular-nums text-muted"
              >{{ formatDistance(row.distanceKm) }} km</span
            >
          </button>
          <div
            v-if="selectedIndex === row.index"
            class="flex flex-wrap items-center gap-1 border-t border-line px-2 py-1"
            role="group"
            aria-label="Selected point actions"
          >
            <button
              type="button"
              class="point-action"
              aria-label="Move selected point up"
              title="Move up"
              :disabled="row.position === 0"
              data-testid="point-move-up"
              @click="handleReorder(-1)"
            >
              <ArrowUp :size="18" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="point-action"
              aria-label="Move selected point down"
              title="Move down"
              :disabled="row.position === anchorRows.length - 1"
              data-testid="point-move-down"
              @click="handleReorder(1)"
            >
              <ArrowDown :size="18" aria-hidden="true" />
            </button>
            <span class="mx-1 h-5 border-l border-line" aria-hidden="true" />
            <button
              type="button"
              class="point-action"
              aria-label="Show selected point on map"
              title="Show on map"
              @click="handleFocus"
            >
              <MapPin :size="18" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="point-action ml-auto text-danger"
              aria-label="Delete selected anchor"
              title="Delete point"
              @click="emit('delete', row.index)"
            >
              <Trash2 :size="18" aria-hidden="true" />
            </button>
          </div>
        </li>
      </ol>
      <nav v-if="pageCount > 1" class="mt-3 flex items-center justify-between gap-1" aria-label="Points pages">
        <button
          type="button"
          class="point-action"
          aria-label="First points page"
          :disabled="page === 0"
          @click="page = 0"
        >
          <ChevronsLeft :size="18" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="point-action"
          aria-label="Previous points page"
          :disabled="page === 0"
          @click="page--"
        >
          <ChevronLeft :size="18" aria-hidden="true" />
        </button>
        <span class="text-center text-[13px] tabular-nums text-muted" aria-live="polite"
          >{{ page + 1 }} / {{ pageCount }}</span
        >
        <button
          type="button"
          class="point-action"
          aria-label="Next points page"
          :disabled="page >= pageCount - 1"
          @click="page++"
        >
          <ChevronRight :size="18" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="point-action"
          aria-label="Last points page"
          :disabled="page >= pageCount - 1"
          @click="page = pageCount - 1"
        >
          <ChevronsRight :size="18" aria-hidden="true" />
        </button>
      </nav>
    </template>
    <button
      v-if="canReroute && anchorRows.length >= 2"
      type="button"
      class="ui-secondary mt-4 flex w-full items-center justify-center gap-2"
      data-testid="points-reroute"
      @click="emit('reroute')"
    >
      <RefreshCw :size="17" aria-hidden="true" />Recalculate · {{ profileLabel }}
    </button>
    <details class="mt-4 border-t border-line open:pb-4">
      <summary class="box-border min-h-11 cursor-pointer py-3 text-sm font-semibold">Edit points by coordinates</summary>
      <form class="mt-3 grid gap-3" @submit.prevent="handleAdd">
        <label class="grid gap-1 text-sm"
          >Latitude<input
            v-model.number="latitude"
            aria-label="Latitude"
            type="number"
            step="any"
            min="-90"
            max="90"
            required
            class="ui-field"
        /></label>
        <label class="grid gap-1 text-sm"
          >Longitude<input
            v-model.number="longitude"
            aria-label="Longitude"
            type="number"
            step="any"
            min="-180"
            max="180"
            required
            class="ui-field"
        /></label>
        <button type="submit" :disabled="!validCoordinates" class="ui-primary">Add point</button>
      </form>
      <div v-if="points.length" class="mt-4 grid gap-3">
        <label class="grid gap-1 text-sm"
          >Point number<input
            v-model.number="pointNumber"
            aria-label="Point number"
            type="number"
            min="1"
            :max="points.length"
            class="ui-field"
            @change="handleFocus"
        /></label>
        <p class="m-0 text-[13px] text-muted" aria-live="polite">
          {{ points.length }} geometry points in this segment.
          {{ isAnchor ? "Selected point is an anchor." : "Make this point an anchor to move or delete it." }}
        </p>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" class="ui-secondary" :disabled="!validPoint" @click="handleFocus">
            Show on map
          </button>
          <button
            v-if="!isAnchor"
            type="button"
            class="ui-secondary"
            :disabled="!validPoint"
            data-testid="coordinate-promote"
            @click="emit('promote', selectedIndex)"
          >
            Make anchor
          </button>
          <button
            v-else
            type="button"
            class="ui-secondary"
            :disabled="!validCoordinates"
            data-testid="coordinate-move"
            @click="emit('move', selectedIndex, Number(latitude), Number(longitude))"
          >
            Move anchor
          </button>
          <button
            type="button"
            class="ui-secondary"
            :disabled="!validPoint || !isAnchor"
            @click="emit('delete', selectedIndex)"
          >
            Delete anchor
          </button>
          <button
            type="button"
            class="ui-secondary"
            :disabled="!validPoint"
            data-testid="coordinate-fragment"
            @click="emit('fragment', selectedIndex)"
          >
            Select fragment endpoint
          </button>
        </div>
      </div>
    </details>
  </section>
</template>
<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  MapPin,
  RefreshCw,
  Trash2,
} from "lucide-vue-next";
import type { LatLngTuple } from "@/types";
import { haversineDistance } from "@/utils/haversine";

const props = withDefaults(
  defineProps<{ points: LatLngTuple[]; anchors: number[]; selectedPointIndex?: number; canReroute?: boolean; routingProfile?: string }>(),
  { canReroute: false, routingProfile: "hiking" },
);
const emit = defineEmits<{
  add: [lat: number, lon: number];
  focus: [index: number];
  promote: [index: number];
  move: [index: number, lat: number, lon: number];
  delete: [index: number];
  fragment: [index: number];
  reorder: [actualGeometryIndex: number, direction: -1 | 1];
  reroute: [];
}>();
const PAGE_SIZE = 20;
const page = ref(0);
const latitude = ref<number | string>("");
const longitude = ref<number | string>("");
const pointNumber = ref(1);
watch(() => props.selectedPointIndex, (index) => {
  if (index !== undefined && props.points[index]) pointNumber.value = index + 1;
}, { immediate: true });
const selectedIndex = computed(() => pointNumber.value - 1);
const coordinateValid = (point: LatLngTuple | undefined): point is LatLngTuple =>
  !!point &&
  Number.isFinite(point[0]) &&
  Number.isFinite(point[1]) &&
  Math.abs(point[0]) <= 90 &&
  Math.abs(point[1]) <= 180;
const anchorRows = computed(() => {
  const cumulative: number[] = [];
  let distance = 0;
  props.points.forEach((point, index) => {
    const previous = props.points[index - 1];
    if (coordinateValid(point) && coordinateValid(previous))
      distance +=
        haversineDistance({ lat: previous[0], lng: previous[1] }, { lat: point[0], lng: point[1] }) / 1000;
    cumulative.push(distance);
  });
  return [...new Set(props.anchors)]
    .filter(
      (index) =>
        Number.isInteger(index) &&
        index >= 0 &&
        index < props.points.length &&
        coordinateValid(props.points[index]),
    )
    .sort((a, b) => a - b)
    .map((index, position) => ({ index, position, distanceKm: cumulative[index] ?? 0 }));
});
const selectedPosition = computed(() => anchorRows.value.findIndex((row) => row.index === selectedIndex.value));
const pageCount = computed(() => Math.max(1, Math.ceil(anchorRows.value.length / PAGE_SIZE)));
const visibleRows = computed(() => anchorRows.value.slice(page.value * PAGE_SIZE, (page.value + 1) * PAGE_SIZE));
const formatDistance = (distance: number) => Number(distance.toFixed(2)).toString();
const pointLabel = (position: number) =>
  position === 0 ? "Start" : position === anchorRows.value.length - 1 ? "Finish" : `Point ${position + 1}`;
const profileLabel = computed(() => {
  const name = props.routingProfile.trim();
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : "Route";
});
const validCoordinates = computed(
  () =>
    latitude.value !== "" &&
    longitude.value !== "" &&
    Number.isFinite(Number(latitude.value)) &&
    Number.isFinite(Number(longitude.value)) &&
    Math.abs(Number(latitude.value)) <= 90 &&
    Math.abs(Number(longitude.value)) <= 180,
);
const validPoint = computed(
  () => Number.isInteger(pointNumber.value) && pointNumber.value >= 1 && pointNumber.value <= props.points.length,
);
const isAnchor = computed(() => validPoint.value && selectedPosition.value >= 0);
const handleAdd = () => {
  if (validCoordinates.value) emit("add", Number(latitude.value), Number(longitude.value));
};
const handleFocus = () => {
  if (validPoint.value) emit("focus", selectedIndex.value);
};
const handleSelect = (index: number) => {
  pointNumber.value = index + 1;
  handleFocus();
};
let pendingMove: { point: LatLngTuple; target: number; direction: -1 | 1 } | null = null;
const handleReorder = (direction: -1 | 1) => {
  const target = selectedPosition.value + direction;
  const point = props.points[selectedIndex.value];
  if (!isAnchor.value || !point || target < 0 || target >= anchorRows.value.length) return;
  pendingMove = { point: [...point], target, direction };
  emit("reorder", selectedIndex.value, direction);
};
watch(
  () => props.points[selectedIndex.value],
  (point) => {
    if (point) {
      latitude.value = point[0];
      longitude.value = point[1];
    }
  },
  { immediate: true },
);
watch(
  [() => props.points, () => props.anchors],
  async () => {
    const move = pendingMove;
    pendingMove = null;
    if (move) {
      const row = anchorRows.value[move.target];
      const point = row && props.points[row.index];
      if (row && point && point[0] === move.point[0] && point[1] === move.point[1]) {
        pointNumber.value = row.index + 1;
        page.value = Math.floor(move.target / PAGE_SIZE);
        await nextTick();
        const selector = `[data-testid="point-move-${move.direction === -1 ? "up" : "down"}"]`;
        const action = root.value?.querySelector<HTMLButtonElement>(selector);
        if (action && !action.disabled) action.focus();
        else root.value?.querySelector<HTMLButtonElement>(`[data-testid="anchor-select-${row.index}"]`)?.focus();
      }
    }
    if (pointNumber.value > props.points.length || pointNumber.value < 1)
      pointNumber.value = Math.max(1, Math.min(pointNumber.value, props.points.length));
    page.value = Math.max(0, Math.min(page.value, pageCount.value - 1));
  },
  { deep: true, flush: "post" },
);
const root = ref<HTMLElement | null>(null);
watch(selectedPosition, (position) => {
  if (position >= 0) page.value = Math.floor(position / PAGE_SIZE);
}, { immediate: true });
</script>
<style scoped>
input {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
}
@reference '../../styles/design-system.css';
.point-action {
  @apply flex min-h-11 min-w-11 items-center justify-center rounded border-0 bg-transparent p-2 text-muted hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40;
}
.point-action.text-danger {
  color: var(--color-danger);
}
</style>
