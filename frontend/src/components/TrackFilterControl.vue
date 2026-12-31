<template>
  <div class="track-filter-wrapper">
    <!-- Collapsed toggle. A real <button>, so it inherits Enter and Space,
         the disabled and focus states, and the platform's hit behaviour
         without a hand-rolled keydown handler. It used to be a role="button"
         div carrying aria-hidden while still holding tabindex="0" — focusable
         but hidden from assistive tech. -->
    <button
      v-show="!isOpen"
      class="filter-button-compact map-disclosure-button map-tool"
      type="button"
      aria-label="Show filters"
      :aria-description="activeCount ? activeCount + ' active filters' : undefined"
      :aria-expanded="isOpen"
      aria-controls="track-filter-panel"
      @click="toggleOpen"
    >
      <!-- Funnel icon for filters (collapsed state) -->
      <svg
        class="filter-icon"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M3 5h18v2H3V5zm3 6h12v2H6v-2zm4 6h4v2h-4v-2z" />
      </svg>
      <span>Filters</span>
      <span v-if="activeCount" class="filter-count">{{ activeCount }}</span>
    </button>

    <ErrorNotice v-if="!isOpen && !mapPanelBusy && tracksError" class="map-status ui-surface">
      <details>
        <summary class="box-border min-h-11 cursor-pointer py-3">Tracks unavailable</summary>
        <span class="text-xs text-muted">{{ tracksError }}</span>
      </details>
      <template #actions>
        <button type="button" class="ui-secondary" aria-label="Retry loading tracks" @click="emit('retry-tracks')">Retry</button>
      </template>
    </ErrorNotice>
    <div v-else-if="!isOpen && !mapPanelBusy && !tracksLoading && !hasTracksInViewport" role="status" class="map-status ui-surface">
      <span>{{ activeCount ? 'No tracks match these filters' : 'No tracks in this area' }}</span>
      <button type="button" class="ui-secondary" @click="activeCount ? resetFilters() : emit('open-upload')">
        {{ activeCount ? 'Reset' : 'Upload' }}
      </button>
    </div>

      <div
        v-if="isOpen"
        id="track-filter-panel"
        class="track-filter-control map-disclosure-panel ui-reveal ui-surface"
        role="group"
        aria-label="Track filters"
        @keydown.esc.stop="handleEscape"
      >
        <div class="panel-header map-panel-header">
          <span class="panel-title">Filters</span>
          <div class="header-controls flex gap-1" data-hint-placement="filter-actions">
            <button
              class="filter-options-btn ui-control"
              :aria-expanded="showFilterOptions"
              type="button"
              v-tooltip="'Filter options'"
              aria-label="Toggle filter options"
              @click="showFilterOptions = !showFilterOptions"
            >
              <svg
                class="options-icon"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M12,16A2,2 0 0,1 14,18A2,2 0 0,1 12,20A2,2 0 0,1 10,18A2,2 0 0,1 12,16M12,10A2,2 0 0,1 14,12A2,2 0 0,1 12,14A2,2 0 0,1 10,12A2,2 0 0,1 12,10M12,4A2,2 0 0,1 14,6A2,2 0 0,1 12,8A2,2 0 0,1 10,6A2,2 0 0,1 12,4Z" />
              </svg>
            </button>
            <button
              class="collapse-btn map-disclosure-close ui-control"
              type="button"
              v-tooltip="'Collapse'"
              aria-label="Collapse filters"
              @click="toggleOpen"
            >
              <svg
                class="collapse-icon"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <!-- Same arrow as UploadForm and TrackDetailPanel -->
                <path d="M7.41,8.58L12,13.17L16.59,8.58L18,10L12,16L6,10L7.41,8.58Z" />
              </svg>
            </button>
          </div>
        </div>

        <!-- Filter options dropdown -->
        <div
          v-if="showFilterOptions"
          class="filter-options-panel ui-reveal"
        >
          <div class="options-header">
            <span class="options-title">Show filters</span>
          </div>
          <div class="options-checkboxes">
            <div class="checkbox-item">
              <input
                id="show-categories"
                v-model="showCategories"
                type="checkbox"
                class="option-checkbox"
              >
              <label
                for="show-categories"
                class="checkbox-label"
              >Categories</label>
            </div>
            <div class="checkbox-item">
              <input
                id="show-length"
                v-model="showLength"
                type="checkbox"
                class="option-checkbox"
              >
              <label
                for="show-length"
                class="checkbox-label"
              >Track length</label>
            </div>
            <div v-if="availableElevationData" class="checkbox-item">
              <input
                id="show-elevation"
                v-model="showElevation"
                type="checkbox"
                class="option-checkbox"
              >
              <label
                for="show-elevation"
                class="checkbox-label"
              >
                Elevation gain
              </label>
            </div>
            <div v-if="availableSlopeData" class="checkbox-item">
              <input
                id="show-slope"
                v-model="showSlope"
                type="checkbox"
                class="option-checkbox"
              >
              <label
                for="show-slope"
                class="checkbox-label"
              >
                Slope
              </label>
            </div>
            <div class="checkbox-item">
              <input
                id="show-heatmap"
                v-model="showHeatmap"
                type="checkbox"
                class="option-checkbox"
              >
              <label
                for="show-heatmap"
                class="checkbox-label"
              >Heatmap layer</label>
            </div>
          </div>
        </div>
        <!-- Show filters when there are tracks in the area -->
        <ErrorNotice v-if="tracksError">
          <details>
            <summary class="box-border min-h-11 cursor-pointer py-3">Tracks unavailable</summary>
            <span class="break-words text-xs text-muted">{{ tracksError }}</span>
          </details>
          <template #actions>
            <button type="button" class="ui-secondary mt-2" data-testid="retry-tracks" @click="emit('retry-tracks')">Retry loading tracks</button>
          </template>
        </ErrorNotice>
        <template v-if="hasTracksInArea || activeCount">
          <p v-if="!hasTracksInViewport && !tracksLoading && !tracksError" class="m-0 mb-3 text-sm text-muted" role="status">
            {{ activeCount ? 'No tracks match these filters' : 'No tracks in this area' }}
          </p>
          <!-- My tracks checkbox is always shown -->
          <div class="filter-section my-tracks-section">
            <label>Ownership</label>
            <div class="checkbox-item">
              <input
                id="show-my-tracks"
                v-model="showMyTracks"
                type="checkbox"
                class="option-checkbox"
              >
              <label
                for="show-my-tracks"
                class="checkbox-label"
              >My tracks</label>
            </div>
          </div>

          <template v-if="hasTracksInArea">
            <div
              v-if="showCategories"
              class="filter-section"
            >
              <label>Categories</label>
              <div
                class="category-checkboxes"
                @touchstart.stop
                @touchmove.stop
                @touchend.stop
              >
                <label
                  v-for="category in stableCategories"
                  :key="category"
                  class="track-tag-option"
                  :for="`category-${category}`"
                >
                  <input
                    :id="`category-${category}`"
                    v-model="selectedCategories"
                    type="checkbox"
                    :value="category"
                    class="category-checkbox"
                  >
                  <span>
                    {{ trackCategoryLabel(category) }}
                  </span>
                </label>
              </div>
            </div>

            <div
              v-if="showLength"
              class="filter-section"
            >
              <div class="filter-range-heading">
                <span id="filter-length-label">Track length<span class="sr-only"> (km)</span></span>
                <output class="filter-range-value">{{ formatRange(visibleLength, 2, 'km') }}</output>
              </div>
              <Slider
                :model-value="visibleLength"
                :options="lengthOptions"
                @update:model-value="lengthRange = $event; rangeFiltersActive.length = true"
                :min="lengthDomain[0]"
                :max="lengthDomain[1]"
                :step="0.1"
                :tooltips="false"
                :lazy="true"
                :format="formatLength"
                :range="true"
              />
            </div>
            <div
              v-if="showElevation && availableElevationData"
              class="filter-section"
            >
              <div class="filter-range-heading">
                <span id="filter-elevation-label">Elevation gain<span class="sr-only"> (m)</span></span>
                <output class="filter-range-value">{{ formatRange(visibleGain, 0, 'm') }}</output>
              </div>
              <Slider
                :model-value="visibleGain"
                :options="gainOptions"
                @update:model-value="elevationGainRange = $event; rangeFiltersActive.elevation = true"
                :min="elevationGainDomain[0]"
                :max="elevationGainDomain[1]"
                :step="10"
                :tooltips="false"
                :lazy="true"
                :format="formatGain"
                :range="true"
              />
            </div>
            <div
              v-if="showSlope && availableSlopeData"
              class="filter-section"
            >
              <div class="filter-range-heading">
                <span id="filter-slope-label">Slope<span class="sr-only"> (%)</span></span>
                <output class="filter-range-value">{{ formatRange(visibleSlope, 1, '%') }}</output>
              </div>
              <Slider
                :model-value="visibleSlope"
                :options="slopeOptions"
                @update:model-value="slopeRange = $event; rangeFiltersActive.slope = true"
                :min="slopeDomain[0]"
                :max="slopeDomain[1]"
                :step="0.1"
                :tooltips="false"
                :lazy="true"
                :format="formatSlope"
                :range="true"
              />
            </div>
          </template>
          <div class="filter-actions">
            <button type="button" class="ui-secondary" @click="resetFilters">Reset</button>
          </div>
        </template>

        <p v-else-if="tracksLoading" role="status" class="p-4 text-sm">Loading tracks…</p>
        <div
          v-else-if="!tracksError && !tracksLoading"
          class="no-tracks-placeholder"
        >
          <div class="placeholder-icon"
               aria-hidden="true">
            <svg viewBox="0 0 24 24"
                 fill="none"
                 stroke="currentColor"
                 stroke-width="1.5">
              <path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z" />
              <circle
                cx="12"
                cy="10"
                r="2.5"
              />
            </svg>
          </div>
          <div class="placeholder-text">
            <h3>No tracks here yet</h3>
            <p>Import a GPS track file<span v-if="createEnabled"> or draw a route</span>.</p>
            <div class="mt-3 flex flex-wrap justify-center gap-2">
              <button type="button" class="ui-secondary min-h-11 px-3" @click="emit('open-upload')">Upload a file</button>
              <button v-if="createEnabled" type="button" class="ui-primary min-h-11 px-3" @click="emit('create-route')">Create route</button>
            </div>
          </div>
        </div>
      </div>

  </div>
</template>

<script setup>
import ErrorNotice from "./ErrorNotice.vue";
import { TRACK_CATEGORIES, trackCategoryLabel } from '../domain/trackCategories';
const supportedCategories = values => (values ?? []).filter(value => TRACK_CATEGORIES.some(option => option.value === value));
import { formatFilterRange as formatRange } from "../utils/filterRange";
import { ref, reactive, watch, onMounted, onUnmounted, computed, nextTick } from 'vue';
import Slider from '@vueform/slider';
import '@vueform/slider/themes/default.css';
// Import debouncing functionality to prevent excessive filter updates
import { useAdvancedDebounce } from '../composables/useAdvancedDebounce';
import { useUnitsStore } from '../stores/units.js';

const props = defineProps({
  tracksError: String,
  mapPanelBusy: Boolean,
  tracksLoading: Boolean,
  open: { type: Boolean, default: undefined },
  createEnabled: Boolean,
  categories: Array, // All available categories (viewport-based)
  minLength: Number, // Minimum track length in km (viewport-based)
  maxLength: Number, // Maximum track length in km (viewport-based)
  minElevationGain: Number, // Minimum elevation gain in meters (viewport-based)
  maxElevationGain: Number, // Maximum elevation gain in meters (viewport-based)
  minSlope: Number, // Minimum track slope in percent (viewport-based)
  maxSlope: Number, // Maximum track slope in percent (viewport-based)
  globalCategories: Array, // All session categories for reset functionality
  globalMinLength: Number, // Global session minimum track length for reset functionality
  globalMaxLength: Number, // Global session maximum track length for reset functionality
  globalMinElevationGain: Number, // Global session minimum elevation gain for reset functionality
  globalMaxElevationGain: Number, // Global session maximum elevation gain for reset functionality
  globalMinSlope: Number, // Global session minimum slope for reset functionality
  globalMaxSlope: Number, // Global session maximum slope for reset functionality
  hasTracksInViewport: Boolean, // Whether there are actual tracks in the current viewport
  hasElevationData: Boolean, // Whether any tracks in viewport have elevation data
  hasSlopeData: Boolean, // Whether any tracks in viewport have slope data
});

const emit = defineEmits(['retry-tracks', 'update:filter', 'update:open', 'open-upload', 'create-route']);

// Debounced emit function to prevent excessive filter updates
const debouncedEmitFilter = useAdvancedDebounce((filterState) => {
  emit('update:filter', filterState);
}, 100, { leading: false, trailing: true });

// Track the previous myTracks value to detect changes
let previousMyTracksValue = false;

// Timeout for clearing pending state
let pendingClearTimeout = null;

// Restore persisted filters before Leaflet requests the first viewport.
const rangeFiltersActive = ref({length:false,elevation:false,slope:false});
const emitFilter = (filterState, immediate = false) => {
  filterState = {...filterState, rangeFiltersActive:{...rangeFiltersActive.value}};
  // Check if myTracks filter specifically changed (this triggers server refetch)
  const myTracksChanged = filterState.myTracks !== previousMyTracksValue;
  previousMyTracksValue = filterState.myTracks;

  // If myTracks changed and we currently have tracks, mark as pending
  // to prevent flickering during data refresh
  if (myTracksChanged && props.hasTracksInViewport) {
    hadTracksBeforeFilter.value = true;
    isFilterPending.value = true;

    // Clear any existing timeout
    if (pendingClearTimeout) {
      clearTimeout(pendingClearTimeout);
    }

    // Auto-clear pending state after a reasonable time (in case watch doesn't fire)
    pendingClearTimeout = setTimeout(() => {
      isFilterPending.value = false;
    }, 1000);
  }

  if (immediate || import.meta.env.MODE === 'test') {
    debouncedEmitFilter.cancel();
    emit('update:filter', filterState);
  } else {
    debouncedEmitFilter(filterState);
  }
};

// Initialize global units (this ensures units are loaded on app startup)
useUnitsStore();

// Track whether we're waiting for filter results to prevent flickering
// when toggling filters like "My tracks"
const isFilterPending = ref(false);
const hadTracksBeforeFilter = ref(false);

// Computed property to determine if there are tracks in the current area
// Uses grace period after filter changes to prevent flickering
const hasTracksInArea = computed(() => {
  // If we're in a pending filter state and had tracks before, keep showing filters
  // This prevents the "no tracks" placeholder from flickering during data refresh
  if (isFilterPending.value && hadTracksBeforeFilter.value) {
    return true;
  }

  // If we have stable categories (meaning data was loaded at some point), show filters
  // This prevents hiding filters when polylines temporarily becomes empty during updates
  if (stableCategories.value.length > 0) {
    return true;
  }

  // Use the prop passed from TrackMap that reflects actual tracks in viewport
  return props.hasTracksInViewport;
});

// Watch for changes in hasTracksInViewport to clear the pending state
// when the data has stabilized after a filter change
watch(() => props.hasTracksInViewport, (newValue, oldValue) => {
  // If we're in pending state and we get actual data (or stable empty state),
  // clear the pending flag after a brief delay to ensure data is settled
  if (isFilterPending.value) {
    // Clear any existing timeout
    if (pendingClearTimeout) {
      clearTimeout(pendingClearTimeout);
    }

    // Use a small timeout to allow for any rapid state changes to settle
    pendingClearTimeout = setTimeout(() => {
      isFilterPending.value = false;
      pendingClearTimeout = null;
      // Only reset hadTracksBeforeFilter when we're sure the state is stable
      if (!props.hasTracksInViewport) {
        hadTracksBeforeFilter.value = false;
      }
      // Now update stable values since data has settled
      updateStableValues();
    }, 150);
  }
});

const availableElevationData = ref(props.hasElevationData);
const availableSlopeData = ref(props.hasSlopeData);
watch(() => [props.hasElevationData, props.hasSlopeData], ([elevation, slope]) => {
  availableElevationData.value ||= elevation;
  availableSlopeData.value ||= slope;
});

// Update stable copies of props - only call when not in pending state
function updateStableValues() {
  // Update categories only if we have actual data, don't clear if empty
  if (props.categories && props.categories.length > 0) {
    stableCategories.value = [...new Set([...stableCategories.value, ...supportedCategories(props.categories)])];
  } else if (props.globalCategories && props.globalCategories.length > 0 && stableCategories.value.length === 0) {
    // If we have no stable categories yet, use global categories as fallback
    stableCategories.value = supportedCategories(props.globalCategories);
  }

  if (!props.hasTracksInViewport || Object.values(rangeFiltersActive.value).some(Boolean)) return;

  if (typeof props.minLength === 'number') {
    stableMinLength.value = props.minLength;
  }
  if (typeof props.maxLength === 'number') {
    stableMaxLength.value = props.maxLength;
  }
  if (typeof props.minElevationGain === 'number') {
    stableMinElevationGain.value = props.minElevationGain;
  }
  if (typeof props.maxElevationGain === 'number') {
    stableMaxElevationGain.value = props.maxElevationGain;
  }
  if (typeof props.minSlope === 'number') {
    stableMinSlope.value = props.minSlope;
  }
  if (typeof props.maxSlope === 'number') {
    stableMaxSlope.value = props.maxSlope;
  }
}

// Watch props changes and update stable values only when NOT in pending state
watch(
  () => [props.categories, props.minLength, props.maxLength, props.minElevationGain, props.maxElevationGain, props.minSlope, props.maxSlope],
  () => {
    // Only update stable values if we're not waiting for filter results
    if (!isFilterPending.value) {
      updateStableValues();
    }
  },
  { deep: true }
);

const LOCAL_STORAGE_KEY = 'trackFiltersVue';
const LOCAL_UI_KEY = 'trackFiltersVueOpen';
const LOCAL_FILTER_OPTIONS_KEY = 'trackFilterOptions';

const selectedCategories = ref([]); // Will be set in onMounted
const lengthRange = ref([props.minLength, props.maxLength]);
const elevationGainRange = ref([props.minElevationGain, props.maxElevationGain]);
const slopeRange = ref([props.minSlope, props.maxSlope]);
const localOpen = ref(true);
const isOpen = computed({
  get: () => props.open ?? localOpen.value,
  set: value => { localOpen.value = value; emit('update:open', value); },
});

// Stable local copies of props to prevent UI flickering during data refresh
// These are only updated when NOT in a pending filter state
const stableCategories = ref([]);
const stableMinLength = ref(0);
const stableMaxLength = ref(50);
const stableMinElevationGain = ref(0);
const stableMaxElevationGain = ref(2000);
const stableMinSlope = ref(0);
const stableMaxSlope = ref(20);

// Filter visibility options
const showFilterOptions = ref(false);
// Non-negative metrics include zero so a single observed value remains filterable.
const lengthDomain = computed(() => [0, Math.max(stableMaxLength.value, 1, rangeFiltersActive.value.length ? lengthRange.value[1] : 0)]);
const elevationGainDomain = computed(() => [0, Math.max(stableMaxElevationGain.value, 1, rangeFiltersActive.value.elevation ? elevationGainRange.value[1] : 0)]);
const slopeDomain = computed(() => [
  Math.min(0, stableMinSlope.value, rangeFiltersActive.value.slope ? slopeRange.value[0] : 0),
  Math.max(1, stableMaxSlope.value, rangeFiltersActive.value.slope ? slopeRange.value[1] : 0),
]);

// Use the full current domain until a handle is moved. Only explicit filters restrict requests.
const visibleLength = computed(() => rangeFiltersActive.value.length ? lengthRange.value : lengthDomain.value);
const visibleGain = computed(() => rangeFiltersActive.value.elevation ? elevationGainRange.value : elevationGainDomain.value);
const visibleSlope = computed(() => rangeFiltersActive.value.slope ? slopeRange.value : slopeDomain.value);

// Stable options keep Vueform from rebuilding handles and dropping focus on every keystroke.
function handleLabels(label) {
  return { handleAttributes: ['Minimum', 'Maximum'].map(prefix => ({ 'aria-label': prefix + ' ' + label })) };
}
const lengthOptions = handleLabels('track length (km)');
const gainOptions = handleLabels('elevation gain (m)');
const slopeOptions = handleLabels('slope (%)');
const formatLength = val => val.toFixed(2);
const formatGain = val => Math.round(val) + 'm';
const formatSlope = val => val.toFixed(1) + '%';

const showCategories = ref(true);
const showLength = ref(true);
const showElevation = ref(true);
const showSlope = ref(true);
const showHeatmap = ref(false);
// New option: show only tracks owned by current session
const showMyTracks = ref(false);
const activeCount = computed(() => Number(showMyTracks.value) + Number(selectedCategories.value.length > 0)
  + Object.values(rangeFiltersActive.value).filter(Boolean).length);

// Flag to track if values were restored from localStorage
const restoredFromLocalStorage = ref(false);

onMounted(() => {
  // Decide default open state (closed on mobile by default); guard against test env missing matchMedia
  let prefersClosed = false;
  try {
    const mm = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width: 640px)') : null;
    prefersClosed = !!(mm && typeof mm.matches === 'boolean' && mm.matches);
  } catch { /* ignore */ }
  localOpen.value = !prefersClosed;
  try {
    const savedOpen = localStorage.getItem(LOCAL_UI_KEY);
    if (savedOpen !== null) {
      localOpen.value = savedOpen === 'true';
    }
  } catch {}

  // Load filter visibility options
  try {
    const savedOptions = localStorage.getItem(LOCAL_FILTER_OPTIONS_KEY);
    if (savedOptions) {
      const options = JSON.parse(savedOptions);
      showCategories.value = options.showCategories ?? true;
      showLength.value = options.showLength ?? true;
      showElevation.value = options.showElevation ?? true;
      showSlope.value = options.showSlope ?? true;
      showHeatmap.value = options.showHeatmap ?? false;
      // Load the "my tracks" visibility option if present
      showMyTracks.value = options.showMyTracks ?? false;
    }
  } catch {}

  // Initialize with global session values if no saved preferences exist
  let initialCategories = [];
  let initialLengthRange = [props.globalMinLength, props.globalMaxLength];
  let initialElevationGainRange = [props.globalMinElevationGain || 0, props.globalMaxElevationGain || 2000];
  let initialSlopeRange = [props.globalMinSlope || 0, props.globalMaxSlope || 20];

  let savedFiltersRaw = null;
  try {
    savedFiltersRaw = localStorage.getItem(LOCAL_STORAGE_KEY);
  } catch { /* storage unavailable */ }
  if (savedFiltersRaw) {
    try {
      const savedFilters = JSON.parse(savedFiltersRaw);
      // Legacy versions persisted automatic slider bounds as if the user chose them.
      rangeFiltersActive.value = {
        length: savedFilters.rangeFiltersActive?.length === true,
        elevation: savedFilters.rangeFiltersActive?.elevation === true,
        slope: savedFilters.rangeFiltersActive?.slope === true,
      };
      if (Array.isArray(savedFilters.categories)) {
        // Use saved categories, they will be filtered by watchers if needed
        initialCategories = savedFilters.categories;
      }
      if (Array.isArray(savedFilters.lengthRange) && savedFilters.lengthRange.length === 2) {
        const [min, max] = savedFilters.lengthRange;
        // Validate that the range makes sense (min <= max)
        if (typeof min === 'number' && typeof max === 'number' && min <= max) {
          initialLengthRange = [...savedFilters.lengthRange];
          restoredFromLocalStorage.value = true;
        }
      }
      if (Array.isArray(savedFilters.elevationGainRange) && savedFilters.elevationGainRange.length === 2) {
        const [min, max] = savedFilters.elevationGainRange;
        // Validate that the range makes sense (min <= max)
        if (typeof min === 'number' && typeof max === 'number' && min <= max) {
          initialElevationGainRange = [...savedFilters.elevationGainRange];
          restoredFromLocalStorage.value = true;
        }
      }
      if (Array.isArray(savedFilters.slopeRange) && savedFilters.slopeRange.length === 2) {
        const [min, max] = savedFilters.slopeRange;
        // Validate that the range makes sense (min <= max)
        if (typeof min === 'number' && typeof max === 'number' && min <= max) {
          initialSlopeRange = [...savedFilters.slopeRange];
          restoredFromLocalStorage.value = true;
        }
      }
      if (typeof savedFilters.myTracks === 'boolean') {
        showMyTracks.value = savedFilters.myTracks;
      }
      if (typeof savedFilters.showHeatmap === 'boolean') {
        showHeatmap.value = savedFilters.showHeatmap;
      }
    } catch (e) {
      console.error('Failed to parse filter state from localStorage:', e);
      localStorage.removeItem(LOCAL_STORAGE_KEY);
    }
  }

  selectedCategories.value = supportedCategories(initialCategories);
  lengthRange.value = initialLengthRange;
  elevationGainRange.value = initialElevationGainRange;
  slopeRange.value = initialSlopeRange;

  // Initialize stable values from props, preferring globalCategories to avoid empty state
  // Use categories if available and non-empty, otherwise use globalCategories
  if (props.categories && props.categories.length > 0) {
    stableCategories.value = [...new Set([...stableCategories.value, ...supportedCategories(props.categories)])];
  } else if (props.globalCategories && props.globalCategories.length > 0) {
    stableCategories.value = supportedCategories(props.globalCategories);
  } else {
    stableCategories.value = [];
  }

  // For ranges, prefer current viewport values if available, otherwise use global defaults
  stableMinLength.value = typeof props.minLength === 'number' ? props.minLength :
                           (typeof props.globalMinLength === 'number' ? props.globalMinLength : 0);
  stableMaxLength.value = typeof props.maxLength === 'number' ? props.maxLength :
                           (typeof props.globalMaxLength === 'number' ? props.globalMaxLength : 50);
  stableMinElevationGain.value = typeof props.minElevationGain === 'number' ? props.minElevationGain :
                                  (typeof props.globalMinElevationGain === 'number' ? props.globalMinElevationGain : 0);
  stableMaxElevationGain.value = typeof props.maxElevationGain === 'number' ? props.maxElevationGain :
                                  (typeof props.globalMaxElevationGain === 'number' ? props.globalMaxElevationGain : 2000);
  stableMinSlope.value = typeof props.minSlope === 'number' ? props.minSlope :
                          (typeof props.globalMinSlope === 'number' ? props.globalMinSlope : 0);
  stableMaxSlope.value = typeof props.maxSlope === 'number' ? props.maxSlope :
                          (typeof props.globalMaxSlope === 'number' ? props.globalMaxSlope : 20);

  // Synchronize previousMyTracksValue with the initial showMyTracks state
  // to prevent false positive detection of "change" on first emit
  previousMyTracksValue = showMyTracks.value;

  // Emit initial filter state
  emitFilter({
    categories: selectedCategories.value,
    lengthRange: lengthRange.value,
    elevationGainRange: elevationGainRange.value,
    slopeRange: slopeRange.value,
    myTracks: showMyTracks.value,
    showHeatmap: showHeatmap.value,
  }, true);
});

watch(isOpen, (val) => {
  try { localStorage.setItem(LOCAL_UI_KEY, String(val)); } catch {}
});

// Save filter visibility options
watch([showCategories, showLength, showElevation, showSlope, showHeatmap, showMyTracks], () => {
  try {
    localStorage.setItem(LOCAL_FILTER_OPTIONS_KEY, JSON.stringify({
      showCategories: showCategories.value,
      showLength: showLength.value,
      showElevation: showElevation.value,
      showSlope: showSlope.value,
      showHeatmap: showHeatmap.value,
      showMyTracks: showMyTracks.value,
    }));
  } catch {}
});

// Viewport results update the available choices. Only user selections change the request.
watch([selectedCategories, lengthRange, elevationGainRange, slopeRange, showMyTracks, showHeatmap],
  ([categories, lengthRange, elevationGainRange, slopeRange, myTracks, showHeatmap]) => {
    const selection = { categories: [...categories], lengthRange, elevationGainRange, slopeRange, myTracks, showHeatmap };
    emitFilter(selection);
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify({
        rangeFiltersActive: rangeFiltersActive.value, ...selection,
      }));
    } catch { /* storage unavailable */ }
  }, { deep: true });

function resetFilters() {
  rangeFiltersActive.value = {length:false,elevation:false,slope:false};
  // Use global session values for reset instead of viewport-based props
  // This ensures that reset doesn't change when user zooms in/out
  // An explicit list would exclude uncategorized tracks and new categories after panning.
  selectedCategories.value = [];
  lengthRange.value = [props.globalMinLength || 0, props.globalMaxLength || 50];
  elevationGainRange.value = [props.globalMinElevationGain || 0, props.globalMaxElevationGain || 2000];
  slopeRange.value = [props.globalMinSlope || 0, props.globalMaxSlope || 20];
  showMyTracks.value = false;
  // Immediately persist reset state
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify({
      rangeFiltersActive: rangeFiltersActive.value,
      categories: selectedCategories.value,
      lengthRange: lengthRange.value,
      elevationGainRange: elevationGainRange.value,
      slopeRange: slopeRange.value,
      myTracks: showMyTracks.value,
      showHeatmap: showHeatmap.value,
    }));
  } catch { /* storage unavailable */ }
  // Also persist options (visibility checkbox state)
  try {
    localStorage.setItem(LOCAL_FILTER_OPTIONS_KEY, JSON.stringify({
      showCategories: showCategories.value,
      showLength: showLength.value,
      showElevation: showElevation.value,
      showSlope: showSlope.value,
      showHeatmap: showHeatmap.value,
      showMyTracks: showMyTracks.value,
    }));
  } catch (e) {
    // ignore
  }
}

function handleEscape(event) {
  if (!showFilterOptions.value) return toggleOpen();
  showFilterOptions.value = false;
  event.currentTarget.querySelector('.filter-options-btn')?.focus();
}

async function toggleOpen() {
  const opening = !isOpen.value;
  isOpen.value = opening;
  if (opening) {
    await nextTick();
    document.querySelector(".filter-options-btn")?.focus({ preventScroll: true });
    return;
  }
  showFilterOptions.value = false;
  await nextTick();
  document.querySelector('.filter-button-compact')?.focus();
}

// Close filter options when clicking outside
function handleClickOutside(event) {
  if (showFilterOptions.value && !event.target.closest('.filter-options-panel') && !event.target.closest('.filter-options-btn')) {
    showFilterOptions.value = false;
  }
}

onMounted(() => {
  document.addEventListener('click', handleClickOutside);
});

onUnmounted(() => {
  document.removeEventListener('click', handleClickOutside);
  // Clean up debounced function
  if (debouncedEmitFilter && debouncedEmitFilter.cancel) {
    debouncedEmitFilter.cancel();
  }
  // Clean up pending timeout
  if (pendingClearTimeout) {
    clearTimeout(pendingClearTimeout);
  }
});
</script>

<style scoped>
/* The filter button is teleported outside the map's dimmed stacking context. */
.track-filter-wrapper[inert] {
  visibility: hidden;
}

.track-filter-wrapper {
  position: fixed;
  inset-block-start: var(--map-top);
  inset-inline-end: var(--map-right);
  z-index: 1300;
  pointer-events: none;
}
.track-filter-wrapper > * { pointer-events: auto; }

.track-filter-control {
  inline-size: min(320px, var(--map-panel-width));
  margin-block-start: var(--map-step);
}
@media (min-width: 900px) {
  .track-filter-control { margin-block-start: 0; }
}

.header-controls { anchor-name: --filter-actions; }
.filter-count {
  color: var(--color-active);
  font-weight: var(--weight-bold);
  font-variant-numeric: tabular-nums;
}
.map-status button { flex-shrink: 0; }
.map-status {
  position: absolute;
  inset-inline-end: 0;
  inset-block-start: var(--map-step);
  box-sizing: border-box;
  width: min(320px, var(--map-panel-width));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 8px 8px 12px;
  font-size: var(--text-sm);
  line-height: var(--leading-snug);
  overflow-wrap: anywhere;
}
.filter-options-panel {
  background: var(--color-canvas);
  border-radius: var(--radius-control);
  padding: 12px;
  margin-block-end: 12px;
}
.options-title { font-size: var(--text-xs); font-weight: var(--weight-bold); color: var(--color-muted); }
.options-header { margin-block-end: 4px; }

.option-checkbox,
.category-checkbox {
  width: 16px;
  height: 16px;
  margin: 0 !important;
  padding: 0;
  cursor: pointer;
  flex-shrink: 0;
  accent-color: var(--color-action); /* Align checkbox center with text center */
}

.option-checkbox:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.checkbox-label.disabled {
  color: var(--color-muted);
  cursor: not-allowed;
}

.disabled-hint {
  font-size: var(--text-xs);
  color: var(--color-muted);
}

.filter-section {
  display: grid;
  gap: 8px;
  margin-block-end: 16px;
}
.filter-section > label {
  display: block;
  margin: 0;
  font-weight: 500;
}

/* Space before actions for consistency with other sections */
.filter-actions {
  margin-block-start: 12px;
}

.filter-range-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
}
.filter-range-value {
  margin-inline-start: auto;
  color: var(--color-muted);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.filter-section .slider-target {
  --slider-connect-bg: var(--color-action);
  --slider-bg: var(--color-line);
  --slider-height: 4px;
  --slider-handle-width: 20px;
  --slider-handle-height: 20px;
  --slider-handle-ring-color: var(--color-focus-ring);
  --slider-handle-ring-width: 2px;
  margin: 12px 10px;
  inline-size: calc(100% - 20px);
  min-inline-size: 0;
}
:deep(.slider-handle:focus-visible) {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 3px;
}

:deep(.slider-touch-area) {
  position: absolute;
  width: 44px;
  height: 44px;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
}

/* Harmonize checkbox styling with form text */
.category-checkboxes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(var(--category-column), 100%), 1fr));
  gap: 8px;
  margin: 0;
  min-inline-size: 0;
}

.checkbox-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  position: relative;
}

.checkbox-label {
  font-size: var(--text-sm);
  font-weight: var(--weight-normal);
  cursor: pointer;
  margin: 0;
  padding: 0;
  flex: 1;
  line-height: var(--leading-snug);
  padding-block-start: 0;
}

.filter-actions { text-align: end; }
@media (max-height: 600px) {
  .filter-section { margin-block-end: 8px; }
  .filter-actions { margin-block-start: 8px; }
  .map-panel-header { margin-block-end: 8px; }
}
.my-tracks-section { gap: 0; margin-block-end: 8px; }
.checkbox-label { display: flex; align-items: center; min-height: 44px; }
.no-tracks-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 24px 16px;
  color: var(--color-muted);
  width: 100%;
  box-sizing: border-box;
  min-height: 120px;
}

.placeholder-icon {
  margin-block-end: 12px;
  color: var(--color-muted);
  opacity: 0.8;
}

/* Empty-state glyphs are stroke SVGs like the rest of the icon set —
   they used to be platform emoji, which render differently per OS and
   read as an error state when coloured red. */
.placeholder-icon svg {
  width: 32px;
  height: 32px;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.placeholder-text h3 {
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
  line-height: var(--leading-tight);
  margin: 0 0 6px 0;
  color: var(--color-muted);
  text-wrap: balance;
}

.placeholder-text p {
  font-size: var(--text-xs);
  line-height: var(--leading-normal);
  margin: 0;
  color: var(--color-muted);
  font-weight: var(--weight-normal);
  max-width: 34ch;
  text-wrap: pretty;
}

</style>
