<template>
  <div class="track-editor-view relative flex h-dvh min-h-0 flex-col overflow-hidden bg-canvas text-ink">
    <TrackEditorTopBar
      :inert="editor.loading?.value"
      :load-failed="editor.loadFailed?.value"
      :track-name="editor.trackName.value"
      :total-points="editor.totalPoints.value"
      :suggested-track-name="editor.suggestedTrackName?.value"
      :save-reason="saveReason"
      :can-save="editor.canSave.value && !pendingPoints.length && !preparingEdit"
      :can-undo="editor.canUndo.value || !!pendingPoints.length"
      :can-redo="editor.canRedo.value"
      @undo="handleUndo"
      @redo="editor.handleRedo"
      @edit-details="handleEditDetails"
      @shortcuts="shortcuts?.open()"
      @open-tools="handleOpenTools"
      :saving="editor.saving.value"
      :is-dirty="editor.isDirty.value"
      :saved-track-id="editor.savedTrackId.value"
      :routing-mode="editor.routing.mode.value"
      :snap-to-road-mode="editor.snapToRoadMode.value"
      :show-distance-markers="showDistanceMarkers"
      :graph-error="editor.routing.graphError.value"
      :point-error="routeError"
      :graph-coverage="roadCoverage"
      @save="handleSave"
      @export="handleExport"
      @set-snap-to-road-mode="editor.setSnapToRoadMode"
      @toggle-distance-markers="showDistanceMarkers = !showDistanceMarkers"
      @reload-graph="handleReloadGraph"
      @switch-to-manual="handleSwitchToManual"
    />

    <section
      :inert="editor.loading?.value"
      :aria-busy="editor.loading?.value"
      class="editor-map-stage relative flex min-h-0 flex-1"
      data-testid="editor-map-stage"
    >
      <div v-if="panel" ref="panelElement" class="editor-panel" data-testid="editor-left-panel">
        <TrackEditorLeftPanel
          :active-tab="panel"
          :can-duplicate="!!editor.savedTrackId.value && !editor.isDirty.value && !editor.draftConflict?.value"
          :name-placeholder="
            trackId || editor.savedTrackId.value ? '' : editor.suggestedTrackName?.value || 'Based on distance'
          "
          @change-tab="handlePanel"
          @close="handlePanel('')"
          :track-name="editor.trackName.value"
          :track-description="editor.trackDescription.value"
          :track-categories="editor.trackCategories.value"
          :total-points="editor.totalPoints.value"
          :total-distance-km="editor.totalDistanceKm.value"
          :estimated-time-minutes="editor.estimatedTimeMinutes.value"
          :segment-stats="editor.segmentStats.value"
          :active-segment-index="editor.activeSegmentIndex.value"
          :highlighted-segment-index="highlightedSegmentIndex"
          :pois="editor.pois.value"
          :fragment-info="fragmentInfo ?? undefined"
          :optimizer-target-ratio="editor.optimizerTargetRatio.value"
          :optimizer-preview="editor.optimizerPreview.value ?? undefined"
          :optimizer-stats="editor.optimizerStats.value ?? undefined"
          :optimizer-loading="editor.optimizerLoading.value"
          :optimizer-error="editor.optimizerError.value ?? undefined"
          @update:track-name="editor.trackName.value = $event"
          @update:track-description="editor.trackDescription.value = $event"
          @update:track-categories="editor.trackCategories.value = $event"
          @update-segment-name="editor.setSegmentName"
          @update-segment-color="editor.setSegmentColor"
          @update:optimizer-target-ratio="editor.setOptimizerTargetRatio"
          @add-segment="handleAddSegment"
          @delete-segment="editor.deleteSegment"
          @reverse-segment="editor.reverseSegment"
          @set-active-segment="editor.setActiveSegment"
          @join-segments="handleJoinSegments"
          @new-track-from-segment="handleNewTrackFromSegment"
          @clear-fragment="editor.clearFragmentSelection"
          @delete-fragment-connect="handleDeleteFragmentConnect"
          @delete-fragment-split="handleDeleteFragmentSplit"
          @reverse-fragment="handleReverseFragment"
          @reroute-fragment="handleRerouteFragment"
          @close-loop="handleCloseLoop"
          @close-loop-same-way="handleCloseLoopSameWay"
          @close-loop-different-route="handleCloseLoopDifferentRoute"
          @export-fragment="handleExportFragment"
          @reverse-track="handleReverseTrack"
          @duplicate-track="handleDuplicateTrack"
          @preview-optimization="editor.previewOptimization"
          @apply-optimization="handleApplyOptimization"
          @clear-optimization="editor.clearOptimizationPreview"
          @download-optimization="editor.downloadOptimizationPreview"
          @hover-segment="(i) => (highlightedSegmentIndex = i)"
          @leave-segment="() => (highlightedSegmentIndex = undefined)"
        >
          <template #context>
            <p v-if="editor.segmentStats.value.length > 1" class="mt-0 text-sm font-semibold">
              Segment {{ editor.activeSegmentIndex.value + 1 }} of {{ editor.segmentStats.value.length }}
            </p>
            <TrackEditorPointControls
              :key="editor.activeSegmentIndex.value"
              :selected-point-index="selectedPoint?.segIndex === editor.activeSegmentIndex.value ? selectedPoint.pointIndex : undefined"
              :can-reroute="canReroute"
              :routing-profile="editor.routing.profile.value"
              @reorder="handleReorder"
              @reroute="handleReroute"
              :points="editor.segments.value[editor.activeSegmentIndex.value]?.points || []"
              :anchors="editor.segments.value[editor.activeSegmentIndex.value]?.waypoints || []"
              @add="handleAddWaypoint"
              @focus="handlePointFocus"
              @promote="editor.promoteToWaypoint(editor.activeSegmentIndex.value, $event)"
              @move="(index, lat, lon) => handleMoveWaypoint(editor.activeSegmentIndex.value, index, lat, lon)"
              @delete="handleDeleteWaypoint(editor.activeSegmentIndex.value, $event)"
              @fragment="handleSelectFragmentPoint(editor.activeSegmentIndex.value, $event)"
            />
            <TrackEditorInspectorPois
              :pois="editor.pois.value"
              @delete-poi="handleDeletePoi"
              @update-poi="handleUpdatePoi"
            />
          </template>
        </TrackEditorLeftPanel>
      </div>
      <div class="editor-canvas relative flex min-h-0 min-w-0 flex-1 flex-col">
        <section
          class="editor-map-region relative isolate min-h-0 flex-1"
          data-testid="editor-map-region"
          aria-label="Route map"
        >
          <TrackEditorMap
            ref="editorMap"
            :inert="editor.loadFailed?.value"
            :segments="editor.segments.value"
            :active-segment-index="editor.activeSegmentIndex.value"
            :editor-mode="editor.editorMode.value"
            :total-points="editor.totalPoints.value"
            :pois="editor.pois.value"
            :poi-mode="poiMode"
            :routing-mode="editor.routing.mode.value"
            :snap-to-road-mode="editor.snapToRoadMode.value"
            :snap-to-point="editor.routing.snapToPoint"
            :fragment-selection="editor.fragmentSelection.value"
            :optimizer-preview-segments="editor.optimizerPreview.value?.segments || []"
            :hover-marker="chartHoverMarker ?? undefined"
            :focus-marker="keyboardFocusMarker ?? undefined"
            :highlighted-segment-index="highlightedSegmentIndex"
            :show-distance-markers="showDistanceMarkers"
            :estimated-time-minutes="editor.estimatedTimeMinutes.value"
            @add-waypoint="handleAddWaypoint"
            @trace-stroke="editor.appendTrace"
            :viewport="editor.viewport?.value ?? undefined"
            @viewport-change="editor.setViewport"
            @move-waypoint="handleMoveWaypoint"
            @delete-waypoint="handleDeleteWaypoint"
            @insert-waypoint="handleInsertWaypoint"
            @cut-segment="handleCutSegment"
            @select-fragment-point="handleSelectFragmentPoint"
            @split-segment="editor.splitSegment"
            @set-active-segment="editor.setActiveSegment"
            @promote-to-waypoint="editor.promoteToWaypoint"
            @add-poi="handleAddPoi"
            @delete-poi="handleDeletePoi"
            @new-track-from-segment="handleNewTrackFromSegment"
            @focus-waypoint="handleFocusWaypoint"
            @hover-segment="(i) => (highlightedSegmentIndex = i)"
            @leave-segment="() => (highlightedSegmentIndex = undefined)"
            @reverse-segment="handleReverseSegmentMap"
            @join-segments-visual="handleJoinSegments"
            @shortcut-between-points="handleShortcutBetweenPoints"
          />

          <div
            class="editor-overlay-layer pointer-events-none absolute inset-0 flex items-end justify-center"
            data-testid="editor-overlay-layer"
          >
            <TrackEditorLeftRail
              v-if="!editor.loadFailed?.value"
              data-testid="editor-left-rail"
              :mode="editor.editorMode.value"
              :panel="panel"
              :poi-mode="poiMode"
              :routing-mode="editor.routing.mode.value"
              :routing-profile="editor.routing.profile.value"
              :follow-activity="editor.followActivity?.value"
              :graph-coverage="roadCoverage"
              @set-tool="handleTool"
              @set-routing-profile="editor.setRoutingProfile"
              @toggle-poi-mode="handlePoiMode"
              @open-panel="handleToolPanel"
            />
            <div v-if="!editor.loadFailed?.value" class="map-navigation editor-surface pointer-events-auto absolute right-3 grid overflow-hidden">
              <button class="editor-control" title="Zoom in" aria-label="Zoom in" @click="editorMap?.zoomIn()">
                <Plus :size="19" />
              </button>
              <button class="editor-control" title="Zoom out" aria-label="Zoom out" @click="editorMap?.zoomOut()">
                <Minus :size="19" />
              </button>
              <button
                class="editor-control"
                title="Fit route"
                aria-label="Fit route"
                :disabled="!editor.totalPoints.value"
                @click="editorMap?.fitBounds()"
              >
                <Scan :size="18" />
              </button>
            </div>
            <ErrorNotice
              v-if="trackId && editor.loadFailed?.value"
              class="editor-surface pointer-events-auto mx-3 max-w-sm flex-col self-center p-4 text-center text-sm text-ink"
            >
              <p class="m-0 text-pretty" data-testid="top-alert-error">{{ editor.error.value }}</p>
              <template #actions>
                <button class="ui-primary" @click="handleLoadTrack(trackId)">Retry loading track</button>
              </template>
            </ErrorNotice>
            <div v-else class="map-notices absolute flex flex-col items-center gap-1 text-center">
              <Toast :message="toastStore.message" :type="toastStore.type" :duration="toastStore.duration" @close="toastStore.message = ''" />
              <div v-if="editor.loading?.value" class="editor-surface px-3 py-2 text-sm" role="status">
                Loading track…
              </div>
              <ErrorNotice
                v-if="routeError && !editor.routing.graphError.value"
                class="editor-surface pointer-events-auto flex flex-wrap items-center justify-center px-3 text-sm"
                data-testid="route-unavailable"
              >
                {{ routeError }}
                <template #actions>
                  <button class="editor-control px-2 text-action" @click="handleSwitchToManual">
                    Draw straight
                  </button>
                  <button class="editor-control" aria-label="Dismiss routing message" @click="routeError = ''">
                    <X :size="16" />
                  </button>
                </template>
              </ErrorNotice>
              <TrackEditorTopAlertStrip
                :dirty="editor.isDirty.value"
                :hint="drawingHint"
                :show-draft-banner="showDraftBanner && !editor.draftConflict?.value && editor.hasDraft.value"
                :error="showSaveFailure ? null : editor.error.value"
                :total-points="editor.totalPoints.value"
                @restore-draft="handleRestoreDraft"
                @delete-draft="handleDeleteDraft"
              />
            </div>
          </div>
        </section>
        <div v-if="!editor.loadFailed?.value" class="editor-profile shrink-0" :class="{ 'is-expanded': profileExpanded, 'panel-open': panel }">
          <p v-if="editor.loading?.value" class="m-0 flex min-h-14 items-center px-4 text-sm text-muted" data-testid="editor-profile">
            Loading route…
          </p>
          <TrackEditorProfile
            v-else
            :expanded="profileExpanded"
            @update:expanded="handleProfileExpanded"
            :elevation-profile="editor.elevationProfile.value"
            :elevation-stats="editor.elevationStats.value"
            :coordinate-data="editor.coordinateData.value"
            :segment-starts="segmentStarts"
            :total-distance-km="editor.totalDistanceKm.value"
            :estimated-time-minutes="editor.estimatedTimeMinutes.value"
            :elevation-loading="editor.elevationLoading.value"
            :elevation-error="editor.elevationError.value"
            :recorded-series="editor.recordedSeries?.value"
            @chart-point-hover="handleElevationPointHover"
            @chart-point-click="handleElevationPointClick"
            @chart-point-leave="handleElevationPointLeave"
          />
        </div>
      </div>
    </section>
    <ErrorNotice
      v-if="showSaveFailure"
      class="flex max-h-[36dvh] shrink-0 items-start gap-2 overflow-auto bg-surface px-3 text-sm text-ink"
    >
      <details class="min-w-0 flex-1">
        <summary class="box-border min-h-11 cursor-pointer py-3 font-medium">Save incomplete</summary>
        <p class="m-0 break-words pb-3">{{ editor.error.value }}</p>
        <details v-if="editor.saveDiagnostic?.value" class="pb-2">
          <summary class="min-h-11 cursor-pointer py-3 text-action">Technical details</summary>
          <p class="m-0 break-words">{{ editor.saveDiagnostic.value }}</p>
        </details>
      </details>
      <template #actions>
        <button ref="retrySaveButton" class="editor-control shrink-0 px-2 text-action" :disabled="!!saveReason" @click="handleSave">
          Retry save
        </button>
      </template>
    </ErrorNotice>
    <details v-if="editor.recordedTrack?.value" class="gps-recording shrink-0 bg-blue-50 px-4 text-sm text-ink">
      <summary class="box-border min-h-11 cursor-pointer py-3">GPS recording · route edits save a copy</summary>
      <p class="m-0 pb-3">Editing details keeps the original measurements.</p>
    </details>
    <ErrorNotice v-if="editor.draftStorageError?.value" class="bg-surface px-4 py-2">
      {{ editor.draftStorageError.value }}
    </ErrorNotice>
    <div v-if="editor.draftConflict?.value" class="bg-amber-50 px-4 py-2 text-sm" role="alert">
      {{ editor.hasDraft.value ? "This draft changed in another tab." : "The other tab removed this draft." }}
      Automatic backup is paused.
      <button v-if="editor.hasDraft.value" class="min-h-11 border-0 bg-transparent px-3 text-action" @click="handleRestoreDraft">
        Use other tab's draft
      </button>
      <button class="min-h-11 border-0 bg-transparent px-3 text-action" @click="showDraftBanner = false; editor.keepLocalDraft()">
        Keep this tab's work
      </button>
    </div>

    <TrackEditorShortcuts ref="shortcuts" />
  </div>
</template>

<script setup lang="ts">
import ErrorNotice from "../components/ErrorNotice.vue";
import { validateTrackName } from '@/domain/trackMetadata';
import { editorMapCenter } from "@/utils/mapConstants";
import type { LatLngTuple, Poi } from "@/types";
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from "vue";
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { useConfirm } from "../composables/useConfirm";
import { useTrackEditor } from "../composables/useTrackEditor";
import { useToastStore } from "../stores/toast.js";
import TrackEditorShortcuts from "../components/editor/TrackEditorShortcuts.vue";
import TrackEditorMap from "../components/TrackEditorMap.vue";
import TrackEditorPointControls from "../components/editor/TrackEditorPointControls.vue";
import TrackEditorLeftPanel from "../components/editor/TrackEditorLeftPanel.vue";
import TrackEditorInspectorPois from "../components/editor/TrackEditorInspectorPois.vue";
import TrackEditorProfile from "../components/editor/TrackEditorProfile.vue";
import { Minus, Plus, Scan, X } from "lucide-vue-next";
import TrackEditorTopBar from "../components/editor/TrackEditorTopBar.vue";
import TrackEditorTopAlertStrip from "../components/editor/TrackEditorTopAlertStrip.vue";
import TrackEditorLeftRail from "../components/editor/TrackEditorLeftRail.vue";
import Toast from "../components/ToastNotification.vue";

const route = useRoute();
const router = useRouter();
const toastStore = useToastStore();
const { showToast } = toastStore;

// Determine if editing existing track
const trackId = computed(() => typeof route.params.id === "string" ? route.params.id : null);
const shortcuts = ref<InstanceType<typeof TrackEditorShortcuts>>();
const panel = ref("");
const profileExpanded = ref(false);
const editor = useTrackEditor({ trackId: trackId.value });
const { showConfirm } = useConfirm();
async function confirmEditorLeave() {
  if (editor.saving.value) {
    showToast("Wait for the current save to finish.", "info");
    return false;
  }
  if (!editor.isDirty.value) return true;
  editor.flushDraft?.();
  return showConfirm({
    title: "Leave editor?",
    message:
      editor.draftStorageError?.value || editor.draftRecoveryPending?.value || editor.draftConflict?.value
        ? "Your changes are not backed up on this device. Leaving may lose them."
        : "Your changes are not saved to the track. A local draft is kept on this device.",
    confirmText: "Leave editor",
    cancelText: "Keep editing",
  });
}
onBeforeRouteLeave(confirmEditorLeave);
onBeforeRouteUpdate(confirmEditorLeave);

const editorMap = ref<InstanceType<typeof TrackEditorMap>>();
const showDraftBanner = ref(false);
const poiMode = ref(false);
interface ProfileSelection {
  coordinateIndex?: number | null;
  index?: number;
  isFixed?: boolean;
  latlng?: LatLngTuple | null;
  distanceKm?: number;
  elevation?: number;
}
const chartHoverMarker = ref<ProfileSelection | null>(null);
const isChartPointFixed = ref(false);
const selectedPoint = ref<{segIndex:number; pointIndex:number} | null>(null);
const selectedPointIndex = computed(() => selectedPoint.value &&
  findGlobalIndexBySegment(selectedPoint.value.segIndex, selectedPoint.value.pointIndex));
const keyboardFocusMarker = ref<{latlng: LatLngTuple} | null>(null);
const highlightedSegmentIndex = ref<number>();
const showDistanceMarkers = ref(false);

const fragmentInfo = computed(() => {
  const selection = editor.fragmentSelection.value || {};
  if (
    selection.segIndex === null ||
    selection.segIndex === undefined ||
    selection.startIdx === null ||
    selection.startIdx === undefined
  ) {
    return null;
  }

  const hasEnd = selection.endIdx !== null && selection.endIdx !== undefined;
  const low = hasEnd ? Math.min(selection.startIdx, selection.endIdx ?? selection.startIdx) : selection.startIdx;
  const high = hasEnd ? Math.max(selection.startIdx, selection.endIdx ?? selection.startIdx) : selection.startIdx;

  return {
    segIndex: selection.segIndex,
    startIdx: low,
    endIdx: hasEnd ? high : null,
    complete: hasEnd,
    points: hasEnd ? high - low + 1 : 1,
  };
});

// ── Handlers ──────────────────────────────────────────
const activeSegment = computed(() => editor.segments.value[editor.activeSegmentIndex.value]);
const segmentStarts = computed(() => {
  const starts = [];
  let index = 0;
  for (const segment of editor.segments.value) {
    if (segment.points.length) starts.push(index);
    index += segment.points.length;
  }
  return starts;
});
const roadCoverage = computed(() => editor.routing.graphCoverage?.value?.name ??
  (editor.routing.onDemand?.value ? "On demand" : ""));
const canReroute = computed(() => editor.routing.mode.value === "auto" &&
  !editor.routing.graphLoading.value && (editor.routing.graphReady.value || !!editor.routing.onDemand?.value));
const preparingEdit = ref(false);
const pendingPoints = ref<[number,number,boolean][]>([]);
const routeError = ref("");
const saveReason = computed(() => {
  const nameError = validateTrackName(editor.trackName.value);
  if (nameError) return nameError;
  if (pendingPoints.value.length || preparingEdit.value) return "Waiting for road routing";
  if (editor.loading?.value) return "Loading track…";
  if (editor.loadFailed?.value) return "Reload the track before saving";
  if (editor.canSave.value) return "";
  if (editor.totalPoints.value === 0) return "Add two points to save";
  if (editor.totalPoints.value === 1) return "Add one more point to save";
  if (editor.segments.value.some((s) => s.points.length === 1)) return "Each segment needs two points";
  if (!editor.trackName.value.trim() && (trackId.value || editor.savedTrackId.value))
    return "Add a track name in Details";
  if (editor.draftConflict?.value) return "Resolve the draft conflict";
  return "Check track details";
});
watch(saveReason, (_, previous) => {
  if (previous && toastStore.message === previous) toastStore.message = "";
});
const drawingHint = computed(() => {
  if (routeError.value || editor.loading?.value || editor.error.value) return "";
  if (poiMode.value) return "Select a point on the map to add a place";
  if (editor.editorMode.value === "view") return "View only · select Auto or Straight to draw";
  if (editor.editorMode.value === "trace") return "Drag on the map to trace a line";
  if (editor.editorMode.value === "fragment")
    return fragmentInfo.value?.complete ? "Open Tools to edit this section" : "Choose two points on the route";
  if (editor.routing.mode.value === "auto") {
    if (editor.routing.graphError.value) return "";
    if (editor.routing.graphLoading.value) {
      const progress = editor.routing.graphProgress?.value;
      if (editor.routing.onDemand?.value && progress && progress < 100) return `Preparing roads… ${progress}%`;
      return pendingPoints.value.length ? "Calculating route…" : "Loading roads…";
    }
  }
  return editor.totalPoints.value >= 2 ? saveReason.value : "";
});
const panelElement = ref<HTMLElement>();
let panelTrigger: HTMLElement | null = null;
function handlePanel(next: string, trigger?: HTMLElement | null) {
  if (next && (trigger || !panel.value)) {
    const source = trigger ?? document.activeElement;
    if (source instanceof HTMLElement && !panelElement.value?.contains(source)) panelTrigger = source;
  }
  panel.value = next;
  if (next && window.innerWidth < 760) handleProfileExpanded(false);
  if (!next) {
    const source = panelTrigger;
    panelTrigger = null;
    nextTick(() => source?.isConnected && source.focus({preventScroll:true}));
    return;
  }
  nextTick(() => {
    const section = panelElement.value;
    if (!section || panel.value !== next) return;
    const target = next === "description" ? "#track-name" : "button[aria-pressed=true]";
    section.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
  });
}
function handleOpenTools() {
  handlePanel("review", document.querySelector('[data-testid="top-bar-overflow-toggle"]'));
}
function handleEditDetails() {
  handlePanel("description", document.querySelector('[data-testid="edit-track-details"]'));
}
function handleToolPanel(next: string, fromShortcut = false) {
  const active = document.activeElement;
  const trigger = fromShortcut && active instanceof HTMLElement && active !== document.body
    ? active
    : document.querySelector<HTMLElement>(next === "route" ? '[data-testid="route-points"]' : '.toolbelt [aria-label="Details"]');
  handlePanel(panel.value === next ? "" : next, trigger);
}
function handleProfileExpanded(value: boolean) {
  profileExpanded.value = value;
  if (!value) handleElevationPointLeave();
  if (value && window.innerWidth < 760 && panel.value) {
    panelTrigger = null;
    handlePanel("");
  }
}
function handleResize() {
  if (window.innerWidth < 760 && panel.value && profileExpanded.value) handleProfileExpanded(false);
}
function handleTool(tool: string) {
  poiMode.value = false;
  if (tool === "straight") {
    editor.routing.setMode("manual");
    editor.setMode("edit");
  } else if (tool === "edit" || tool === "fragment" || tool === "routing" || tool === "view" || tool === "trace") editor.setMode(tool);
}
function handlePoiMode() {
  poiMode.value = !poiMode.value;
  if (poiMode.value) editor.setMode("edit");
}
function handlePointFocus(index: number) {
  const global = findGlobalIndexBySegment(editor.activeSegmentIndex.value, index);
  if (global !== null) setKeyboardFocusByIndex(global);
}
// Keep the geometry transaction synchronous. Only fetch the roads needed by
// the changed legs, and discard the edit if the user moved on in the meantime.
async function roadsForEdit(segIndex: number, points: LatLngTuple[]) {
  if (editor.routing.mode.value !== "auto" || points.length < 2) return true;
  if (editor.routing.graphLoading.value || pendingPoints.value.length) {
    showToast("Wait for roads to load.", "info");
    return false;
  }
  routeError.value = "";
  const task = editor.routing.prepareRoads?.(points);
  if (!task) return true;
  preparingEdit.value = true;
  const seg = editor.segments.value[segIndex];
  let stale = false;
  const stop = watch([editor.activeSegmentIndex, editor.routing.mode, editor.routing.profile,
    editor.editorMode, () => editor.segments.value[segIndex], () => seg.points, () => seg.points.length,
    () => seg.waypoints, () => seg.waypoints.length], () => { stale = true; }, {flush:"sync"});
  try {
    await task;
    if (stale || !preparingEdit.value) return false;
    if (editor.routing.areaError.value) routeError.value = editor.routing.areaError.value;
    return !editor.routing.areaError.value && editor.routing.graphReady.value;
  } finally {
    stop();
    preparingEdit.value = false;
  }
}

function adjacentRoads(segIndex: number, index: number, replacement?: LatLngTuple, insert = false) {
  const seg = editor.segments.value[segIndex];
  const next = seg.waypoints.find(i => i > index);
  let prev: number | undefined;
  for (const i of seg.waypoints) {
    if (i > index || (!insert && i === index)) break;
    prev = i;
  }
  if (!insert && !seg.waypoints.includes(index)) return [];
  return [...(prev === undefined ? [] : [seg.points[prev]]), ...(replacement ? [replacement] : []),
    ...(next === undefined ? [] : [seg.points[next]])];
}

async function handleReorder(index: number, direction: -1 | 1) {
  const position = activeSegment.value.waypoints.indexOf(index);
  const start = Math.min(position, position + direction);
  const seg = activeSegment.value;
  if (position < 0 || start < 0 || start + 1 >= seg.waypoints.length) return;
  const order = seg.waypoints.slice();
  [order[start], order[start + 1]] = [order[start + 1], order[start]];
  if (!await roadsForEdit(editor.activeSegmentIndex.value,
    order.slice(Math.max(0, start - 1), start + 3).map(i => seg.points[i]))) return;
  if (editor.reorderWaypoint(editor.activeSegmentIndex.value, index, direction)) {
    const next = activeSegment.value.waypoints[position + direction];
    if (next !== undefined) handlePointFocus(next);
  } else {
    showToast("Cannot connect these points. Try Straight or move them closer to a road.", "warning");
  }
}
async function handleReroute() {
  if ((activeSegment.value?.waypoints.length ?? 0) < 2) return showToast("Add two route points first.", "info");
  if (!canReroute.value)
    return showToast("Select Auto and wait for roads to load.", "info");
  const index = editor.activeSegmentIndex.value;
  const profile = editor.routing.profile.value;
  if (
    !(await showConfirm({
      title: "Recalculate this segment?",
      message:
        "Follow " +
        profile +
        " routes between the current points. This replaces the existing line and can be undone.",
      confirmText: "Recalculate",
      cancelText: "Keep line",
    }))
  )
    return;
  if (editor.routing.profile.value !== profile || index !== editor.activeSegmentIndex.value) return;
  const seg = activeSegment.value;
  if (!await roadsForEdit(index, seg.waypoints.map(i => seg.points[i]))) return;
  if (!editor.rerouteSegment(index))
    showToast("Could not connect all points. The existing line is unchanged.", "warning");
}
function handleUndo() {
  if (!discardPendingPoint()) editor.handleUndo();
}
function discardPendingPoint() {
  if (!pendingPoints.value.length) return false;
  pendingPoints.value.pop();
  if (!pendingPoints.value.length) editor.routing.cancelArea?.();
  return true;
}
// Keep fast clicks while a road pack is downloading. They belong to this exact
// mode, profile and endpoint, never to a later segment or a restored draft.
watch(
  [
    editor.routing.profile,
    editor.routing.mode,
    editor.editorMode,
    editor.activeSegmentIndex,
    () => activeSegment.value?.points.at(-1),
    poiMode,
  ],
  () => {
    editor.routing.cancelArea?.();
    pendingPoints.value = [];
    routeError.value = "";
    if (toastStore.message === "New segment") toastStore.message = "";
  },
  { flush: "sync" },
);
watch(
  [editor.routing.graphReady, editor.routing.graphLoading, editor.routing.graphError],
  ([ready, loading, error]) => {
    if (!pendingPoints.value.length || loading) return;
    const queue = pendingPoints.value;
    pendingPoints.value = [];
    if (editor.routing.areaError?.value) {
      routeError.value = editor.routing.areaError.value;
      return;
    }
    if ((!ready && !editor.routing.onDemand?.value) || error) {
      if (error) routeError.value = queue.length > 1 ? "Points not added." : "Point not added.";
      return;
    }
    for (const [lat, lng, straight] of queue) {
      if (!handleAddWaypoint(lat, lng, straight)) break;
    }
  },
);
function handleAddWaypoint(lat: number, lng: number, straight = false) {
  if (preparingEdit.value || editor.loading?.value || editor.loadFailed?.value) return false;
  if (
    activeSegment.value?.points.length &&
    (!straight || pendingPoints.value.length) &&
    editor.routing.mode.value === "auto"
  ) {
    const last = activeSegment.value.points.at(-1)!;
    if (!straight && !editor.routing.graphLoading.value) {
      routeError.value = "";
      editor.routing.prepareRoads?.([last, [lat, lng]]);
    }
    if (editor.routing.graphLoading.value) {
      pendingPoints.value.push([lat, lng, straight]);
      return true;
    }
    if (editor.routing.graphError.value) {
      routeError.value = "Point not added.";
      return false;
    }
  }
  routeError.value = "";
  const added = editor.addWaypoint(lat, lng, {
    straight,
    onRoutingNotAvailable: (message) => {
      routeError.value = message;
    },
  });
  if (!added && editor.totalPoints.value >= 100_000) showToast("Point limit reached (100,000)", "error");
  return added;
}

async function handleMoveWaypoint(segIndex: number, pointIndex: number, lat: number, lng: number) {
  if (!await roadsForEdit(segIndex, adjacentRoads(segIndex, pointIndex, [lat, lng]))) return;
  const position = editor.segments.value[segIndex]?.waypoints.indexOf(pointIndex);
  const ok = editor.moveWaypoint(segIndex, pointIndex, lat, lng, {
    onRoutingNotAvailable: (msg) => showToast(msg, "warning", 5000),
  });
  if (ok) {
    handleFocusWaypoint(segIndex, editor.segments.value[segIndex]?.waypoints[position] ?? pointIndex);
  } else {
    showToast("Route not found. Add intermediate points or switch to manual mode.", "warning", 5000);
  }
}

async function handleDeleteWaypoint(segIndex: number, pointIndex: number) {
  if (!await roadsForEdit(segIndex, adjacentRoads(segIndex, pointIndex))) return;
  const ok = editor.deleteWaypoint(segIndex, pointIndex, {
    onRoutingNotAvailable: (msg) => showToast(msg, "warning", 5000),
  });
  if (ok) {
    selectedPoint.value = null;
    keyboardFocusMarker.value = null;
  } else {
    showToast("Unable to delete this point in the segment.", "warning", 4000);
  }
}

async function handleInsertWaypoint(segIndex: number, afterIndex: number, lat: number, lng: number) {
  if (!await roadsForEdit(segIndex, adjacentRoads(segIndex, afterIndex, [lat, lng], true))) return;
  const ok = editor.insertWaypoint(segIndex, afterIndex, lat, lng, {
    onRoutingNotAvailable: (msg) => showToast(msg, "warning", 5000),
  });
  if (!ok) {
    showToast("Route not found. Add intermediate points or switch to manual mode.", "warning", 5000);
  }
}

async function handleCutSegment(segIndex: number, afterIndex: number, lat: number, lng: number) {
  if (!await roadsForEdit(segIndex, adjacentRoads(segIndex, afterIndex, [lat, lng], true))) return;
  const ok = editor.cutSegmentAt(segIndex, afterIndex, lat, lng, {
    onRoutingNotAvailable: (msg) => showToast(msg, "warning", 5000),
  });
  if (!ok) {
    showToast("Unable to cut segment at this point.", "warning", 4000);
  } else {
    showToast("Segment cut created.", "success");
  }
}

function handleReloadGraph() {
  routeError.value = "";
  editor.routing.ensureGraphLoaded();
}

function handleSwitchToManual() {
  handleTool("straight");
}

const lastSaveError = ref<string | null>(null);
const retrySaveButton = ref<HTMLButtonElement>();
const showSaveFailure = computed(() => !!editor.error.value && editor.error.value === lastSaveError.value);

async function handleSave() {
  if (editor.saving.value) return;
  if (saveReason.value) return showToast(saveReason.value, "info");
  const saveTrigger = document.activeElement;
  lastSaveError.value = null;
  const id = await editor.saveTrack();
  if (!id) {
    lastSaveError.value = editor.error.value;
    await nextTick();
    if (document.activeElement === saveTrigger || document.activeElement === document.body)
      retrySaveButton.value?.focus({ preventScroll: true });
    return;
  }
  if (editor.isDirty.value || editor.draftConflict?.value) {
    showToast("Earlier version saved. Save again to include your latest changes.", "info");
    return;
  }
  showToast("Track saved", "success");
  router.push({ name: "Track", params: { id } });
}

async function handleRestoreDraft() {
  if (editor.saving.value) return showToast("Wait for the current save to finish.", "info");
  if (
    editor.isDirty.value &&
    !(await showConfirm({
      title: "Replace current changes?",
      message: "Restoring the draft will replace your work in this tab.",
      confirmText: "Restore draft",
      cancelText: "Keep working",
    }))
  )
    return;
  const ok = editor.restoreDraft();
  if (ok) {
    showDraftBanner.value = false;
    showToast("Draft restored", "success");
  } else {
    showToast("Failed to restore draft", "error");
  }
}

async function handleDeleteDraft() {
  if (
    !(await showConfirm({
      title: "Discard saved draft?",
      message: "The previous local draft will be removed. Your open route will stay here.",
      confirmText: "Discard draft",
      cancelText: "Keep draft",
    }))
  )
    return;
  if (!editor.deleteDraft()) return;
  showDraftBanner.value = false;
  showToast("Draft deleted", "info");
}

async function handleAddPoi(lat: number, lng: number) {
  const name = window.prompt("POI name (optional):");
  if (name === null) return;
  const result = await editor.addPoi(lat, lng, name || "");
  if (!result?.ok) return;
  showToast("POI added", "success");
  if (result.warning) {
    showToast(result.warning, "warning", 5000);
  }
}

async function handleUpdatePoi(poiIndex: number, updates: Partial<Poi>) {
  const result = await editor.updatePoi(poiIndex, updates);
  if (result?.ok) {
    showToast("POI updated", "success");
  } else {
    showToast(result?.error || "Unable to update POI", "error", 5000);
  }
}

async function handleDeletePoi(poiIndex: number) {
  const result = await editor.deletePoi(poiIndex);
  if (result?.ok) {
    showToast("POI deleted", "success");
  } else {
    showToast(result?.error || "Unable to delete POI", "error", 5000);
  }
}

function handleAddSegment() {
  if (editor.addSegment() < 0) return showToast("Segment limit reached. Join or remove a segment first.", "warning");
  handleTool("edit");
  showToast("New segment", "info");
}

function handleJoinSegments(first?: number, second?: number) {
  const segments = editor.segments.value;
  const segCount = segments.length;
  if (segCount < 2) {
    showToast("You need at least 2 segments to merge", "warning");
    return;
  }
  const start = first ?? Math.min(editor.activeSegmentIndex.value, segCount - 2);
  const end = second ?? start + 1;
  const a = Math.min(start, end);
  const b = Math.max(start, end);
  if (b !== a + 1 || !segments[a] || !segments[b]) {
    showToast("Choose two adjacent segments to merge.", "warning");
    return;
  }
  if (!segments[a].points.length && !segments[b].points.length) {
    showToast("Add a point to either segment before merging.", "warning");
    return;
  }
  if (!editor.joinSegments(a, b)) return;
  showToast("Segments merged", "success");
}

function handleReverseSegmentMap(segIndex: number) {
  editor.reverseSegment(segIndex);
  showToast("Segment reversed", "success");
}

function handleShortcutBetweenPoints(segIdx: number, fromIdx: number, toIdx: number) {
  const ok = editor.shortcutBetweenPoints(segIdx, fromIdx, toIdx);
  if (ok) {
    showToast("Shortcut applied", "success");
  } else {
    showToast("Cannot apply shortcut here", "warning");
  }
}

function handleSelectFragmentPoint(segIdx: number, pointIdx: number) {
  if (editor.editorMode.value !== "fragment") return;
  editor.setFragmentPoint(segIdx, pointIdx);
}

function handleDeleteFragmentConnect() {
  const range = editor.getFragmentRange();
  if (!range) return;
  const ok = editor.deleteFragmentConnect(range.segIndex, range.startIdx, range.endIdx);
  if (!ok) {
    showToast("Select a fragment with at least 3 points.", "warning");
  } else {
    showToast("Fragment removed and connected.", "success");
  }
}

function handleDeleteFragmentSplit() {
  const range = editor.getFragmentRange();
  if (!range) return;
  const ok = editor.deleteFragmentSplit(range.segIndex, range.startIdx, range.endIdx);
  if (!ok) {
    showToast("Fragment split requires at least two valid parts.", "warning");
  } else {
    showToast("Fragment removed and split into two segments.", "success");
  }
}

function handleReverseFragment() {
  const range = editor.getFragmentRange();
  if (!range) return;
  const ok = editor.reverseFragment(range.segIndex, range.startIdx, range.endIdx);
  if (!ok) {
    showToast("Select a fragment with at least 2 points.", "warning");
  } else {
    showToast("Fragment reversed.", "success");
    editor.clearFragmentSelection();
  }
}

async function handleRerouteFragment() {
  const range = editor.getFragmentRange();
  if (!range) return;
  const points = editor.segments.value[range.segIndex].points;
  if (!await roadsForEdit(range.segIndex, [points[range.startIdx], points[range.endIdx]])) return;
  const ok = editor.rerouteFragment(range.segIndex, range.startIdx, range.endIdx, {
    onRoutingNotAvailable: (msg) => showToast(msg, "warning", 5000),
  });
  if (!ok) {
    showToast("Unable to reroute fragment.", "warning");
  } else {
    showToast("Fragment rerouted.", "success");
  }
}

function handleCloseLoop() {
  const ok = editor.closeLoop();
  if (!ok) {
    showToast("Loop requires at least 3 points and a gap from the start.", "warning");
  } else {
    showToast("Loop closed.", "success");
  }
}

function handleCloseLoopSameWay() {
  const ok = editor.closeLoopSameWay();
  if (!ok) {
    showToast("Requires at least 2 points and a gap from the start.", "warning");
  } else {
    showToast("Return path added (same way).", "success");
  }
}

async function handleCloseLoopDifferentRoute() {
  const points = activeSegment.value.points;
  if (points.length < 2 || !await roadsForEdit(editor.activeSegmentIndex.value, [points[0], points.at(-1)!])) return;
  const ok = editor.closeLoopDifferentRoute({
    onRoutingNotAvailable: () => showToast("Routing data not loaded yet — try again.", "warning"),
  });
  if (!ok) {
    showToast("Could not find a return route. Try manually or use 'Same way back'.", "warning");
  } else {
    showToast("Return path added via different route.", "success");
  }
}

function handleExportFragment() {
  const ok = editor.exportFragment();
  if (!ok) {
    showToast("Select a fragment with at least 2 points first.", "warning");
  } else {
    showToast("Fragment exported as GPX.", "success");
  }
}

function handleReverseTrack() {
  const ok = editor.reverseTrack();
  if (!ok) {
    showToast("Track reverse requires at least 2 points.", "warning");
  } else {
    showToast("Track reversed.", "success");
  }
}

async function handleDuplicateTrack() {
  if (editor.isDirty.value) {
    showToast("Save your changes before making a copy.", "warning");
    return;
  }
  const result = await editor.duplicateTrack();
  if (!result?.ok) {
    showToast(result?.error || "Unable to duplicate track", "error", 5000);
    return;
  }
  showToast("Track duplicated", "success");
  router.push({ name: "Track", params: { id: result.id } });
}

let segmentTrackPending = false;
async function handleNewTrackFromSegment(segIndex: number) {
  if (segmentTrackPending) return;
  const segment = editor.segmentStats.value[segIndex];
  if (!segment || segment.pointCount < 2) return;
  segmentTrackPending = true;
  try {
    const confirmed = await showConfirm({
      title: "Create a public track?",
      items: [`Segment ${segIndex + 1} · ${segment.displayName}`],
      message: "Anyone will be able to view the new track. It will include this segment and the current description and categories. The original track stays unchanged.",
      confirmText: "Create public track",
    });
    if (!confirmed) return;
    const result = await editor.createTrackFromSegment(segIndex);
    if (!result?.ok) {
      showToast(result?.error || "Unable to create track", "error", 5000);
      return;
    }
    showToast("New track created from segment", "success");
    router.push({ name: "Track", params: { id: result.id } });
  } finally {
    segmentTrackPending = false;
  }
}

function handleApplyOptimization() {
  const ok = editor.applyOptimizationPreview();
  if (!ok) {
    showToast("Optimization preview is not ready.", "warning");
  } else {
    showToast("Optimization applied.", "success");
  }
}

async function handleExport(format: string) {
  if (editor.isDirty.value) {
    showToast("Save your changes before exporting this track.", "warning");
    return;
  }
  if (format !== "gpx" && format !== "kml" && format !== "geojson") return;
  try {
    const exported = await editor.exportTrack(format);
    showToast(
      exported ? `Export ${format.toUpperCase()} started` : "Export failed. Please retry.",
      exported ? "success" : "error",
    );
  } catch {
    showToast("Export error", "error");
  }
}

// ── Elevation chart interactions ─────────────────────────
function getChartIndex(payload: ProfileSelection) {
  if (!payload) return null;
  return payload.coordinateIndex ?? payload.index ?? null;
}

function findSegmentPointByIndex(globalIndex: number | null) {
  if (globalIndex === null || globalIndex === undefined) return null;
  let offset = 0;
  for (let segIndex = 0; segIndex < editor.segments.value.length; segIndex++) {
    const seg = editor.segments.value[segIndex];
    if (globalIndex < offset + seg.points.length) {
      return { segIndex, pointIndex: globalIndex - offset };
    }
    offset += seg.points.length;
  }
  return null;
}

function findGlobalIndexBySegment(segIndex: number, pointIndex: number) {
  if (segIndex < 0 || pointIndex < 0) return null;
  let offset = 0;
  for (let i = 0; i < editor.segments.value.length; i++) {
    const seg = editor.segments.value[i];
    if (i === segIndex) {
      if (pointIndex >= seg.points.length) return null;
      return offset + pointIndex;
    }
    offset += seg.points.length;
  }
  return null;
}

function resolveLatLngForIndex(globalIndex: number | null) {
  if (globalIndex === null || globalIndex === undefined) return null;
  return editor.coordinateData.value?.[globalIndex] || null;
}

function setKeyboardFocusByIndex(globalIndex: number | null, { pan = true } = {}) {
  const latlng = resolveLatLngForIndex(globalIndex);
  if (!latlng) return false;
  const point = findSegmentPointByIndex(globalIndex);
  if (!point) return false;
  selectedPoint.value = point;
  if (point.segIndex !== editor.activeSegmentIndex.value) editor.setActiveSegment(point.segIndex);
  keyboardFocusMarker.value = { latlng };
  if (pan) {
    editorMap.value?.panTo(latlng);
  }
  return true;
}

function handleFocusWaypoint(segIndex: number, pointIndex: number) {
  const globalIndex = findGlobalIndexBySegment(segIndex, pointIndex);
  if (globalIndex === null) return;
  setKeyboardFocusByIndex(globalIndex, { pan: false });
}

function handleElevationPointHover(payload: ProfileSelection) {
  if (isChartPointFixed.value && !payload?.isFixed) return;
  const idx = getChartIndex(payload);
  const latlng = payload?.latlng || resolveLatLngForIndex(idx);
  if (!latlng) return;
  chartHoverMarker.value = {
    latlng,
    distanceKm: payload?.distanceKm,
    elevation: payload?.elevation,
  };
}

function handleElevationPointLeave() {
  isChartPointFixed.value = false;
  chartHoverMarker.value = null;
}

function handleElevationPointClick(payload: ProfileSelection) {
  isChartPointFixed.value = !!payload?.isFixed;
  if (!payload?.isFixed) {
    chartHoverMarker.value = null;
    return;
  }

  handleElevationPointHover({ ...payload, isFixed: true });

  const idx = getChartIndex(payload);
  selectedPoint.value = findSegmentPointByIndex(idx);
  if (selectedPoint.value && selectedPoint.value.segIndex !== editor.activeSegmentIndex.value) {
    editor.setActiveSegment(selectedPoint.value.segIndex);
  }
  keyboardFocusMarker.value = null;
  const segmentPoint = editor.editorMode.value === "fragment" ? findSegmentPointByIndex(idx) : null;
  if (segmentPoint) {
    editor.setFragmentPoint(segmentPoint.segIndex, segmentPoint.pointIndex);
  }

  const latlng = payload?.latlng || resolveLatLngForIndex(idx);
  if (latlng) {
    editorMap.value?.panTo(latlng);
  }
}

// ── Keyboard shortcuts ──────────────────────────────────
const profileKeys = ["category", "hiking", "walking", "running", "cycling", "mtb", "driving"];
const shortcutsByKey: Record<string, () => void> = {
  a: () => handleTool("routing"),
  d: () => handleTool("straight"),
  f: () => handleTool("fragment"),
  t: () => handleTool("trace"),
  v: () => handleTool("view"),
  p: handlePoiMode,
  r: handleReroute,
  n: handleAddSegment,
  l: () => handleToolPanel("route", true),
  i: () => handleToolPanel("description", true),
  e: () => handleProfileExpanded(!profileExpanded.value),
  f1: () => handleTool("view"),
  f2: () => handleTool("edit"),
  f3: () => handleTool("fragment"),
  f4: () => handleTool("routing"),
  delete: deleteEnd,
  backspace: deleteEnd,
  home: () => editorMap.value?.fitBounds(),
  "+": () => editorMap.value?.zoomIn(),
  "=": () => editorMap.value?.zoomIn(),
  "-": () => editorMap.value?.zoomOut(),
  arrowright: () => navigatePoint(1),
  arrowleft: () => navigatePoint(-1),
};
function deleteEnd() {
  if (!discardPendingPoint()) editor.deleteLastPoint();
}
function navigatePoint(direction: -1 | 1) {
  const count = editor.coordinateData.value?.length || 0;
  if (!count) return;
  const from = selectedPointIndex.value ?? (direction > 0 ? -1 : count);
  setKeyboardFocusByIndex(Math.min(count - 1, Math.max(0, from + direction)));
}
function handleEscape() {
  if (routeError.value) routeError.value = "";
  else if (panel.value) handlePanel("");
  else if (profileExpanded.value) handleProfileExpanded(false);
  else if (poiMode.value) poiMode.value = false;
  else if (editor.editorMode.value !== "edit") editor.setMode("edit");
  else keyboardFocusMarker.value = null;
}
function onKeyDown(e: KeyboardEvent) {
  const target = e.target instanceof HTMLElement ? e.target : null;
  if (
    editor.loading?.value ||
    editor.loadFailed?.value ||
    e.defaultPrevented ||
    e.isComposing ||
    e.altKey ||
    document.querySelector("dialog[open], [role=dialog][aria-modal=true]")
  )
    return;
  const key = /^(Key[A-Z]|Digit[0-9])$/.test(e.code) ? e.code.slice(-1).toLowerCase() : e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  if (mod && key === "s") {
    e.preventDefault();
    if (!e.repeat) handleSave();
    return;
  }
  if (key === "escape") return handleEscape();
  if (
    target?.isContentEditable ||
    target?.closest?.('input,textarea,select,[role="slider"],[role="textbox"],[role="dialog"]')
  )
    return;
  if (e.repeat && !["arrowright", "arrowleft", "=", "+", "-"].includes(key)) return;
  let action;
  if (mod) {
    if (key === "z" && !e.shiftKey) action = handleUndo;
    else if (key === "y" || (key === "z" && e.shiftKey)) action = editor.handleRedo;
    else if (key === "e") action = () => handleExport("gpx");
    else if (key === "j") action = handleJoinSegments;
  } else if (key === "?" || (e.shiftKey && e.code === "Slash")) {
    action = () => shortcuts.value?.open();
  } else if (e.shiftKey && key !== "+") return;
  else if (/^[0-6]$/.test(key)) action = () => editor.setRoutingProfile(profileKeys[Number(key)]);
  else if (key === "enter" && editor.editorMode.value === "fragment" && !target?.closest?.("button,a,summary")) {
    const point = findSegmentPointByIndex(selectedPointIndex.value);
    if (point) action = () => editor.setFragmentPoint(point.segIndex, point.pointIndex);
  } else action = shortcutsByKey[key];
  if (!action) return;
  e.preventDefault();
  action();
}

function checkBrowserSupport() {
  const hasFetch = typeof fetch === "function";
  const hasWasm = typeof WebAssembly !== "undefined";
  const hasURL = typeof URL !== "undefined";
  const hasPromise = typeof Promise !== "undefined";

  if (!hasFetch || !hasWasm || !hasURL || !hasPromise) {
    showToast(
      "Your browser is not supported. Please use a recent version of Chrome, Firefox, Safari, or Edge.",
      "error",
      8000,
    );
  }
}

// ── Lifecycle ───────────────────────────────────────────
onMounted(async () => {
  document.addEventListener("keydown", onKeyDown);
  window.addEventListener("resize", handleResize);

  checkBrowserSupport();

  editor.routing.initialize(editorMapCenter());

  if (trackId.value) {
    await handleLoadTrack(trackId.value);
  } else {
    showDraftBanner.value = editor.hasDraft.value;
  }
});

async function handleLoadTrack(id: string) {
  await editor.loadTrack(id);
  if (editor.error.value) return;
  if (!editor.isOwner.value) {
    showToast("You do not have permission to edit this track.", "error");
    router.replace({ name: "Track", params: { id: trackId.value } });
    return;
  }
  showDraftBanner.value = editor.hasDraft.value;
  // Fit map after load
  await nextTick();
  if (!editor.isDirty.value) editorMap.value?.fitBounds();
}

onBeforeUnmount(() => {
  preparingEdit.value = false;
  editor.routing.cancelArea?.();
  document.removeEventListener("keydown", onKeyDown);
  window.removeEventListener("resize", handleResize);
});
</script>

<style scoped>
.editor-canvas {
  container: editor-canvas / inline-size;
}
.editor-map-region {
  container: map-region / size;
}
.editor-panel {
  width: clamp(318px, 26vw, 374px);
  padding-top: 76px;
  background: white;
  border-right: 1px solid var(--color-line);
  z-index: 1;
}
.editor-overlay-layer {
  z-index: 650;
  padding-bottom: 22px;
}
.map-navigation {
  top: 50%;
  transform: translateY(-50%);
}
.map-navigation button + button {
  border-top: 1px solid var(--color-line);
  border-radius: 0;
}
.map-notices {
  top: 78px;
  inset-inline: 12px;
  max-height: 50%;
  overflow-y: auto;
}
.map-notices :deep(.toast) {
  position: static;
  transform: none;
  max-width: 100%;
  pointer-events: auto;
}
.editor-profile {
  max-height: 47dvh;
  overflow-y: auto;
  background: white;
}
.track-editor-view:has(.routing-alert) .editor-panel {
  padding-top: 0;
}
@media (min-width: 760px) {
  .track-editor-view:has(.routing-alert) .map-notices {
    top: 10px;
  }
}
@container editor-canvas (min-width:1060px) {
  .editor-profile:not(.is-expanded) {
    position: absolute;
    left: 12px;
    bottom: 22px;
    width: min(516px, calc(100% - 600px));
    border-radius: 12px;
    box-shadow:
      0 1px 3px #162b4814,
      0 4px 14px #162b4814;
  }
  .editor-profile:not(.is-expanded) :deep(.summary-row),
  .editor-profile:not(.is-expanded) :deep(dl) {
    column-gap: 16px;
  }
  .editor-map-region:has(+ .editor-profile:not(.is-expanded)) .editor-overlay-layer {
    justify-content: flex-end;
    padding-right: 12px;
  }
}
@container editor-canvas (max-width:1059px) {
  .editor-profile:not(.is-expanded) :deep(dl) {
    justify-content: space-around;
  }
}
@media (max-width: 759px) {
  .editor-map-stage {
    flex-direction: column-reverse;
  }
  .editor-panel {
    width: 100%;
    height: min(50dvh, 460px);
    max-height: calc(100% - 220px);
    padding-top: 0;
    border-top: 1px solid var(--color-line);
    border-right: none;
  }
  .editor-profile.panel-open {
    display: none;
  }
  .map-notices {
    top: 70px;
    inset-inline: 6px;
  }
  .map-navigation {
    top: 48%;
  }
  .editor-overlay-layer {
    padding-bottom: 20px;
  }
  .editor-profile {
    padding-bottom: env(safe-area-inset-bottom);
  }
}
@media (max-height: 520px) {
  .editor-profile {
    max-height: 43dvh;
  }
  .map-notices {
    top: 64px;
  }
  .map-navigation {
    right: 6px;
    top: 48%;
  }
  .editor-panel {
    padding-top: 70px;
  }
}
@media (max-width: 559px) and (max-height: 520px) {
  .editor-panel {
    padding-top: 0;
    flex: 1;
    min-height: 0;
    max-height: none;
  }
  .editor-panel + .editor-canvas {
    display: none;
  }
}
@media (min-width: 560px) and (max-width: 759px) and (max-height: 520px) {
  .editor-map-stage {
    flex-direction: row;
  }
  .editor-panel {
    height: 100%;
    max-height: none;
    width: clamp(264px, 46%, 310px);
    padding-top: 0;
  }
  .editor-profile:not(.is-expanded) :deep(section > div:first-child) {
    min-height: 44px;
    padding-block: 0;
  }
}
@container map-region (height < 295px) {
  .map-navigation {
    top: 50%;
    right: 10px;
  }
  .map-navigation button:not(:last-child) {
    display: none;
  }
  .map-notices {
    top: 67px;
    max-height: 38%;
  }
}
@container map-region (height < 195px) {
  .map-navigation {
    top: calc(50% - 8px);
    right: 5px;
  }
  .editor-overlay-layer {
    padding-bottom: 18px;
  }
}
@media (min-width: 560px) and (max-height: 520px) {
  .gps-recording[open] {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
    align-items: center;
    column-gap: 12px;
  }
  .gps-recording[open] > summary {
    padding-block: 8px;
    line-height: 16px;
  }
  .gps-recording > p {
    padding-block: 8px;
    font-size: 12px;
    line-height: 16px;
  }
  @container map-region (height < 195px) {
    .map-navigation {
      top: auto;
      bottom: 18px;
      right: 12px;
      transform: none;
    }
    .editor-overlay-layer {
      justify-content: flex-start;
      padding-inline: 12px 76px;
    }
  }
  @container map-region (height < 195px) and (width <= 400px) {
    .map-navigation {
      top: 12px;
      bottom: auto;
    }
    .editor-overlay-layer {
      justify-content: center;
      padding-inline: 12px;
    }
  }
}
</style>
