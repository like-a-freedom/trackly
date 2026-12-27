<template>
  <div class="app-container" @mousemove="handleCanvasMove">
    <TrackMap
      v-if="mapReadyToShow"
      key="home-map"
      :polylines="polylines"
      :tracks-error="tracksError"
      :map-panel-busy="!!mapPanel && mapPanel !== 'filters'"
      :tracks-loading="tracksLoading"
      @retry-tracks="retryTracks"
      :zoom="zoom"
      :center="center"
      :url="url"
      :attribution="attribution"
      :active-track-id="activeTrackId"
      :heatmap-points="heatmapPoints"
      :show-heatmap="showHeatmap"
      :selected-track-detail="null"
      :filters-open="mapPanel === 'filters'"
      :create-enabled="featureFlags.isEditorEnabled"
      @update:filters-open="handleFilterPanel"
      @open-upload="openUpload"
      @create-route="router.push({ name: 'TrackCreate' })"
      @map-ready="onMapReady"
      @update:center="handleCenterUpdate"
      @update:zoom="handleZoomUpdate"
      @viewport-start="onViewportStart"
      @update:bounds="onBoundsUpdate"
      @track-click="onTrackClick"
      @track-mouse-over="onTrackMouseOver"
      @track-mouse-move="onTrackMouseMove"
      @track-mouse-out="onTrackMouseOut"
      @open-search="openSearch"
      @filter-changed="onFilterChanged"
    >
      <TrackTooltip
        :visible="tooltip.visible && !!tooltip.data"
        :x="tooltip.x"
        :y="tooltip.y"
        :data="tooltip.data"
      />
      <Toast
        :message="toast.message"
        :type="toast.type"
        :duration="toast.duration"
      />
    </TrackMap>

    <!-- The create action shares the first row with search. -->
    <div class="map-controls-overlay" data-hint-placement="side" :data-compact-hints="mapPanel || undefined">
      <SearchButton data-hint-placement="corner" @open-search="openSearch" />
      <GeolocationButton @location-found="onLocationFound" />
      <MapZoomControl :map="mapInstance" />
      <button
        v-if="featureFlags.isEditorEnabled"
        class="create-track-btn map-tool"
        data-testid="map-create-route"
        data-hint-placement="below"
        type="button"
        v-tooltip="'Create route'"
        aria-label="Create route"
        @click="router.push({ name: 'TrackCreate' })"
      >
        <!-- A route between two endpoints, not a plus: a plus would read as
             "zoom in" next to the zoom control. Geometry matches the lucide
             "route" icon (ISC), already a project dependency, and is inlined
             to stay consistent with the hand-written SVGs used elsewhere. -->
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="6" cy="19" r="3" />
          <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
          <circle cx="18" cy="5" r="3" />
        </svg>
        <span>Create route</span>
      </button>
    </div>

      <div class="upload-form-container">
        <div
          class="collapsible-upload"
          :class="{ expanded: uploadFormExpanded }"
          @dragover.prevent="handleDragOver"
          @dragleave.prevent="handleDragLeave"
          @drop.prevent="handleDrop"
        >
          <!-- Collapsed state: a real button, so it opens the form with
               Enter or Space. The drag handlers sit on the wrapper because a
               <button> cannot reliably receive a drop in every browser. -->
          <button
            v-if="!uploadFormExpanded"
            class="upload-button-compact map-disclosure-button map-tool"
            :class="{ 'drag-active': dragActive }"
            type="button"
            :aria-expanded="uploadFormExpanded"
            aria-label="Upload track file"
            @click="toggleUploadForm"
          >
            <svg
              class="upload-icon"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                d="M14,2H6A2,2 0 0,0 4,4V20A2,2 0 0,0 6,22H18A2,2 0 0,0 20,20V8L14,2M18,20H6V4H13V9H18V20Z"
              />
              <path d="M12,11L16,15H13V19H11V15H8L12,11Z" />
            </svg>
            <span>Upload file</span>
          </button>

          <!-- Expanded state: full upload form -->
          <div v-if="uploadHasOpened" v-show="uploadFormExpanded" @keydown.esc.stop="toggleUploadForm" class="upload-form-expanded map-disclosure-panel ui-surface ui-reveal">
            <div class="upload-form-header map-panel-header">
              <span class="upload-form-title">Upload track</span>
              <button
                class="collapse-button map-disclosure-close ui-control"
                data-compact-hints
                data-hint-placement="before"
                v-tooltip="'Collapse'" aria-label="Collapse upload form"
                type="button"
                @click="toggleUploadForm"
              >
                <svg viewBox="0 0 24 24" fill="currentColor">
                  <path
                    d="M7.41,8.58L12,13.17L16.59,8.58L18,10L12,16L6,10L7.41,8.58Z"
                  />
                </svg>
              </button>
            </div>
            <UploadForm
              ref="uploadForm"
              :drag-active="dragActive"
              @upload="handleUpload"
              @uploaded="handleUploadCompleted"
              @update:drag-active="dragActive = $event"
            />
          </div>
        </div>
      </div>


    <!-- Auth button - positioned in bottom left -->
    <div v-if="featureFlags.isAuthEnabled" class="auth-button-overlay" :data-compact-hints="mapPanel || undefined">
      <LoginButton />
    </div>

    <TrackSearch
      :is-visible="searchVisible"
      @close="closeSearch"
      @track-selected="onTrackSelected"
    />
  </div>
</template>

<!-- eslint-disable vue/block-lang -->
<script setup lang="ts">
// @ts-nocheck - Complex Vue component instance types and Leaflet integration
import {
  ref,
  reactive,
  watch,
  shallowRef,
  computed,
  provide,
  onActivated,
  onDeactivated,
  onMounted,
  onBeforeUnmount,
  nextTick,
} from "vue";
import { onBeforeRouteLeave, useRouter } from "vue-router";
import TrackMap from "../components/TrackMap.vue";
import TrackTooltip from "../components/TrackTooltip.vue";
import UploadForm from "../components/UploadForm.vue";
import Toast from "../components/ToastNotification.vue";
import TrackSearch from "../components/TrackSearch.vue";
import SearchButton from "../components/SearchButton.vue";
import GeolocationButton from "../components/GeolocationButton.vue";
import MapZoomControl from "../components/MapZoomControl.vue";
import LoginButton from "../components/LoginButton.vue";
import { resetTracksCaches, useTracks } from "../composables/useTracks";
import { useToastStore } from "../stores/toast.js";
import { useSearchStore } from "../stores/search.js";
import { useMapUrlState } from "../composables/useMapUrlState";
import { useFeatureFlagsStore } from "../stores/featureFlags";
import { events } from "../events";
import {
  useAdvancedDebounce,
  useThrottle,
} from "../composables/useAdvancedDebounce";
import type { Bounds } from "../map/MapAdapter";

// Define component name for keep-alive
defineOptions({
  name: "HomeView",
});

const router = useRouter();

const url = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const attribution =
  '&copy; <a target="_blank" href="http://osm.org/copyright">OpenStreetMap</a> contributors';

// Load saved map position or use defaults
const savedPosition = loadMapPosition();
const defaultZoom = savedPosition?.zoom || 11;
const defaultCenter = savedPosition?.center || [56.04028, 37.83185];

// Initialize URL state management
const mapUrlState = useMapUrlState({
  initialZoom: defaultZoom,
  initialCenter: defaultCenter,
  debounceMs: 300,
});

// Initialize from URL parameters or fallback to saved/default values
const initialState = mapUrlState.initializeFromUrl();
const zoom = shallowRef(initialState.zoom);
const center = shallowRef(initialState.center);

const bounds = shallowRef(null);
const mapInstance = shallowRef(null);
let active = true;
let leaving = false;
let lastHomePath = "";

// Convert Leaflet LatLngBounds to domain Bounds for the useTracks API
function toBounds(latLngBounds: { getSouthWest: () => { lng: number; lat: number }; getNorthEast: () => { lng: number; lat: number } } | null): Bounds | null {
  if (!latLngBounds) return null;
  const sw = latLngBounds.getSouthWest();
  const ne = latLngBounds.getNorthEast();
  return { sw: [sw.lat, sw.lng], ne: [ne.lat, ne.lng] };
}
const dragActive = ref(false);
type MapPanel = 'filters' | 'upload' | 'search' | null;
function initialMapPanel(): MapPanel {
  try {
    const saved = localStorage.getItem('trackFiltersVueOpen');
    if (saved !== null) return saved === 'true' ? 'filters' : null;
  } catch { /* Storage is optional. */ }
  return window.matchMedia?.('(max-width: 640px)').matches ? null : 'filters';
}
const mapPanel = ref<MapPanel>(initialMapPanel());
const uploadHasOpened = ref(false);
const uploadForm = ref(null);
const uploadFormExpanded = computed({
  get: () => mapPanel.value === 'upload',
  set: (open: boolean) => { if (open) openUpload(); else if (mapPanel.value === 'upload') mapPanel.value = null; },
});
const {
  polylines,
  tracksError,
  tracksLoading,
  fetchTracksInBounds,
  fetchHeatmapInBounds,
  cancelViewportRequests,
  currentViewerIdentity,
  clearViewport,
  removeTrack,
  clearHeatmap,
  heatmapPoints,
  uploadTrack,
  error,
  updateTrackInPolylines,
} = useTracks();
const showHeatmap = ref(false);
// Keep track of the latest filter state coming from TrackMap/TrackFilterControl
const currentFilterState = ref(null);
const tooltip = reactive({ visible: false, x: 0, y: 0, data: null });
const toastStore = useToastStore();
const { showToast } = toastStore;
const toast = computed(() => ({
    message: toastStore.message,
    type: toastStore.type,
    duration: toastStore.duration
}) as { message: string; type: 'info' | 'success' | 'warning' | 'error'; duration: number });
const searchStore = useSearchStore();
const { clearSearchState } = searchStore;
const searchResults = computed(() => searchStore.searchResults);
const searchQuery = computed({
    get: () => searchStore.searchQuery,
    set: (val) => { searchStore.searchQuery = val; }
});
let returnToSearch = false;
const featureFlags = useFeatureFlagsStore();
const activeTrackId = ref(null);

// Search state
const searchVisible = computed(() => mapPanel.value === 'search');

// Map position persistence
const MAP_POSITION_STORAGE_KEY = "trackly_map_position";

function saveMapPosition(centerValue, zoomValue) {
  try {
    const position = {
      center: centerValue,
      zoom: zoomValue,
      timestamp: Date.now(),
    };
    localStorage.setItem(MAP_POSITION_STORAGE_KEY, JSON.stringify(position));
  } catch (error) {
    console.warn("[HomeView] Failed to save map position:", error);
  }
}

function loadMapPosition() {
  try {
    const stored = localStorage.getItem(MAP_POSITION_STORAGE_KEY);
    if (!stored) return null;

    const position = JSON.parse(stored);

    // Validate stored position
    if (
      !position ||
      !Array.isArray(position.center) ||
      position.center.length !== 2 ||
      typeof position.zoom !== "number" ||
      typeof position.center[0] !== "number" ||
      typeof position.center[1] !== "number" ||
      isNaN(position.center[0]) ||
      isNaN(position.center[1]) ||
      isNaN(position.zoom) ||
      position.center[0] === null ||
      position.center[1] === null ||
      position.zoom === null
    ) {
      return null;
    }

    return position;
  } catch (error) {
    console.warn("[HomeView] Failed to load map position:", error);
    return null;
  }
}

// Debounced and throttled functions for performance
const scheduleViewport = useAdvancedDebounce(() => loadViewport(), 500, { maxWait: 1000 });

const throttledTooltipUpdate = useThrottle((event) => {
  updateTooltipPosition(event);
}, 16); // ~60fps

// Debounced function to save map position
const debouncedSavePosition = useAdvancedDebounce(
  () => {
    saveMapPosition(center.value, zoom.value);
  },
  1000,
  { leading: false, trailing: true }
); // Save after 1 second of inactivity

// --- Map gating logic ---
function isValidLatLng(val) {
  return (
    Array.isArray(val) &&
    val.length === 2 &&
    typeof val[0] === "number" &&
    typeof val[1] === "number" &&
    !isNaN(val[0]) &&
    !isNaN(val[1])
  );
}
function isValidZoom(val) {
  return typeof val === "number" && !isNaN(val);
}
// Stable map render check - prevents excessive re-renders
const mapReadyToShow = computed(() => {
  return (
    isValidLatLng(center.value) &&
    isValidZoom(zoom.value) &&
    center.value.length === 2 &&
    typeof center.value[0] === "number" &&
    typeof center.value[1] === "number"
  );
});
// --- End gating logic ---

// Provide toast for child components
provide("toast", toast);

function suspendMap() {
  if (!active) return;
  active = false;
  scheduleViewport.cancel();
  mapUrlState.cancelPendingUpdate();
  debouncedSavePosition.cancel();
  cancelViewportRequests();
  hideTooltip();
  saveMapPosition(center.value, zoom.value);
}

// The route watcher runs only after a lazy destination finishes loading.
onBeforeRouteLeave(() => {
  leaving = true;
  mapUrlState.cancelPendingUpdate();
  // A moveend during lazy loading must not start another router.replace.
  const resume = () => {
    leaving = false;
    offNavigation();
    offError();
  };
  const offNavigation = router.afterEach(resume);
  const offError = router.onError(resume);
});

onDeactivated(suspendMap);
onActivated(async () => {
  const route = router.currentRoute.value;
  if (active || route.path !== '/') return;
  active = true;
  // A gesture just before navigation may be newer than the history entry.
  if (route.fullPath === lastHomePath) {
    // Leaflet may finish a flight while KeepAlive has the map off screen.
    const map = mapInstance.value;
    if (map) {
      const current = map.getCenter();
      center.value = [current.lat, current.lng];
      zoom.value = map.getZoom();
    }
    syncPosition();
  } else {
    applyUrlPosition();
  }
  if (returnToSearch && searchStore.hasSearchState) openSearch();
  returnToSearch = false;
  await nextTick();
  if (!active || !mapInstance.value) return;
  mapInstance.value.invalidateSize({ animate: false });
  bounds.value = mapInstance.value.getBounds();
  refreshTracks();
});

watch(error, (val) => {
  if (active && val && val !== tracksError.value) showToast(val, "error");
});

watch(() => router.currentRoute.value, (route, previous) => {
  if (previous.path === "/" && route.path !== "/") {
    lastHomePath = previous.fullPath;
    suspendMap();
  } else if (active && route.path === "/") {
    applyUrlPosition();
  }
});

function applyUrlPosition() {
  mapUrlState.cancelPendingUpdate();
  const state = mapUrlState.parseUrlParams();
  if (state.hasValidParams) handleUrlStateChange({ ...state, source: "url" });
}

watch(currentViewerIdentity, () => {
  clearViewport();
  returnToSearch = false;
  clearSearchState();
  refreshTracks();
});

function loadViewport(forceRefresh = false) {
  const area = toBounds(bounds.value);
  if (!active || !area) return;
  const options = { ...buildViewportOptions(), forceRefresh };
  fetchTracksInBounds(area, { ...options, mode: "overview" });
  if (showHeatmap.value) fetchHeatmapInBounds(area, options);
  else clearHeatmap();
}

function retryTracks() {
  scheduleViewport.cancel();
  loadViewport(true);
}

function onMapReady(e) {
  const map = e.target || e;
  mapInstance.value = map;
  if (!active) return;
  bounds.value = map.getBounds();
  scheduleViewport.cancel();
  loadViewport();
}

function onViewportStart() {
  if (!active) return;
  scheduleViewport.cancel();
  cancelViewportRequests();
  tracksLoading.value = true;
  hideTooltip();
}

function onBoundsUpdate(newBounds) {
  if (!active) return;
  bounds.value = newBounds;
  cancelViewportRequests();
  tracksLoading.value = true;
  hideTooltip();
  scheduleViewport();
}

function onFilterChanged(newFilterState) {
  currentFilterState.value = newFilterState;
  showHeatmap.value = !!newFilterState?.showHeatmap;
  hideTooltip();
  retryTracks();
}

function buildViewportOptions(filterState = currentFilterState.value) {
  if (!filterState) {
    return { zoom: zoom.value };
  }

  return {
    zoom: zoom.value,
    mine: !!filterState.myTracks,
    categories: filterState.categories,
    lengthRange: filterState.rangeFiltersActive?.length === false ? undefined : filterState.lengthRange,
    elevationGainRange: filterState.rangeFiltersActive?.elevation === false ? undefined : filterState.elevationGainRange,
    slopeRange: filterState.rangeFiltersActive?.slope === false ? undefined : filterState.slopeRange,
  };
}

async function onTrackClick(poly, event) {
  const id = poly.properties?.id;
  if (!id) return;
  if (event?.originalEvent?.ctrlKey || event?.originalEvent?.metaKey) {
    window.open(`/track/${id}`, '_blank', 'noopener');
    return;
  }
  // Clear search state when clicking track on map (not from search)
  clearSearchState();
  router.push(`/track/${id}`);
}

// Leaflet Canvas throttles hit tests for 32 ms without checking the final position.
// Repeat only the last canvas hit test, without bubbling another move through the map.
const checkFinalHover = useAdvancedDebounce((canvas: HTMLCanvasElement, clientX: number, clientY: number) => {
  if (active && document.elementFromPoint(clientX, clientY) === canvas) {
    canvas.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY }));
  }
}, 40);

function handleCanvasMove(event: MouseEvent) {
  if (tooltip.visible && !event.buttons && event.target instanceof HTMLCanvasElement) {
    checkFinalHover(event.target, event.clientX, event.clientY);
  }
}

function onTrackMouseOver(poly, event) {
  tooltip.data = poly.properties;
  updateTooltipPosition(event);
  tooltip.visible = true;
  activeTrackId.value = poly.properties && poly.properties.id;
}

function onTrackMouseMove(event) {
  throttledTooltipUpdate(event);
}

function onTrackMouseOut(event) {
  // Check if the mouse is moving to another interactive layer or outside the map
  const relatedTarget = event.originalEvent
    ? event.originalEvent.relatedTarget
    : event.relatedTarget;
  if (!relatedTarget || !relatedTarget.closest(".leaflet-interactive")) {
    hideTooltip();
  }
}

// Helper function to hide tooltip consistently
function hideTooltip() {
  checkFinalHover.cancel();
  throttledTooltipUpdate.cancel();
  tooltip.visible = false;
  tooltip.data = null;
  tooltip.x = 0;
  tooltip.y = 0;
  activeTrackId.value = null;
}

function updateTooltipPosition(event) {
  const { clientX, clientY } = event.originalEvent ?? event;
  tooltip.x = clientX;
  tooltip.y = clientY + 12;
}

function refreshTracks() {
  resetTracksCaches();
  hideTooltip();
  retryTracks();
}

async function handleUpload({ file, name, categories }) {
  try {
    await uploadTrack({ file, name, categories });
    showToast("Track uploaded successfully!", "success");
    refreshTracks();
  } catch (e) {
    showToast("Upload failed: " + e.message, "error");
  }
}

function handleUploadCompleted() {
  refreshTracks();
  // Do not collapse automatically - user decides
}

function openUpload() {
  uploadHasOpened.value = true;
  mapPanel.value = 'upload';
}

function handleFilterPanel(open: boolean) {
  mapPanel.value = open ? 'filters' : null;
}

async function toggleUploadForm() {
  if (!uploadFormExpanded.value) {
    openUpload();
    await nextTick();
    document.getElementById('track-upload')?.focus();
    return;
  }
  mapPanel.value = null;
  await nextTick();
  document.querySelector<HTMLElement>('.upload-button-compact')?.focus();
}

function handleDragOver(event) {
  event.preventDefault();
  dragActive.value = true;
  // The form is already expanded by default
}

function handleDragLeave(event) {
  event.preventDefault();
  dragActive.value = false;
}

async function handleDrop(event) {
  event.preventDefault();
  dragActive.value = false;
  if (!event.dataTransfer?.files?.length) return;
  openUpload();
  await nextTick();
  uploadForm.value?.handleDrop(event);
}

function syncPosition() {
  if (!leaving) mapUrlState.updateMapState(zoom.value, center.value);
  debouncedSavePosition();
}

function handleZoomUpdate(val) {
  if (!active || !isValidZoom(val) || val === zoom.value) return;
  zoom.value = val;
  syncPosition();
}

function handleCenterUpdate(val) {
  if (!active || !isValidLatLng(val)) return;
  if (val[0] === center.value[0] && val[1] === center.value[1]) return;
  center.value = val;
  syncPosition();
}

function onLocationFound({ latitude, longitude, error }) {
  if (error) {
    showToast(error, "error");
    return;
  }

  if (isValidLatLng([latitude, longitude])) {
    // Center map on user location
    if (!active) return;
    zoom.value = 15;
    center.value = [latitude, longitude];
    syncPosition();
    showToast("Location found", "success", 2000);
  }
}

// Search functions
function handleSearchShortcut(event: KeyboardEvent) {
  if (!active || leaving || searchVisible.value || event.defaultPrevented || event.isComposing
    || event.key !== '/' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target instanceof HTMLElement &&
    (event.target.isContentEditable || event.target.closest('input, textarea, select, [role="dialog"]'))) return;
  event.preventDefault();
  document.querySelector<HTMLButtonElement>('.search-button')?.focus({ preventScroll: true });
  openSearch();
}

function openSearch() {
  hideTooltip();
  mapPanel.value = 'search';
}

function closeSearch() {
  if (mapPanel.value === 'search') mapPanel.value = null;
  // Don't clear search state when manually closing search
}

async function onTrackSelected(track) {
  // Don't need to save search state here - it's already managed by TrackSearch component
  // The search state is already saved when search is performed

  // One-shot marker so the upcoming track view is attributed to search.
  // Consumed by fetchTrackDetail; a map click clears it via clearSearchState().
  returnToSearch = true;
  searchStore.markSelectedFromSearch(track.id);

  // Navigate to track detail route
  router.push(`/track/${track.id}`);
  closeSearch();
}

// A save can finish after the map has already been restored from history.
function handleTrackNameUpdated(event) {
  const { trackId, newName } = event || {};
  if (trackId && newName) {
    updateTrackInPolylines(trackId, { name: newName });
    refreshTracks();
  }
}

function handleTrackDescriptionUpdated(event) {
  const { trackId, newDescription } = event || {};
  if (trackId) {
    updateTrackInPolylines(trackId, { description: newDescription });
    refreshTracks();
  }
}

function handleTrackDeleted(event) {
  const id = event?.id;
  if (!id) return;
  removeTrack(id);
  refreshTracks();
}

// Save map position before page unload
function handleBeforeUnload() {
  // Use immediate save for page unload (no debouncing needed)
  saveMapPosition(center.value, zoom.value);
}

// Handle URL state changes from browser navigation or direct URL changes
function handleUrlStateChange(event) {
  const { zoom: newZoom, center: newCenter, source } = event;

  if (source === "url" && !mapUrlState.isUpdatingFromUrl.value) {
    // Update local state from URL change (browser back/forward, direct navigation)
    if (mapUrlState.isValidZoom(newZoom) && newZoom !== zoom.value) {
      zoom.value = newZoom;
    }

    if (
      mapUrlState.isValidLatLng(newCenter) &&
      (Math.abs(newCenter[0] - center.value[0]) > 0.000001 || Math.abs(newCenter[1] - center.value[1]) > 0.000001)
    ) {
      center.value = [...newCenter];
    }

    // Also save to localStorage for consistency (debounced)
    debouncedSavePosition();
  }
}

onMounted(() => {
  events.on("track-deleted", handleTrackDeleted);
  events.on("track-name-updated", handleTrackNameUpdated);
  events.on("track-categories-updated", refreshTracks);
  events.on("track-description-updated", handleTrackDescriptionUpdated);
  window.addEventListener("beforeunload", handleBeforeUnload);
  window.addEventListener("keydown", handleSearchShortcut);
});

onBeforeUnmount(() => {
  events.off("track-deleted", handleTrackDeleted);
  events.off("track-name-updated", handleTrackNameUpdated);
  events.off("track-categories-updated", refreshTracks);
  events.off("track-description-updated", handleTrackDescriptionUpdated);
  window.removeEventListener("beforeunload", handleBeforeUnload);
  window.removeEventListener("keydown", handleSearchShortcut);
  suspendMap();
  clearViewport();
});
</script>

<style>
/* Hide Leaflet Ukraine flag */
.leaflet-control-attribution .leaflet-attribution-flag {
  display: none !important;
}

/* Additional selectors to ensure flag is hidden */
.leaflet-attribution-flag,
.leaflet-control-attribution a[href*="ukraine"],
.leaflet-control-attribution img[alt*="ukraine"],
.leaflet-control-attribution img[src*="ukraine"] {
  display: none !important;
}

.app-container {
  position: relative;
  height: 100dvh;
  width: 100%;
  isolation: isolate;
}

.map-controls-overlay {
  position: fixed;
  inset-block-start: var(--map-top);
  inset-inline-start: var(--map-left);
  z-index: 1200;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
}
.map-controls-overlay > button { pointer-events: auto; }
.create-track-btn { position: absolute; inset-block-start: 0; inset-inline-start: calc(100% + 8px); }
.auth-button-overlay, .upload-form-container {
  position: fixed;
  inset-block-end: var(--map-bottom);
  z-index: 1200;
}
.auth-button-overlay { inset-inline-start: var(--map-left); }
.upload-form-container { inset-inline-end: var(--map-right); z-index: 1301; }
.collapsible-upload { display: flex; }
.collapsible-upload.expanded { margin-block-end: var(--map-step); }
@media (min-width: 900px) {
  .collapsible-upload.expanded { margin-block-end: 0; }
}
.upload-button-compact.drag-active { background: var(--color-soft); border-color: var(--color-action); }
@media (max-height: 360px) {
  .upload-form-expanded { scroll-padding-block-start: 16px; }
}
</style>
