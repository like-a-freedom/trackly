<template>
  <div class="app-container">
    <TrackMap
      v-if="mapReadyToShow"
      key="home-map"
      :polylines="polylines"
      :tracks-error="tracksError"
      :tracks-loading="tracksLoading"
      @retry-tracks="retryTracks"
      :zoom="zoom"
      :center="center"
      :marker-lat-lng="markerLatLng"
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
    <div class="map-controls-overlay" data-hint-placement="side">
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
            v-tooltip="'Upload track file'"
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
          <div v-if="uploadHasOpened" v-show="uploadFormExpanded" class="upload-form-expanded map-disclosure-panel ui-surface ui-reveal">
            <div class="upload-form-header map-panel-header">
              <span class="upload-form-title">Upload track</span>
              <button
                class="collapse-button map-disclosure-close ui-control"
                v-tooltip="'Collapse upload form'" :aria-label="'Collapse upload form'"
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
    <div v-if="featureFlags.isAuthEnabled" class="auth-button-overlay">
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
import { useRouter } from "vue-router";
import TrackMap from "../components/TrackMap.vue";
import TrackTooltip from "../components/TrackTooltip.vue";
import UploadForm from "../components/UploadForm.vue";
import Toast from "../components/ToastNotification.vue";
import TrackSearch from "../components/TrackSearch.vue";
import SearchButton from "../components/SearchButton.vue";
import GeolocationButton from "../components/GeolocationButton.vue";
import MapZoomControl from "../components/MapZoomControl.vue";
import LoginButton from "../components/LoginButton.vue";
import { useTracks } from "../composables/useTracks";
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

// Flags to prevent reactive cycles during programmatic updates
const isUpdatingProgrammatically = ref(false);
const isUpdatingFromUrl = ref(false);
const lastUserZoom = ref(null);
const lastUserCenter = ref(null);

const pendingZoomRestore = ref(null);
const markerLatLng = ref(center.value);
const bounds = ref(null);
const mapInstance = ref(null); // Store map instance for invalidateSize on activation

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
const hasSearchState = () => searchStore.hasSearchState;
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
// Increased debounce to 500ms to reduce multiple requests as recommended in optimization spec
const debouncedFetchTracks = useAdvancedDebounce(
  (bounds, filterState) => {
    hideTooltip();
    // Pass current zoom level for backend optimization
    fetchTracksInBounds(bounds, buildTrackOptions(filterState));
  },
  500,
  { leading: false, trailing: true, maxWait: 1000 }
);

const debouncedFetchHeatmap = useAdvancedDebounce(
  (bounds, filterState) => {
    if (!showHeatmap.value) return;
    fetchHeatmapInBounds(bounds, buildHeatmapOptions(filterState));
  },
  500,
  { leading: false, trailing: true, maxWait: 1000 }
);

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

// Clear tooltip state when component is activated (returning from keep-alive)
onActivated(() => {
  // Clear any lingering tooltip state
  hideTooltip();

  // Invalidate map size to fix rendering issues after navigation
  if (mapInstance.value) {
    nextTick(() => {
      mapInstance.value.invalidateSize({ animate: false });
    });
  }

  // Check if we need to restore search state (returning from track details)
  if (hasSearchState()) {
    openSearch();
  }
});

// Clear tooltip state when component is deactivated (going to keep-alive)
onDeactivated(() => {
  // Clear tooltip state to prevent it from appearing when returning
  hideTooltip();
  // Save current map position when component is deactivated (debounced)
  debouncedSavePosition();
});

watch(error, (val) => {
  if (val) showToast(val, "error");
});

// Clear tooltip when navigating away from this route
watch(
  () => router.currentRoute.value.path,
  (newPath) => {
    if (newPath !== "/") {
      // Clear tooltip when leaving home page
      hideTooltip();
      // Save current map position when leaving home page (debounced)
      debouncedSavePosition();
    }
  }
);

// Watch for URL parameter changes to update map state without causing flicker
watch(
  () => router.currentRoute.value.query,
  (newQuery, oldQuery) => {
    // Only process URL changes if they're different and not from our own updates
    if (!isUpdatingProgrammatically.value && !isUpdatingFromUrl.value) {
      const urlState = mapUrlState.parseUrlParams();

      // Only update if there are meaningful changes to prevent oscillation
      const zoomChanged =
        urlState.zoom && Math.abs(urlState.zoom - zoom.value) > 0.1;
      const centerChanged =
        urlState.center &&
        (Math.abs(urlState.center[0] - center.value[0]) > 0.0001 ||
          Math.abs(urlState.center[1] - center.value[1]) > 0.0001);

      if (urlState.hasValidParams && (zoomChanged || centerChanged)) {
        updateMapStateProgrammatically(urlState.zoom, urlState.center);
      }
    }
  },
  { deep: true }
);

function retryTracks() {
  const area = toBounds(bounds.value);
  if (area) fetchTracksInBounds(area, { ...buildTrackOptions(), forceRefresh: true });
}

function onMapReady(e) {
  const map = e.target || e;
  mapInstance.value = map; // Save map instance for later use
  bounds.value = map.getBounds();
  const domainBounds = toBounds(bounds.value);
  if (domainBounds) fetchTracksInBounds(domainBounds, buildTrackOptions());
  if (showHeatmap.value) {
    fetchHeatmapInBounds(toBounds(bounds.value), buildHeatmapOptions());
  }
}

function onBoundsUpdate(newBounds) {
  // Skip bounds updates during programmatic changes to prevent excessive API calls
  if (isUpdatingProgrammatically.value) {
    return;
  }

  // Update bounds immediately for visual responsiveness
  bounds.value = newBounds;

  // Use debounced function for API calls
  debouncedFetchTracks(toBounds(newBounds), currentFilterState.value);
  debouncedFetchHeatmap(toBounds(newBounds), currentFilterState.value);
}

// Called when filters change in TrackMap/TrackFilterControl (bubbled up)
function onFilterChanged(newFilterState) {
  currentFilterState.value = newFilterState;
  showHeatmap.value = !!newFilterState?.showHeatmap;
  // Immediately refresh tracks to reflect server-side filters like "My tracks"
  const domainBounds = toBounds(bounds.value);
  if (domainBounds) {
    fetchTracksInBounds(domainBounds, {
      ...buildTrackOptions(newFilterState),
      forceRefresh: true,
    });
    if (showHeatmap.value) {
      fetchHeatmapInBounds(domainBounds, {
        ...buildHeatmapOptions(newFilterState),
        forceRefresh: true,
      });
    } else {
      clearHeatmap();
    }
  }
}

function buildTrackOptions(filterState = currentFilterState.value) {
  if (!filterState) {
    return { zoom: zoom.value, mode: "overview" };
  }

  return {
    zoom: zoom.value,
    mode: "overview",
    mine: !!filterState.myTracks,
    categories: filterState.categories,
    lengthRange: filterState.rangeFiltersActive?.length === false ? undefined : filterState.lengthRange,
    elevationGainRange: filterState.rangeFiltersActive?.elevation === false ? undefined : filterState.elevationGainRange,
    slopeRange: filterState.rangeFiltersActive?.slope === false ? undefined : filterState.slopeRange,
  };
}

function buildHeatmapOptions(filterState = currentFilterState.value) {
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
  // Clear search state when clicking track on map (not from search)
  clearSearchState();

  // Navigate to track detail route instead of opening details here
  const id = poly.properties && poly.properties.id;
  if (id) {
    router.push(`/track/${id}`);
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
  // Cancel any pending debounced operations
  if (debouncedFetchTracks.pending()) {
    // Don't cancel track fetching, just clean tooltip
  }

  tooltip.visible = false;
  tooltip.data = null;
  tooltip.x = 0;
  tooltip.y = 0;
  activeTrackId.value = null;
}

function updateTooltipPosition(event) {
  const offsetX = 18,
    offsetY = 12;
  let x = event.originalEvent ? event.originalEvent.clientX : event.clientX;
  let y = event.originalEvent ? event.originalEvent.clientY : event.clientY;
  tooltip.x = x + offsetX;
  tooltip.y = y + offsetY;
}

function refreshTracks() {
  const domainBounds = toBounds(bounds.value);
  if (domainBounds) {
    fetchTracksInBounds(domainBounds, {
      ...buildTrackOptions(),
      forceRefresh: true, // Force refresh to bypass cache
    });
  }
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
  if (!uploadFormExpanded.value) { openUpload(); return; }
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

// Debounced state update to prevent excessive URL updates and map flicker
const debouncedStateUpdate = useAdvancedDebounce(
  (newZoom, newCenter) => {
    if (!isUpdatingProgrammatically.value) {
      mapUrlState.updateMapState(newZoom, newCenter);
      // Save position only once after state is updated
      debouncedSavePosition();
    }
  },
  300,
  { leading: false, trailing: true }
);

function handleZoomUpdate(val) {
  // Only update if valid and not already updating programmatically
  if (
    isValidZoom(val) &&
    !isUpdatingProgrammatically.value &&
    !isUpdatingFromUrl.value
  ) {
    // Prevent oscillation by checking if this is a meaningful change
    if (
      lastUserZoom.value !== null &&
      Math.abs(val - lastUserZoom.value) < 0.1
    ) {
      return; // Too small change, likely from oscillation
    }

    lastUserZoom.value = val;
    zoom.value = val;
    // Use debounced update to prevent flicker
    debouncedStateUpdate(val, center.value);
  }
}

function handleCenterUpdate(val) {
  // Only update if valid and not already updating programmatically
  if (
    isValidLatLng(val) &&
    !isUpdatingProgrammatically.value &&
    !isUpdatingFromUrl.value
  ) {
    // Prevent oscillation by checking if this is a meaningful change
    if (
      lastUserCenter.value !== null &&
      Math.abs(val[0] - lastUserCenter.value[0]) < 0.0001 &&
      Math.abs(val[1] - lastUserCenter.value[1]) < 0.0001
    ) {
      return; // Too small change, likely from oscillation
    }

    lastUserCenter.value = [...val];
    center.value = val;
    // Use debounced update to prevent flicker
    debouncedStateUpdate(zoom.value, val);
  }
}

// Function to update map state programmatically (from URL changes, navigation, etc)
// without triggering URL updates or causing reactive cycles
function updateMapStateProgrammatically(newZoom, newCenter) {
  isUpdatingProgrammatically.value = true;
  isUpdatingFromUrl.value = true;

  if (isValidZoom(newZoom) && Math.abs(newZoom - zoom.value) > 0.1) {
    lastUserZoom.value = newZoom;
    zoom.value = newZoom;
  }

  if (
    isValidLatLng(newCenter) &&
    (Math.abs(newCenter[0] - center.value[0]) > 0.0001 ||
      Math.abs(newCenter[1] - center.value[1]) > 0.0001)
  ) {
    lastUserCenter.value = [...newCenter];
    center.value = [...newCenter]; // Create new array to trigger reactivity
  }

  // Reset flags after a delay to allow all updates to complete
  setTimeout(() => {
    isUpdatingProgrammatically.value = false;
    isUpdatingFromUrl.value = false;
  }, 100);
}

// Geolocation handling
function onLocationFound({ latitude, longitude, error }) {
  if (error) {
    showToast(error, "error");
    return;
  }

  if (isValidLatLng([latitude, longitude])) {
    // Center map on user location
    updateMapStateProgrammatically(15, [latitude, longitude]);
    showToast("Location found", "success", 2000);
  }
}

// Search functions
function openSearch() {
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
  searchStore.markSelectedFromSearch(track.id);

  // Navigate to track detail route
  router.push(`/track/${track.id}`);
  closeSearch();
}

// Track deletion handling
function removeTrackLocally(id) {
  if (!id) return;
  // Remove matching polylines
  polylines.value = polylines.value.filter((p) => p.properties?.id !== id);
}

// Track update handling
function handleTrackNameUpdated(event) {
  const { trackId, newName } = event || {};
  if (trackId && newName) {
    updateTrackInPolylines(trackId, { name: newName });
  }
}

function handleTrackDescriptionUpdated(event) {
  const { trackId, newDescription } = event || {};
  if (trackId) {
    updateTrackInPolylines(trackId, { description: newDescription });
  }
}

function handleTrackDeleted(event) {
  const id = event?.id;
  removeTrackLocally(id);
  // Optionally refetch for consistency (cheap because bbox filtered)
  refreshTracks();
  // Clear any active tooltip related to removed track
  if (activeTrackId.value === id) {
    hideTooltip();
  }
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
      (newCenter[0] !== center.value[0] || newCenter[1] !== center.value[1])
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
  events.on("track-description-updated", handleTrackDescriptionUpdated);
  window.addEventListener("beforeunload", handleBeforeUnload);

  // Listen for URL state changes (browser back/forward, direct URL changes)
  events.on("mapUrlStateChanged", handleUrlStateChange);
});

onBeforeUnmount(() => {
  events.off("track-deleted", handleTrackDeleted);
  events.off("track-name-updated", handleTrackNameUpdated);
  events.off("track-description-updated", handleTrackDescriptionUpdated);
  window.removeEventListener("beforeunload", handleBeforeUnload);
  events.off("mapUrlStateChanged", handleUrlStateChange);
  // Save final position before unmounting (immediate, no debouncing needed)
  saveMapPosition(center.value, zoom.value);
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
.upload-button-compact.drag-active { background: var(--color-soft); border-color: var(--color-action); }
</style>
