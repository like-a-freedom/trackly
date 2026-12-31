<template>
  <section
    class="summary min-w-0 border-t border-line bg-surface text-ink"
    data-testid="editor-profile"
    aria-label="Route summary and elevation"
  >
    <p v-if="coordinateData.length < 2" class="m-0 flex min-h-14 items-center px-4 text-sm text-muted" role="status">
      {{ coordinateData.length ? "Add one more point to draw the route." : "Add two route points on the map to start." }}
    </p>
    <div v-else class="summary-row flex min-h-14 items-center gap-3 px-4 py-1 sm:gap-6">
      <dl class="m-0 flex min-w-0 flex-1 flex-wrap items-start gap-x-4 gap-y-1 sm:gap-x-6">
        <div>
          <dd class="m-0 text-base font-semibold tabular-nums sm:text-lg">{{ distanceText }}</dd>
          <dt class="text-[13px] text-muted">Distance</dt>
        </div>
        <div v-if="durationText">
          <dd class="m-0 text-base font-semibold tabular-nums sm:text-lg">{{ durationText }}</dd>
          <dt class="text-[13px] text-muted">Est. time</dt>
        </div>
        <div v-if="gain !== null">
          <dd class="m-0 text-base font-semibold tabular-nums sm:text-lg">+{{ Math.round(gain) }} m</dd>
          <dt class="text-[13px] text-muted">Ascent</dt>
        </div>
      </dl>
      <button
        ref="toggle"
        type="button"
        class="editor-control shrink-0 gap-2 px-2 text-sm font-semibold text-action hover:bg-canvas"
        title="Elevation profile (E)"
        aria-keyshortcuts="E"
        data-testid="editor-profile-toggle"
        :aria-expanded="expanded"
        :aria-label="expanded ? 'Hide profile' : 'Elevation'"
        :aria-controls="contentId"
        @click="emit('update:expanded', !expanded)"
      >
        <span class="profile-toggle-label">{{ expanded ? "Hide profile" : "Elevation" }}</span><span v-if="expanded" class="profile-toggle-short" aria-hidden="true">Hide</span><ChevronDown
          :size="18"
          :class="expanded ? 'rotate-180' : ''"
          aria-hidden="true"
        />
      </button>
    </div>
    <div v-if="expanded && coordinateData.length >= 2" :id="contentId" class="profile-body min-w-0 border-t border-line px-4 pb-3 pt-2">
      <p v-if="elevationLoading" class="my-3 text-sm text-muted" role="status">Updating elevation…</p>
      <ErrorNotice v-else-if="elevationError" class="my-3">{{ elevationError }}</ErrorNotice>
      <p v-else-if="!hasProfile" class="my-3 text-sm text-muted" role="status">
        Elevation is not available for this route.
      </p>
      <template v-else>
        <div
          class="readout flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] text-muted"
        >
          <span aria-live="polite" aria-atomic="true"
            >{{ selectedText || "Elevation · metres" }}<span v-if="fixed"> · Pinned</span></span
          >
          <button
            v-if="fixed"
            type="button"
            class="editor-control px-2 font-semibold text-action hover:bg-canvas"
            data-testid="profile-unpin"
            @click="handleClear"
          >
            Clear selection
          </button>
          <span v-else class="hidden sm:inline">Select to pin · arrows to explore</span>
        </div>
        <div class="relative pl-10">
          <div
            class="pointer-events-none absolute inset-y-0 left-0 flex flex-col justify-between pb-5 text-xs tabular-nums text-muted"
            aria-hidden="true"
          >
            <span>{{ Math.round(bounds.max) }} m</span
            ><span>{{ Math.round((bounds.min + bounds.max) / 2) }} m</span
            ><span>{{ Math.round(bounds.min) }} m</span>
          </div>
          <div
            ref="plot"
            class="profile-plot relative cursor-crosshair touch-none"
            role="slider"
            tabindex="0"
            aria-label="Explore elevation along route"
            aria-orientation="horizontal"
            :aria-valuemin="0"
            :aria-valuemax="samples.length - 1"
            :aria-valuenow="activeIndex ?? 0"
            :aria-valuetext="selectedText || sampleText(samples[0])"
            :aria-describedby="instructionsId"
            @keydown="handleKeydown"
            @pointermove="handlePointerMove"
            @pointerdown="handlePointerDown"
            @pointerup="handlePointerUp"
            @pointercancel="handlePointerCancel"
            @pointerleave="handleLeave"
            @blur="handleLeave"
          >
            <svg
              viewBox="0 0 1000 140"
              preserveAspectRatio="none"
              class="h-full w-full overflow-visible"
              aria-hidden="true"
            >
              <path
                d="M0 0H1000 M0 70H1000 M0 140H1000"
                stroke="var(--color-line)"
                stroke-dasharray="3 4"
                fill="none"
                vector-effect="non-scaling-stroke"
              />
              <path :d="areaPath" fill="var(--color-soft)" />
              <path
                :d="linePath"
                data-testid="profile-line"
                fill="none"
                stroke="var(--color-action)"
                stroke-width="2"
                vector-effect="non-scaling-stroke"
              />
              <template v-if="selected">
                <path
                  :d="`M${x(selected.distance)} 0V140`"
                  stroke="var(--color-muted)"
                  vector-effect="non-scaling-stroke"
                />
              </template>
            </svg>
            <span
              v-if="selected"
              class="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-action ring-1 ring-action"
              :style="{ left: `${x(selected.distance) / 10}%`, top: `${y(selected.elevation) / 1.4}%` }"
              aria-hidden="true"
            />
          </div>
          <div class="mt-1 flex justify-between text-xs tabular-nums text-muted" aria-hidden="true">
            <span>0</span><span>{{ formatDistance(profileDistance / 2) }}</span
            ><span>{{ formatDistance(profileDistance) }} km</span>
          </div>
        </div>
        <p :id="instructionsId" class="sr-only">
          Use left and right arrows to explore. Home and End go to the ends. Enter or Space pins the point on the
          map. Escape clears the selection.
        </p>
      </template>
      <details
        v-if="availableSeries.length"
        class="mt-3 border-t border-line pt-2"
        @toggle="recordedOpen = ($event.target as HTMLDetailsElement).open"
      >
        <summary class="min-h-11 cursor-pointer py-3 text-sm font-semibold">Original GPS recording</summary>
        <label :for="recordedId" class="block text-sm text-muted"
          >Recorded measurements refer to the original route.</label
        >
        <select :id="recordedId" v-model="recordedMode" class="ui-field my-2">
          <option v-for="series in availableSeries" :key="series.value" :value="series.value">
            {{ series.label }}
          </option>
        </select>
        <ElevationChart
          v-if="recordedOpen"
          :chart-mode="recordedMode"
          :total-distance="recordedSeries?.distance ?? 0"
          :coordinate-data="recordedSeries?.coordinates"
          :speed-data="recordedSeries?.speed"
          :pace-data="recordedSeries?.pace"
          :heart-rate-data="recordedSeries?.heartRate"
          :temperature-data="recordedSeries?.temperature"
          :time-data="recordedSeries?.time"
        />
      </details>
    </div>
  </section>
</template>

<script setup lang="ts">
import ErrorNotice from "../ErrorNotice.vue";
import { computed, onBeforeUnmount, ref, useId, watch } from "vue";
import { ChevronDown } from "lucide-vue-next";
import ElevationChart from "../ElevationChart.vue";
import type { ElevationPoint, LatLngTuple } from "@/types";
import { buildProfileCoordinates, nearestProfileCoordinate } from "./trackEditorProfile";

interface RecordedSeries {
  distance?: number;
  coordinates?: LatLngTuple[];
  speed?: (number | null)[];
  pace?: (number | null)[];
  heartRate?: (number | null)[];
  temperature?: (number | null)[];
  time?: unknown[];
}
type ProfileInput =
  number | null | { distance: number; elevation: number | null } | { dist: number; ele: number | null };
interface Sample extends ElevationPoint {
  index: number;
  breakBefore: boolean;
}
const props = withDefaults(
  defineProps<{
    expanded: boolean;
    elevationProfile?: ProfileInput[];
    elevationStats?: { gain?: number | null; loss?: number | null };
    coordinateData?: LatLngTuple[];
    segmentStarts?: number[];
    totalDistanceKm?: number;
    estimatedTimeMinutes?: number | null;
    elevationLoading?: boolean;
    elevationError?: string | null;
    recordedSeries?: RecordedSeries | null;
  }>(),
  {
    elevationProfile: () => [],
    elevationStats: () => ({}),
    coordinateData: () => [],
    segmentStarts: () => [],
    totalDistanceKm: 0,
    estimatedTimeMinutes: null,
    elevationLoading: false,
    elevationError: null,
    recordedSeries: null,
  },
);
interface Payload {
  index: number;
  coordinateIndex: number | null;
  distanceKm: number;
  elevation: number;
  latlng: LatLngTuple | null;
  isFixed: boolean;
}
const emit = defineEmits<{
  "update:expanded": [value: boolean];
  "chart-point-hover": [value: Payload];
  "chart-point-click": [value: Payload];
  "chart-point-leave": [];
}>();
const uid = useId();
const contentId = `profile-${uid}`;
const instructionsId = `profile-instructions-${uid}`;
const recordedId = `recorded-series-${uid}`;
const plot = ref<HTMLElement | null>(null);
const toggle = ref<HTMLButtonElement | null>(null);
const activeIndex = ref<number | null>(null);
const fixed = ref(false);
const dragging = ref(false);
const formatDistance = (value: number) => Number(value.toFixed(2)).toString();
const distanceText = computed(() =>
  Number.isFinite(props.totalDistanceKm) && props.totalDistanceKm > 0
    ? `${formatDistance(props.totalDistanceKm)} km`
    : "—",
);
const durationText = computed(() => {
  const minutes = props.estimatedTimeMinutes;
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes <= 0) return null;
  const rounded = Math.round(minutes);
  return rounded >= 60 ? `${Math.floor(rounded / 60)} h ${rounded % 60} min` : `${Math.max(1, rounded)} min`;
});
const gain = computed(() =>
  !props.elevationLoading &&
  !props.elevationError &&
  typeof props.elevationStats.gain === "number" &&
  Number.isFinite(props.elevationStats.gain) &&
  props.elevationStats.gain >= 0
    ? props.elevationStats.gain
    : null,
);
const mappedCoordinates = computed(() => buildProfileCoordinates(props.coordinateData, props.segmentStarts));
const samples = computed<Sample[]>(() => {
  let previousIndex = -2;
  let previousDistance = -1;
  const travelled = mappedCoordinates.value.at(-1)?.distanceKm ?? 0;
  const total = props.totalDistanceKm > 0 ? props.totalDistanceKm : travelled;
  return props.elevationProfile.flatMap((point, index) => {
    // The preview API returns heights for uniformly sampled coordinate indices,
    // not uniformly spaced distances. Domain imports can carry explicit distances.
    const ratio = props.elevationProfile.length > 1 ? index / (props.elevationProfile.length - 1) : 0;
    const coordinate = mappedCoordinates.value[Math.round(ratio * (mappedCoordinates.value.length - 1))];
    const distance =
      typeof point === "number"
        ? coordinate && travelled > 0
          ? (coordinate.distanceKm / travelled) * total
          : ratio * total
        : point && ("distance" in point ? point.distance : point.dist);
    const elevation =
      typeof point === "number" ? point : point && ("elevation" in point ? point.elevation : point.ele);
    if (
      typeof distance !== "number" ||
      typeof elevation !== "number" ||
      !Number.isFinite(distance) ||
      !Number.isFinite(elevation) ||
      distance < 0 ||
      distance < previousDistance
    )
      return [];
    const sample = { distance, elevation, index, breakBefore: index !== previousIndex + 1 };
    previousIndex = index;
    previousDistance = distance;
    return [sample];
  });
});
const profileDistance = computed(() => samples.value.at(-1)?.distance ?? 0);
const hasProfile = computed(
  () => samples.value.length > 1 && profileDistance.value > 0 && !props.elevationLoading && !props.elevationError,
);
const bounds = computed(() => {
  let min = Infinity;
  let max = -Infinity;
  for (const point of samples.value) {
    min = Math.min(min, point.elevation);
    max = Math.max(max, point.elevation);
  }
  if (!Number.isFinite(min)) return { min: 0, max: 1 };
  const padding = Math.max(5, (max - min) * 0.15);
  return { min: min - padding, max: max + padding };
});
const x = (distance: number) => (distance / profileDistance.value) * 1000;
const y = (height: number) => 140 - ((height - bounds.value.min) / (bounds.value.max - bounds.value.min)) * 140;
const paths = computed(() => {
  const runs: Sample[][] = [];
  for (const sample of samples.value) {
    if (sample.breakBefore || !runs.length) runs.push([]);
    runs[runs.length - 1]!.push(sample);
  }
  return runs.map((run) => ({
    line: run
      .map(
        (sample, index) =>
          `${index ? "L" : "M"}${x(sample.distance).toFixed(2)} ${y(sample.elevation).toFixed(2)}`,
      )
      .join(" "),
    start: x(run[0]!.distance),
    end: x(run.at(-1)!.distance),
  }));
});
const linePath = computed(() => paths.value.map((run) => run.line).join(" "));
const areaPath = computed(() =>
  paths.value.map((run) => `${run.line} L${run.end} 140 L${run.start} 140Z`).join(" "),
);
const selected = computed(() => (activeIndex.value === null ? null : (samples.value[activeIndex.value] ?? null)));
const sampleText = (sample?: Sample) =>
  sample ? `${formatDistance(sample.distance)} km · ${Math.round(sample.elevation)} m` : "";
const selectedText = computed(() => sampleText(selected.value ?? undefined));
const payload = (): Payload | null => {
  const point = selected.value;
  if (!point) return null;
  const coordinate = nearestProfileCoordinate(mappedCoordinates.value, point.distance, profileDistance.value);
  return {
    index: point.index,
    coordinateIndex: coordinate?.index ?? null,
    distanceKm: point.distance,
    elevation: point.elevation,
    latlng: coordinate?.latlng ?? null,
    isFixed: fixed.value,
  };
};
const publish = () => {
  const value = payload();
  if (value) emit("chart-point-hover", value);
};
const handleClear = () => {
  const hadSelection = activeIndex.value !== null;
  activeIndex.value = null;
  fixed.value = false;
  dragging.value = false;
  if (hadSelection) emit("chart-point-leave");
};
const handleLeave = () => {
  if (!fixed.value && !dragging.value) handleClear();
};
const selectPointer = (event: PointerEvent) => {
  const rect = plot.value?.getBoundingClientRect();
  if (!rect || !rect.width) return;
  const target = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * profileDistance.value;
  let lo = 0;
  let hi = samples.value.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (samples.value[mid]!.distance < target) lo = mid + 1;
    else hi = mid;
  }
  const previous = Math.max(0, lo - 1);
  activeIndex.value =
    Math.abs(samples.value[previous]!.distance - target) < Math.abs(samples.value[lo]!.distance - target)
      ? previous
      : lo;
  publish();
};
const handlePointerMove = (event: PointerEvent) => {
  if (!fixed.value || dragging.value) selectPointer(event);
};
const handlePointerDown = (event: PointerEvent) => {
  if (event.button > 0) return;
  dragging.value = true;
  plot.value?.focus();
  try {
    plot.value?.setPointerCapture?.(event.pointerId);
  } catch {
    // Pointer already inactive (e.g. synthetic events) - capture is best-effort.
  }
  selectPointer(event);
};
const handlePointerUp = (event: PointerEvent) => {
  if (!dragging.value) return;
  selectPointer(event);
  dragging.value = false;
  fixed.value = true;
  const value = payload();
  if (value) {
    emit("chart-point-click", value);
    emit("chart-point-hover", value);
  }
};
const handlePointerCancel = () => {
  dragging.value = false;
  if (!fixed.value) handleClear();
};
const handleKeydown = (event: KeyboardEvent) => {
  if (event.key === "Escape") {
    event.preventDefault();
    handleClear();
    return;
  }
  if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End", "Enter", " "].includes(event.key))
    return;
  event.preventDefault();
  const current = activeIndex.value ?? 0;
  if (event.key === "Home") activeIndex.value = 0;
  else if (event.key === "End") activeIndex.value = samples.value.length - 1;
  else if (event.key === "Enter" || event.key === " ") {
    activeIndex.value = current;
    fixed.value = !fixed.value;
    const value = payload();
    if (value) emit("chart-point-click", value);
  } else
    activeIndex.value = Math.max(
      0,
      Math.min(samples.value.length - 1, current + (["ArrowRight", "ArrowUp"].includes(event.key) ? 1 : -1)),
    );
  publish();
};
watch(
  () => [
    props.elevationProfile,
    props.coordinateData,
    props.segmentStarts,
    props.expanded,
    props.elevationLoading,
    props.elevationError,
  ],
  () => handleClear(),
);
onBeforeUnmount(handleClear);
const recordedOpen = ref(false);
const recordedMode = ref("speed");
const availableSeries = computed(() =>
  (
    [
      { value: "speed", label: "Speed · km/h", key: "speed" },
      { value: "pace", label: "Pace · min/km", key: "pace" },
      { value: "pulse", label: "Heart rate · bpm", key: "heartRate" },
      { value: "temperature", label: "Temperature · °C", key: "temperature" },
    ] as const
  ).filter((series) =>
    props.recordedSeries?.[series.key]?.some((value) => typeof value === "number" && Number.isFinite(value)),
  ),
);
watch(
  availableSeries,
  (series) => {
    if (!series.some((item) => item.value === recordedMode.value))
      recordedMode.value = series[0]?.value ?? "speed";
  },
  { immediate: true },
);
</script>

<style scoped>
.summary {
  container: route-summary / inline-size;
}
.summary-row dd {
  white-space: nowrap;
}
.profile-toggle-short {
  display: none;
}
.readout > span:first-child {
  flex: 1;
  min-width: 0;
}
.profile-plot {
  height: 128px;
}
@media (min-width: 640px) {
  .profile-plot {
    height: 140px;
  }
}
@media (max-height: 520px) {
  .summary-row {
    min-height: 44px;
    padding-block: 0;
  }
  .summary-row dt,
  .summary-row dd {
    display: inline;
    font-size: 13px;
  }
  .summary-row dt {
    margin-inline-start: 4px;
  }
  .profile-body {
    padding-block: 1px 5px;
  }
  .readout {
    min-height: 28px;
  }
  .profile-plot {
    height: clamp(54px, calc(43dvh - 106px), 108px);
  }
  .readout button {
    min-height: 44px;
  }
}
@media (max-height: 520px) and (min-width: 560px) {
  .summary:has(.profile-body) {
    display: grid;
    grid-template-columns: 168px 1fr;
  }
  .summary:has(.profile-body) .summary-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    padding: 6px 12px 0;
  }
  .summary:has(.profile-body) dl {
    flex-direction: column;
    justify-content: center;
    gap: 4px;
  }
  .summary:has(.profile-body) dl div {
    display: flex;
    align-items: baseline;
    gap: 4px;
  }
  .summary:has(.profile-body) dl dt {
    font-size: 12px;
  }
  .summary:has(.profile-body) .summary-row button {
    padding: 0;
  }
  .profile-body {
    border: 0;
    border-left: 1px solid var(--color-line);
  }
  .readout {
    min-height: 38px;
  }
  .profile-plot {
    height: clamp(63px, calc(34dvh - 70px), 100px);
  }
}
@container route-summary (max-width: 600px) {
  .summary-row {
    gap: 4px;
    padding-inline: 8px;
  }
  .summary-row dl {
    flex-wrap: nowrap;
    column-gap: 8px;
  }
  .summary-row dd {
    font-size: 14px;
  }
  .summary-row button {
    padding-inline: 3px;
    gap: 3px;
  }
  @media (max-height: 520px) {
    .summary:not(:has(.profile-body)) .summary-row {
      min-height: 56px;
    }
    .summary:not(:has(.profile-body)) .summary-row dt,
    .summary:not(:has(.profile-body)) .summary-row dd {
      display: block;
      margin-inline-start: 0;
    }
  }
}
@container route-summary (max-width: 380px) {
  .summary-row button[aria-expanded="true"] .profile-toggle-label {
    display: none;
  }
  .summary-row button[aria-expanded="true"] .profile-toggle-short {
    display: inline;
  }
  @media (max-height: 650px) {
    .profile-plot {
      height: 80px;
    }
  }
}
@media (min-width: 560px) and (max-width: 759px) and (max-height: 340px) {
  .summary:has(.profile-body) {
    grid-template-columns: 200px 1fr;
  }
  .summary:has(.profile-body) .summary-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 44px;
    align-items: center;
    padding-block: 6px;
  }
  .summary-row button {
    flex-direction: column;
  }
  .summary-row button[aria-expanded="true"] .profile-toggle-label {
    display: none;
  }
  .summary-row button[aria-expanded="true"] .profile-toggle-short {
    display: inline;
  }
  .readout {
    min-height: 28px;
  }
  .profile-plot {
    height: 44px;
  }
}
</style>
