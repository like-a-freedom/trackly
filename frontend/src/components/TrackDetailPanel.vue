<template>
  <div
    class="track-detail-flyout ui-surface ui-reveal"
    :class="{ closing: isClosing, collapsed: isCollapsed }"
    @wheel="handleWheel"
    @touchstart="handleTouchStart"
    @touchmove="handleTouchMove"
    @touchend="handleTouchEnd"
    @mousedown.stop
    @mouseup.stop
    @click.stop
    @dblclick.stop
    @selectstart.stop
    @dragstart.prevent
  >
    <!-- Panel Controls "Tab" - only when collapsed -->
    <div v-show="isCollapsed" class="panel-controls-tab">
      <button
        class="collapse-toggle-btn ui-control" data-hint-placement="below"
        v-tooltip="'Expand panel'"
        aria-label="Expand panel"
        @click="toggleCollapse"
      >
        <!-- Arrow pointing up for expand -->
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <path
            d="M16.59,15.42L12,10.83L7.41,15.42L6,14L12,8L18,14L16.59,15.42Z"
          />
        </svg>
      </button>
    </div>

    <div
      ref="flyoutContent"
      class="flyout-content"
      @focusin="handleContentFocus"
      @wheel="handleContentWheel"
      @touchstart.stop
      @touchmove="handleContentTouchMove"
      @touchend.stop
      @mousedown.stop
      @mouseup.stop
      @selectstart.stop
      @dragstart.prevent
    >
      <!-- Collapsible content -->
      <div v-show="!isCollapsed" class="collapsible-content ui-reveal">
        <!-- Track Header -->
        <div class="track-header">
          <!-- Name Edit Mode -->
          <div
            v-if="isEditingName"
            class="name-edit-block"
            @mousedown.stop
            @mouseup.stop
            @click.stop
            @dblclick.stop
            @selectstart.stop
            @dragstart.prevent
          >
            <input
              ref="nameInput"
              v-model="editedName"
              :readonly="savingName"
              :aria-busy="savingName"
              :aria-invalid="!!nameError"
              :aria-describedby="nameError ? 'track-name-error' : undefined"
              class="edit-name-input ui-field"
              aria-label="Track name"
              placeholder="Enter track name..."
              maxlength="255"
              @input="nameError = ''"
              @keydown.enter="!$event.isComposing && saveName()"
              @keydown.esc.stop="!$event.isComposing && cancelEditName()"
              @mousedown.stop
              @mouseup.stop
              @click.stop
              @dblclick.stop
              @selectstart.stop
              @dragstart.prevent
            />
            <div
              class="edit-name-actions"
              @mousedown.stop
              @mouseup.stop
              @click.stop
              @dblclick.stop
              @selectstart.stop
              @dragstart.prevent
            >
              <TrackActionButton action="save" :loading="savingName" :disabled="savingName" class="save-btn" @click="saveName">

                {{ savingName ? "Saving..." : "Save" }}
              </TrackActionButton>
              <TrackActionButton action="cancel"
                :disabled="savingName"
                class="cancel-btn"
                @click="cancelEditName"
              >

                Cancel
              </TrackActionButton>
            </div>
            <div v-if="nameError" id="track-name-error" role="alert" class="edit-name-error">
              {{ nameError }}
            </div>
          </div>

          <!-- Name Display Mode -->
          <div v-else class="track-name-block" :class="{ editable: isOwner }">
            <div class="title-with-edit">
              <h2 tabindex="-1">
                <component
                  :is="titleOverflows ? 'button' : 'span'"
                  class="track-title"
                  :type="titleOverflows ? 'button' : undefined"
                  :aria-expanded="titleOverflows ? titleExpanded : undefined"
                  @click="titleOverflows && (titleExpanded = !titleExpanded)"
                >
                  <span ref="titleText" class="track-title-text" :class="{ 'title-clamped': !titleExpanded }">{{ track.name || "Unnamed Track" }}</span>
                  <component :is="titleExpanded ? Shrink : Expand" v-if="titleOverflows" class="shrink-0 text-action" :size="16" aria-hidden="true" />
                </component>
              </h2>
              <TrackActionButton v-if="isOwner" ref="editNameButton" action="edit" label="Edit track name" class="edit-name-btn" hint="Edit track name" @click="startEditName" />
            </div>
            <div class="header-actions grouped">
              <div class="action-group track-actions" aria-label="Track actions">
                <button
                  class="share-track-btn ui-control"
                  :disabled="copyingLink"
                  v-tooltip="privateTrack ? 'Private track. Copying the link won’t grant access.' : copyingLink ? 'Copying...' : 'Copy shareable link'"
                  aria-label="Share track"
                  @click="shareTrack"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                  >
                    <path
                      d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.53 1.53"
                    />
                    <path
                      d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.53-1.53"
                    />
                  </svg>
                <span>{{ linkCopied ? "Copied" : "Share" }}</span>
                </button>
                <button
                  v-if="isOwner && featureFlags.isEditorEnabled"
                  class="edit-track-geometry-btn ui-control"
                  v-tooltip="'Edit route points and details'"
                  aria-label="Edit route"
                  @click="goToEditor"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path
                      d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"
                    />
                    <path
                      d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"
                    />
                  </svg>
                <span>Edit route</span>
                </button>
                <div class="relative" @keydown.esc.capture.stop.prevent="closeMoreActions">
                  <button
                    ref="moreActionsButton"
                    type="button"
                    class="more-track-actions ui-control"
                    aria-label="More track actions"
                    :aria-expanded="showMoreActions"
                    aria-controls="secondary-track-actions"
                    data-hint-placement="sheet"
                    v-tooltip="showMoreActions ? undefined : isOwner ? 'Distance markers, Export GPX, Delete track' : 'Distance markers, Export GPX'"
                    @click="showMoreActions = !showMoreActions"
                  >
                    <Ellipsis :size="18" aria-hidden="true" />
                    <span>More</span>
                  </button>
                </div>
              </div>
              <div class="action-group panel-actions" aria-label="Panel layout controls">
                <button
                  class="collapse-toggle-btn ui-control" data-hint-placement="sheet"
                  v-tooltip="'Collapse panel'"
                  aria-label="Collapse panel"
                  @click="toggleCollapse"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path
                      d="M7.41,8.58L12,13.17L16.59,8.58L18,10L12,16L6,10L7.41,8.58Z"
                    />
                  </svg>
                </button>
                <button
                  class="close-button ui-control"
                  v-tooltip="'Close panel'"
                  aria-label="Close panel"
                  @click="handleClose"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 16 16"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M12 4L4 12M4 4L12 12"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
              </div>
            </div>
            <div v-show="showMoreActions" ref="secondaryActions" id="secondary-track-actions" data-hint-placement="sheet" class="secondary-track-actions box-border flex w-full flex-wrap items-center gap-2 rounded-control border border-line bg-canvas p-2" role="group" aria-label="Additional track actions" @keydown.esc.capture.stop.prevent="closeMoreActions">
              <DistanceMarkersButton :enabled="distanceMarkersEnabled" :persisted="preferencePersisted" @toggle="handleDistanceMarkersToggle" />
              <button
                  class="export-gpx-btn ui-control"
                  :disabled="exportDisabled"
                  v-tooltip="
                    exportingTrack
                      ? 'Exporting...'
                      : exportCooldown > 0
                      ? `Export disabled: wait ${exportCooldown}s`
                      : 'Export track as GPX file'
                  "
                  aria-label="Export GPX"
                  @click="exportTrack"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7,10 12,15 17,10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                <span aria-live="polite">{{ exportingTrack ? "Exporting…" : exportCooldown > 0 ? `Export in ${exportCooldown}s` : "Export GPX" }}</span>
                </button>
              <button
                  v-if="isOwner"
                  class="delete-track-btn ui-control"
                  v-tooltip="'Delete track permanently'"
                  aria-label="Delete track"
                  @click="confirmDelete"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                    <path d="M10 11v6" />
                    <path d="M14 11v6" />
                    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                  </svg>
                <span>Delete track</span>
                </button>
              <p v-if="exportError" role="alert" class="m-0 basis-full text-sm text-danger">{{ exportError }}</p>
            </div>
            <p v-if="privateTrack" class="m-0 basis-full text-sm text-muted" role="status">
              <template v-if="linkCopied">Link copied. The track is still private.</template>
              <template v-else><strong>Private</strong> · A link won’t grant access.</template>
            </p>
            <span v-else role="status" class="sr-only">{{ linkCopied ? "Track link copied" : "" }}</span>
          </div>

          <p v-if="shareError" role="alert" class="my-2 text-sm text-danger">{{ shareError }}</p>
        </div>
          <div class="track-overview">
            <div class="overview-stats">
              <StatisticsPanel
                :track="track"
                :is-owner="isOwner"
                :speed-unit="speedUnit"
                :formatted-distance="formattedDistance"
                :formatted-duration="formattedDuration"
                :formatted-moving-avg-speed="formattedMovingAvgSpeed"
                :formatted-moving-avg-pace="formattedMovingAvgPace"
                @speed-unit-change="setSpeedUnit"
              />
            </div>
            <ElevationPanel
              :track="track"
              :is-owner="isOwner"
              :coordinate-data="coordinateData"
              :parsed-time-data="parsedTimeData"
              :chart-mode="chartMode"
              :chart-update-key="chartUpdateKey"
              :distance-unit="distanceUnit"
              :is-polling-for-elevation="isPollingForElevation"
              :enriching-elevation="enrichingElevation"
              @force-enrich-elevation="forceEnrichElevation"
              @stop-elevation-polling="stopElevationPolling"
              @chart-mode-change="chartMode = $event"
              @chart-point-hover="(payload) => emit('chart-point-hover', payload)"
              @chart-point-leave="(payload) => emit('chart-point-leave', payload)"
              @chart-point-click="(payload) => emit('chart-point-click', payload)"
            />
            <div v-if="track.description || isOwner" class="track-note">
              <!-- Description Edit Mode -->
              <div
                v-if="isEditingDescription"
                class="description-edit-block"
                @mousedown.stop
                @mouseup.stop
                @click.stop
                @dblclick.stop
                @selectstart.stop
                @dragstart.prevent
              >
                <textarea
                  ref="descriptionTextarea"
                  v-model="editedDescription"
                  :readonly="savingDescription"
                  :aria-busy="savingDescription"
                  :aria-invalid="!!descriptionError"
                  :aria-describedby="descriptionError ? 'track-description-error' : undefined"
                  aria-keyshortcuts="Control+Enter Meta+Enter"
                  class="edit-description-input ui-field"
                  aria-label="Track description"
                  placeholder="Add a description for this track..."
                  @keydown.enter="handleDescriptionKey"
                  @keydown.esc.stop="!$event.isComposing && cancelEditDescription()"
                  @mousedown.stop
                  @mouseup.stop
                  @click.stop
                  @dblclick.stop
                  @selectstart.stop
                  @dragstart.prevent
                />
                <div
                  class="edit-description-actions"
                  @mousedown.stop
                  @mouseup.stop
                  @click.stop
                  @dblclick.stop
                  @selectstart.stop
                  @dragstart.prevent
                >
                  <TrackActionButton action="save" :loading="savingDescription"
                    hint="Save description · Ctrl or ⌘ + Enter"
                    :disabled="savingDescription"
                    class="save-btn"
                    @click="saveDescription"
                  >

                    {{ savingDescription ? "Saving..." : "Save" }}
                  </TrackActionButton>
                  <TrackActionButton action="cancel"
                    :disabled="savingDescription"
                    class="cancel-btn"
                    @click="cancelEditDescription"
                  >

                    Cancel
                  </TrackActionButton>
                </div>
                <div v-if="descriptionError" id="track-description-error" role="alert" class="edit-description-error">
                  {{ descriptionError }}
                </div>
              </div>

              <!-- Description Display Mode -->
              <div
                v-else-if="track.description"
                class="track-description-block"
                :class="{ editable: isOwner }"
              >
                <div class="description-content">
                  <p
                    v-if="track.description"
                    class="track-description-text"
                    v-html="processedDescription"
                  />

                </div>
                <TrackActionButton ref="editDescriptionButton" action="edit" :label="track.description ? 'Edit description' : 'Add description'"
                  v-if="isOwner"
                  class="edit-description-btn" data-hint-placement="below"
                  :hint="
                    track.description ? 'Edit description' : 'Add description'
                  "
                  @click.stop="startEditDescription"
                >

                </TrackActionButton>
              </div>
              <button ref="editDescriptionButton" v-if="isOwner && !track.description && !isEditingDescription" type="button" class="mb-2 min-h-11 border-0 bg-transparent px-0 text-sm text-action underline underline-offset-2" aria-label="Add description" @click="startEditDescription">Add description</button>
            </div>
          </div>

        <!-- Categories (extracted to CategoriesPanel component) -->
        <CategoriesPanel
          ref="categoryPanel"
          :key="track.id"
          :track="track"
          :is-owner="isOwner"
          :categories-list="categoriesList"
          :save-categories="handleCategoriesUpdated"
        />

        <!-- Auto Classifications -->
        <div
          v-if="
            track.auto_classifications && track.auto_classifications.length > 0
          "
          class="stats-section"
        >
          <div class="section-header-with-tooltip">
            <h3>Auto classifications</h3>
            <span
              class="info-icon"
              tabindex="0"
              v-tooltip="'Track types automatically classified by the system based on track characteristics'"
              aria-label="Track types automatically classified by the system based on track characteristics"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </span>
          </div>
          <div class="auto-classifications">
            <span
              v-for="classification in track.auto_classifications"
              :key="classification"
              class="classification-tag track-tag track-tag-auto"
            >
              {{ formatClassification(classification) }}
            </span>
          </div>
        </div>

        <!-- Slope Analysis Section -->
        <div
          v-if="hasSlopeData"
          class="stats-section"
          data-testid="slope-section"
        >
          <h3 data-testid="slope-analysis-title">Slope Analysis</h3>
          <div class="slope-stats-grid" data-testid="slope-stats-grid">
            <div
              v-if="track.slope_max !== undefined && track.slope_max !== null"
              class="stat-item"
              data-testid="max-uphill-slope"
            >
              <span class="stat-label">Max uphill slope</span>
              <span class="stat-value"
                >+{{ Math.abs(track.slope_max).toFixed(1) }}%</span
              >
            </div>
            <div
              v-if="track.slope_min !== undefined && track.slope_min !== null"
              class="stat-item"
              data-testid="max-downhill-slope"
            >
              <span class="stat-label">Max downhill slope</span>
              <span class="stat-value">{{ track.slope_min.toFixed(1) }}%</span>
            </div>
            <div
              v-if="track.slope_avg !== undefined && track.slope_avg !== null"
              class="stat-item"
              data-testid="avg-slope"
            >
              <span class="stat-label">Avg slope</span>
              <span class="stat-value"
                >{{ track.slope_avg >= 0 ? "+" : ""
                }}{{ track.slope_avg.toFixed(1) }}%</span
              >
            </div>
            <div
              v-if="slopeDistributionStats.uphillPercent !== undefined"
              class="stat-item"
              data-testid="uphill-distance"
            >
              <span class="stat-label">Uphill distance</span>
              <span class="stat-value"
                >{{ slopeDistributionStats.uphillPercent.toFixed(1) }}%</span
              >
            </div>
            <div
              v-if="slopeDistributionStats.steepUphillPercent !== undefined"
              class="stat-item"
              data-testid="steep-uphill"
            >
              <span class="stat-label">Steep uphill (>8%)</span>
              <span class="stat-value"
                >{{
                  slopeDistributionStats.steepUphillPercent.toFixed(1)
                }}%</span
              >
            </div>
            <div
              v-if="slopeDistributionStats.steepDownhillPercent !== undefined"
              class="stat-item"
              data-testid="steep-downhill"
            >
              <span class="stat-label">Steep downhill (&lt;-8%)</span>
              <span class="stat-value"
                >{{
                  slopeDistributionStats.steepDownhillPercent.toFixed(1)
                }}%</span
              >
            </div>
          </div>
        </div>

        <!-- Track Metadata (extracted to TrackInfoPanel) -->
        <TrackInfoPanel :track="track" />
      </div>
      <!-- End collapsible-content -->
    </div>
  </div>
</template>

<script setup>
import TrackActionButton from "./TrackActionButton.vue";
import { useFeatureFlagsStore } from "../stores/featureFlags";
const featureFlags = useFeatureFlagsStore();
import { TRACK_CATEGORIES } from "../domain/trackCategories";
import { validateTrackName, validateTrackDescription } from "../domain/trackMetadata";
import {
  ref,
  computed,
  nextTick,
  watch,
  onActivated,
  onDeactivated,
  onMounted,
  onUnmounted,
} from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from "vue-router";
import { useResizeObserver } from "@vueuse/core";
import { Ellipsis, Expand, Shrink } from "lucide-vue-next";
import Multiselect from "@vueform/multiselect";
import "@vueform/multiselect/themes/default.css";
import ElevationChart from "./ElevationChart.vue";
import {
  formatDuration as utilFormatDuration,
  formatDistance,
  convertUrlsToLinks,
  formatDateTime,
} from "../utils/format";
import { getSessionId, sessionHeaders } from "../utils/session";
import {
  validateSpeedData,
  formatSpeed,
  formatPace,
  calculatePaceFromSpeed,
} from "../utils/format";
import { useTracks } from "../composables/useTracks";
import { useUnitsStore } from "../stores/units.js";
import { events } from "../events";
import { useMemoizedComputed } from "../composables/useMemoization";
import { clearCacheByPattern } from "../composables/useMemoization";
import { useElevationEnrichment } from "../composables/useElevationEnrichment";
import { http } from "../http-instance";
import { useToastStore } from "@/stores/toast";
import { useConfirm } from "../composables/useConfirm";
import CategoriesPanel from "./TrackDetailPanel/CategoriesPanel.vue";
import ElevationPanel from "./TrackDetailPanel/ElevationPanel.vue";
import DistanceMarkersButton from "./TrackDetailPanel/DistanceMarkersButton.vue";
import StatisticsPanel from "./TrackDetailPanel/StatisticsPanel.vue";
import TrackInfoPanel from "./TrackDetailPanel/TrackInfoPanel.vue";

const showMoreActions = ref(false);
const moreActionsButton = ref(null);
const secondaryActions = ref(null);
function handleMoreActionsKeyDown(event) {
  if (!showMoreActions.value || !panelActive) return;
  const target = event.target;
  if (!(target instanceof Element) || !flyoutContent.value?.contains(target)) return;
  if (event.key === "Tab") {
    const first = secondaryActions.value?.querySelector("button:enabled");
    if (target === moreActionsButton.value && !event.shiftKey && first) {
      event.preventDefault();
      first.focus();
    } else if (target === first && event.shiftKey) {
      event.preventDefault();
      moreActionsButton.value?.focus();
    }
    return;
  }
  if (event.key !== "Escape" || !target.closest(".track-name-block")) return;
  event.preventDefault();
  event.stopPropagation();
  closeMoreActions();
}
watch(showMoreActions, (open) => {
  // Run before document-level hint and page shortcuts for this disclosure only.
  if (open) window.addEventListener("keydown", handleMoreActionsKeyDown, true);
  else window.removeEventListener("keydown", handleMoreActionsKeyDown, true);
});
onUnmounted(() => window.removeEventListener("keydown", handleMoreActionsKeyDown, true));
function closeMoreActions() {
  showMoreActions.value = false;
  moreActionsButton.value?.focus();
}

const props = defineProps({
  track: {
    type: Object,
    required: true,
  },
  isOwner: {
    type: Boolean,
    default: false,
  },
  sessionId: {
    type: String,
    default: "",
  },
  distanceMarkersEnabled: { type: Boolean, default: true },
  preferencePersisted: { type: Boolean, default: true },
  coordinateData: {
    type: Array,
    default: () => [],
  },
});

const emit = defineEmits([
  "close",
  "description-updated",
  "name-updated",
  "categories-updated",
  "distance-markers-updated",
  "deleted",
  "chart-point-hover",
  "chart-point-leave",
  "chart-point-click",
]);
const route = useRoute();
const router = useRouter();
const isClosing = ref(false);
const isCollapsed = ref(false);
// Use global unit management
const unitsStore = useUnitsStore();
const speedUnit = computed(() => unitsStore.speedUnit);
const distanceUnit = computed(() => unitsStore.distanceUnit);
const paceUnit = computed(() => unitsStore.paceUnit);
const { setSpeedUnit, convertPace } = unitsStore;
// Use toast notifications
const toastStore = useToastStore();
const { showToast } = toastStore;
// Use confirm dialogs
const { showConfirm } = useConfirm();

const categoriesList = TRACK_CATEGORIES;
const chartMode = ref("elevation");
const chartUpdateKey = ref(Date.now()); // Force chart updates
const flyoutContent = ref(null);
const descriptionTextarea = ref(null);
const nameInput = ref(null);
const editNameButton = ref(null);
const titleText = ref(null);
const titleExpanded = ref(false);
const titleOverflows = ref(false);

function measureTitle() {
  const title = titleText.value;
  if (!title?.clientWidth) return;
  const lineHeight = parseFloat(getComputedStyle(title).lineHeight);
  titleOverflows.value = title.scrollHeight > 2 * lineHeight + 1;
  if (!titleOverflows.value) titleExpanded.value = false;
}

// Turning a clipped title into an expander changes its own available width.
useResizeObserver(titleText, () => requestAnimationFrame(measureTitle));
watch(() => props.track?.name, () => {
  titleExpanded.value = false;
  measureTitle();
}, { flush: "post" });
const editDescriptionButton = ref(null);

const track = ref(props.track);
const privateTrack = computed(() => track.value?.is_public === false);
let actionGeneration = 0;
let panelActive = true;
let closeTimer = null;
function cancelPendingClose() {
  if (closeTimer !== null) clearTimeout(closeTimer);
  closeTimer = null;
}
function isCurrentAction(generation, id) {
  return generation === actionGeneration && props.track?.id === id;
}

// Elevation enrichment + polling (extracted to composables/useElevationEnrichment)
const {
  enrichingElevation,
  enrichmentPollingInterval,
  isPollingForElevation,
  startElevationPolling,
  stopElevationPolling,
  pollForElevationData,
  forceEnrichElevation,
} = useElevationEnrichment({
  track,
  chartUpdateKey,
  hasElevationData: () => hasElevationData.value,
  sessionId: () => props.sessionId,
  showConfirm,
  showToast,
});

// --- Name editing state ---
const isEditingName = ref(false);
const editedName = ref("");
const savingName = ref(false);
const nameError = ref("");

// Reset panel state on mount to fix re-opening issues
onMounted(() => {
  isClosing.value = false;
  isCollapsed.value = false;

  // Do not auto-start polling on mount by default to avoid unnecessary repeated requests.
  // Polling is started manually via the 'Force update elevation' control or when the backend explicitly indicates in-progress state.
});

// NOTE: We do not auto-start polling on component activation.

// Cleanup on unmount
onUnmounted(() => {
  panelActive = false;
  actionGeneration++;
  cancelPendingClose();
  stopElevationPolling();
  // Clear export cooldown timer if active
  if (exportCooldownInterval) {
    clearInterval(exportCooldownInterval);
    exportCooldownInterval = null;
  }
  // Remove stop polling listener
  events.off("stop-elevation-polling", stopElevationPolling);
});

onActivated(() => { panelActive = true; });
onDeactivated(() => {
  panelActive = false;
  showMoreActions.value = false;
  isEditingName.value = false;
  isEditingDescription.value = false;
  cancelPendingClose();
  isClosing.value = false;
  stopElevationPolling();
});

// Listen for signal from parent (TrackView) to stop polling when deactivating
onMounted(() => {
  events.on("stop-elevation-polling", stopElevationPolling);
});

// Reset panel state when track changes
watch(
  () => props.track?.id,
  () => {
    actionGeneration++;
    cancelPendingClose();
    isEditingName.value = false;
    isEditingDescription.value = false;
    savingName.value = false;
    savingDescription.value = false;
    deletingTrack.value = false;
    exportingTrack.value = false;
    exportError.value = "";
    nameError.value = "";
    descriptionError.value = "";
    showMoreActions.value = false;
    isClosing.value = false;
    isCollapsed.value = false;
  }
);

// Reset panel state when returning to track view (handles same track re-opening)
watch(
  () => route.path,
  (newPath) => {
    if (newPath && newPath.startsWith("/track/")) {
      isClosing.value = false;
      isCollapsed.value = false;
    }
  }
);

// --- Description editing state ---
const isEditingDescription = ref(false);
const editedDescription = ref("");
const savingDescription = ref(false);
const descriptionError = ref("");
const categoryPanel = ref(null);
const savingDetails = computed(() => savingName.value || savingDescription.value || categoryPanel.value?.saving);
const unsavedDetails = computed(() => Boolean(
  savingDetails.value ||
  (isEditingName.value && editedName.value !== (track.value.name ?? "")) ||
  (isEditingDescription.value && editedDescription.value !== (track.value.description ?? "")) ||
  categoryPanel.value?.changed
));

watch(unsavedDetails, (dirty, _, onCleanup) => {
  if (!dirty) return;
  const warn = event => event.preventDefault();
  window.addEventListener("beforeunload", warn);
  onCleanup(() => window.removeEventListener("beforeunload", warn));
});

async function confirmLeave() {
  if (!unsavedDetails.value) return true;
  if (savingDetails.value) {
    showToast("Wait for the current save to finish.", "info");
    return false;
  }
  const discard = await showConfirm({
    title: "Discard changes?",
    message: "Leaving this track will discard your unsaved edits.",
    confirmText: "Discard changes",
    cancelText: "Keep editing",
  });
  if (!discard) {
    isCollapsed.value = false;
    await nextTick();
    const field = nameInput.value ?? descriptionTextarea.value ??
      flyoutContent.value?.querySelector('.track-category-select-inline input');
    field?.focus();
  }
  return discard;
}
onBeforeRouteLeave(confirmLeave);
onBeforeRouteUpdate((to, from) => to.params.id === from.params.id || confirmLeave());

// --- Categories state (handled by CategoriesPanel component) ---
const { updateTrackCategories } = useTracks();

function handleDistanceMarkersToggle(enabled) {
  emit("distance-markers-updated", enabled);
}

// Handle categories update from CategoriesPanel component
async function handleCategoriesUpdated(categoryValues) {
  const id = props.track.id;
  const generation = actionGeneration;
  await updateTrackCategories(id, categoryValues);
  events.emit("track-categories-updated", { trackId: id });
  if (!isCurrentAction(generation, id)) return;
  track.value = { ...track.value, categories: categoryValues };
  emit("categories-updated", categoryValues);
  if (panelActive) showToast("Categories updated", "success");
}

// --- Export state ---
const exportingTrack = ref(false);
const deletingTrack = ref(false);

// Client-side export cooldown (seconds remaining);
// value is set from server 'X-Export-Rate-Limit-Seconds' on success
// or from 'Retry-After' header when a 429 is returned.
const exportCooldown = ref(0);
let exportCooldownInterval = null;

const exportDisabled = computed(
  () => exportingTrack.value || exportCooldown.value > 0
);

function startExportCooldown(seconds) {
  if (!seconds || isNaN(seconds) || seconds <= 0) return;
  if (exportCooldownInterval) {
    clearInterval(exportCooldownInterval);
    exportCooldownInterval = null;
  }
  exportCooldown.value = seconds;
  exportCooldownInterval = setInterval(() => {
    if (exportCooldown.value <= 1) {
      clearInterval(exportCooldownInterval);
      exportCooldownInterval = null;
      exportCooldown.value = 0;
    } else {
      exportCooldown.value -= 1;
    }
  }, 1000);
}

// --- Share state ---
const copyingLink = ref(false);
const linkCopied = ref(false);
const shareError = ref("");
const exportError = ref("");
let copiedTimer;
onUnmounted(() => clearTimeout(copiedTimer));

// Computed property to safely parse time data
const parsedTimeData = computed(() => {
  const timeData = track.value?.time_data;
  if (!timeData) return [];

  if (Array.isArray(timeData)) {
    return timeData;
  }

  if (typeof timeData === "string") {
    try {
      const parsed = JSON.parse(timeData);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.warn("[TrackDetailPanel] Failed to parse time_data string:", e);
      return [];
    }
  }

  return [];
});
const hasSpeedData = useMemoizedComputed(
  (track) => {
    return (
      (track?.avg_speed !== undefined && track?.avg_speed !== null) ||
      (track?.max_speed !== undefined && track?.max_speed !== null)
    );
  },
  [() => props.track],
  {
    keyFn: (deps) =>
      `speed_${deps[0]?.id}_${deps[0]?.avg_speed}_${deps[0]?.max_speed}`,
  }
);

const hasElevationData = useMemoizedComputed(
  (track) => {
    // Check for elevation profile data (most important)
    if (track?.elevation_profile && track?.elevation_profile.length > 0) {
      return true;
    }

    // Check for meaningful elevation stats (not just zeros)
    const hasElevationGain =
      track?.elevation_gain !== undefined &&
      track?.elevation_gain !== null &&
      track?.elevation_gain > 0;
    const hasElevationLoss =
      track?.elevation_loss !== undefined &&
      track?.elevation_loss !== null &&
      Math.abs(track?.elevation_loss) > 0;

    return hasElevationGain || hasElevationLoss;
  },
  [() => props.track],
  {
    keyFn: (deps) => {
      const track = deps[0];
      if (!track) return "elevation_null";
      const profileHash = track.elevation_profile
        ? `${track.elevation_profile.length}_${JSON.stringify(
            track.elevation_profile.slice(0, 2)
          )}`
        : "null";
      return `elevation_${track.id}_${profileHash}_${track.elevation_gain}_${
        track.elevation_loss
      }_${track.elevation_enriched}_${track.elevation_enriched_at}_${
        track._lastUpdated || "0"
      }`;
    },
  }
);

const hasHeartRateData = useMemoizedComputed(
  (track) => {
    // Check for heart rate profile data
    if (track?.hr_data && track?.hr_data.length > 0) {
      return true;
    }

    // Check for meaningful heart rate stats (not just zeros)
    const hasAvgHr =
      track?.avg_hr !== undefined &&
      track?.avg_hr !== null &&
      track?.avg_hr > 0;
    const hasMaxHr =
      track?.max_hr !== undefined &&
      track?.max_hr !== null &&
      track?.max_hr > 0;

    return hasAvgHr || hasMaxHr;
  },
  [() => props.track],
  {
    keyFn: (deps) => {
      const track = deps[0];
      if (!track) return "hr_null";
      const hrDataHash = track.hr_data
        ? `${track.hr_data.length}_${JSON.stringify(track.hr_data.slice(0, 2))}`
        : "null";
      return `hr_${track.id}_${hrDataHash}_${track.avg_hr}_${track.max_hr}`;
    },
  }
);

const hasTemperatureData = useMemoizedComputed(
  (track) => {
    // Check for temperature profile data
    if (track?.temp_data && track?.temp_data.length > 0) {
      return track.temp_data.some(
        (temp) =>
          temp !== null && temp !== undefined && typeof temp === "number"
      );
    }
    return false;
  },
  [() => props.track],
  {
    keyFn: (deps) => {
      const track = deps[0];
      if (!track) return "temp_null";
      const tempDataHash = track.temp_data
        ? `${track.temp_data.length}_${JSON.stringify(
            track.temp_data.slice(0, 2)
          )}`
        : "null";
      return `temp_${track.id}_${tempDataHash}`;
    },
  }
);

const hasPaceData = useMemoizedComputed(
  (track) => {
    console.log("[TrackDetailPanel] Checking pace data for track:", track?.id, {
      paceData: track?.pace_data ? "present" : "missing",
      avgSpeed: track?.avg_speed,
      movingAvgSpeed: track?.moving_avg_speed,
    });

    // Check for backend-calculated pace data first
    if (
      track?.pace_data &&
      Array.isArray(track.pace_data) &&
      track.pace_data.length > 0
    ) {
      console.log(
        "[TrackDetailPanel] Found backend-calculated pace data:",
        track.pace_data.length,
        "points"
      );
      return true;
    }

    // Fallback: check if we have aggregate speed data that frontend can use to estimate pace
    if (track?.avg_speed && track?.avg_speed > 0) {
      console.log(
        "[TrackDetailPanel] Found avg_speed for pace calculation:",
        track.avg_speed
      );
      return true;
    }

    if (track?.moving_avg_speed && track?.moving_avg_speed > 0) {
      console.log(
        "[TrackDetailPanel] Found moving_avg_speed for pace calculation:",
        track.moving_avg_speed
      );
      return true;
    }

    console.log("[TrackDetailPanel] No suitable pace data found");
    return false;
  },
  [() => props.track],
  {
    keyFn: (deps) => {
      const [track] = deps;
      if (!track) return "pace_null";
      const paceDataHash = track.pace_data
        ? `pace_array_${track.pace_data.length}`
        : "null";
      return `pace_${track.id}_${paceDataHash}_${track.avg_speed}_${track.moving_avg_speed}`;
    },
  }
);

const hasSlopeData = computed(() => {
  const track = props.track;

  // Check for slope segments data
  if (track?.slope_segments && track?.slope_segments.length > 0) {
    const hasSlope = track.slope_segments.some(
      (segment) =>
        segment &&
        typeof segment === "object" &&
        typeof segment.slope_percent === "number"
    );
    return hasSlope;
  }

  // Check if slope metrics are available
  const hasMetrics = [track?.slope_min, track?.slope_max, track?.slope_avg].some(value => typeof value === "number" && Number.isFinite(value));
  return hasMetrics;
});

// Calculate slope distribution statistics from histogram
const slopeDistributionStats = computed(() => {
  const track = props.track;

  if (!track?.slope_histogram || !Array.isArray(track.slope_histogram)) {
    return {
      uphillPercent: undefined,
      steepUphillPercent: undefined,
      steepDownhillPercent: undefined,
    };
  }

  let totalDistance = 0;
  let uphillDistance = 0;
  let steepUphillDistance = 0; // >8%
  let steepDownhillDistance = 0; // <-8%

  track.slope_histogram.forEach((bucket) => {
    if (bucket && typeof bucket.distance_m === "number") {
      const distance = bucket.distance_m;
      const bucketFrom = bucket.bucket_from || 0;
      const bucketTo = bucket.bucket_to || 0;

      totalDistance += distance;

      // Count uphill (positive slope)
      if (bucketFrom > 0 || bucketTo > 0) {
        uphillDistance += distance;
      }

      // Count steep uphill (>8%)
      if (bucketFrom > 8) {
        steepUphillDistance += distance;
      }

      // Count steep downhill (<-8%)
      if (bucketTo < -8) {
        steepDownhillDistance += distance;
      }
    }
  });

  if (totalDistance === 0) {
    return {
      uphillPercent: undefined,
      steepUphillPercent: undefined,
      steepDownhillPercent: undefined,
    };
  }

  return {
    uphillPercent: (uphillDistance / totalDistance) * 100,
    steepUphillPercent: (steepUphillDistance / totalDistance) * 100,
    steepDownhillPercent: (steepDownhillDistance / totalDistance) * 100,
  };
});

// Combined check for elevation section visibility
const hasElevationOrHeartRateData = computed(() => {
  return (
    hasElevationData.value ||
    hasHeartRateData.value ||
    hasTemperatureData.value ||
    hasPaceData.value ||
    hasSlopeData.value
  );
});

// Dynamic chart title based on available data - memoized
const chartTitle = useMemoizedComputed(
  (hasElevation, hasHR, hasTemp, hasPace, trackName) => {
    const dataTypes = [];
    if (hasElevation) dataTypes.push("Elevation");
    if (hasHR) dataTypes.push("Heart Rate");
    if (hasTemp) dataTypes.push("Temperature");
    if (hasPace) dataTypes.push("Pace");

    if (dataTypes.length > 1) {
      return `${trackName} - ${dataTypes.join(" & ")}`;
    } else if (dataTypes.length === 1) {
      return `${trackName} - ${dataTypes[0]} Profile`;
    } else {
      return `${trackName} - Profile`;
    }
  },
  [
    () => hasElevationData.value,
    () => hasHeartRateData.value,
    () => hasTemperatureData.value,
    () => hasPaceData.value,
    () => props.track?.name || "Unnamed Track",
  ],
  {
    keyFn: (deps) => `charttitle_${deps.join("_")}`,
  }
);

// Watch for track changes
watch(
  () => props.track,
  (newTrack, oldTrack) => {
    track.value = newTrack;

    // Ensure any existing polling is stopped when track changes
    if (newTrack && newTrack.id !== oldTrack?.id) {
      stopElevationPolling();
      console.info(
        `[TrackDetailPanel] Track changed to ${newTrack.id} - auto-polling disabled (manual start only)`
      );
      // We intentionally do NOT auto-start polling. Polling should be started
      // only via explicit user action or external signals to avoid excessive background requests.
    }
  }
);

// Watch for elevation data changes in the prop (for updates from parent)
watch(
  () => [
    props.track?.elevation_enriched,
    props.track?.elevation_gain,
    props.track?.elevation_loss,
    props.track?.elevation_profile,
    props.track?.slope_segments,
    props.track?.slope_min,
    props.track?.slope_max,
  ],
  (newVals, oldVals) => {
    // Update local track if prop changed
    if (props.track && props.track !== track.value) {
      console.info(
        `[TrackDetailPanel] Data updated via prop for track ${props.track.id}`
      );

      // Force complete track update with new object reference
      track.value = { ...props.track };

      // Stop polling if elevation data is now available
      if (props.track.elevation_enriched && isPollingForElevation.value) {
        stopElevationPolling();
      }
    } else if (
      newVals &&
      oldVals &&
      JSON.stringify(newVals) !== JSON.stringify(oldVals)
    ) {
      // If the reference is the same but data changed, force reactivity
      console.info(
        `[TrackDetailPanel] Data values changed for track ${props.track?.id}`
      );
      track.value = { ...props.track };
    }
  },
  { deep: false }
);

const escapeHtml = (text) => {
  if (!text) return "";
  return text.replace(/[&<>"]/g, (char) => {
    const map = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
    };
    return map[char] || char;
  });
};

// Processed description with clickable links (escaped first for safety)
const processedDescription = computed(() => {
  if (!track.value?.description) return "";
  const escaped = escapeHtml(track.value.description);
  return convertUrlsToLinks(escaped);
});

// Distance formatting - memoized
const formattedDistance = useMemoizedComputed(
  (lengthKm, distanceUnit) => {
    if (lengthKm === undefined || lengthKm === null) {
      return "N/A";
    }
    return formatDistance(lengthKm, distanceUnit);
  },
  [() => track.value?.length_km, () => distanceUnit.value],
  {
    keyFn: (deps) => `distance_${deps[0]}_${deps[1]}`,
  }
);

// Duration formatting - memoized
const formattedDuration = useMemoizedComputed(
  (durationSeconds) => {
    return durationSeconds > 0 ? utilFormatDuration(durationSeconds) : "N/A";
  },
  [() => track.value?.duration_seconds],
  {
    keyFn: (deps) => `duration_${deps[0]}`,
  }
);

// Speed formatting - memoized
const formattedAvgSpeed = useMemoizedComputed(
  (avgSpeed, speedUnitValue) => {
    if (!validateSpeedData(avgSpeed)) return "N/A";
    return formatSpeed(avgSpeed, speedUnitValue);
  },
  [() => track.value?.avg_speed, () => speedUnit.value],
  {
    keyFn: (deps) => `avgspeed_${deps[0]}_${deps[1]}`,
  }
);

const formattedMaxSpeed = useMemoizedComputed(
  (maxSpeed, speedUnitValue) => {
    if (!validateSpeedData(maxSpeed)) return "N/A";
    return formatSpeed(maxSpeed, speedUnitValue);
  },
  [() => track.value?.max_speed, () => speedUnit.value],
  {
    keyFn: (deps) => `maxspeed_${deps[0]}_${deps[1]}`,
  }
);

// Pace formatting - memoized
const formattedAvgPace = useMemoizedComputed(
  (avgSpeed, paceUnit) => {
    if (!validateSpeedData(avgSpeed)) return "N/A";
    return calculatePaceFromSpeed(avgSpeed, paceUnit);
  },
  [() => track.value?.avg_speed, () => paceUnit.value],
  {
    keyFn: (deps) => `avgpace_${deps[0]}_${deps[1]}`,
  }
);

const formattedBestPace = useMemoizedComputed(
  (maxSpeed, paceUnit) => {
    if (!validateSpeedData(maxSpeed)) return "N/A";
    return calculatePaceFromSpeed(maxSpeed, paceUnit);
  },
  [() => track.value?.max_speed, () => paceUnit.value],
  {
    keyFn: (deps) => `bestpace_${deps[0]}_${deps[1]}`,
  }
);

// Moving speed and pace formatting - memoized
const formattedMovingAvgSpeed = useMemoizedComputed(
  (movingAvgSpeed, speedUnitValue) => {
    if (!validateSpeedData(movingAvgSpeed)) return "N/A";
    return formatSpeed(movingAvgSpeed, speedUnitValue);
  },
  [() => track.value?.moving_avg_speed, () => speedUnit.value],
  {
    keyFn: (deps) => `movingavgspeed_${deps[0]}_${deps[1]}`,
  }
);

const formattedMovingAvgPace = useMemoizedComputed(
  (movingAvgPace, paceUnit) => {
    if (
      movingAvgPace === undefined ||
      movingAvgPace === null ||
      movingAvgPace <= 0
    )
      return "N/A";
    const convertedPace = convertPace(movingAvgPace);
    if (convertedPace === null) return "N/A";
    return formatPace(convertedPace, paceUnit);
  },
  [() => track.value?.moving_avg_pace, () => paceUnit.value],
  {
    keyFn: (deps) => `movingavgpace_${deps[0]}_${deps[1]}`,
  }
);

// Elevation calculations - memoized
const elevationGain = useMemoizedComputed(
  (elevationGain, elevationLoss) => {
    if (
      elevationGain === undefined ||
      elevationGain === null ||
      elevationLoss === undefined ||
      elevationLoss === null
    ) {
      return null;
    }

    const gain = elevationGain - Math.abs(elevationLoss);
    return gain >= 0 ? `+${gain.toFixed(0)}` : gain.toFixed(0);
  },
  [() => track.value?.elevation_gain, () => track.value?.elevation_loss],
  {
    keyFn: (deps) => `elevgain_${deps[0]}_${deps[1]}`,
  }
);

// Explicit saves await persistence before publishing success.
async function persistEdit(trackId, field, value) {
  try {
    const response = await http(`/api/tracks/${trackId}/${field}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: value, session_id: props.sessionId }),
    });
    if (response.ok) return "";
    if (response.status === 403) {
      return field === "name"
        ? "You are not allowed to edit this track name."
        : "You are not allowed to edit this description.";
    }
    return field === "name"
      ? "Name not saved. Your edit is still here. Try Save again."
      : "Description not saved. Your edit is still here. Try Save again.";
  } catch {
    console.error(`Could not confirm the track ${field} update.`);
    return "Couldn’t confirm the save. Check your connection and try again.";
  }
}

function startEditName() {
  isEditingName.value = true;
  editedName.value = track.value.name || "";
  nameError.value = "";

  // Auto-focus on next tick
  nextTick(() => {
    if (nameInput.value) {
      nameInput.value.focus();
      nameInput.value.select(); // Select all text for easy replacement
    }
  });
}
function goToEditor() {
  if (!featureFlags.isEditorEnabled || !props.isOwner || !props.track?.id) return;
  router.push({ name: "TrackEdit", params: { id: props.track.id } });
}
async function confirmDelete() {
  if (deletingTrack.value || !track.value?.id) return;
  const target = track.value;
  const generation = actionGeneration;
  deletingTrack.value = true;
  try {
    const proceed = await showConfirm({
      title: "Delete Track",
      message: "Delete track? This action cannot be undone.",
      confirmText: "Delete",
      cancelText: "Cancel",
    });
    if (!proceed || !panelActive || !isCurrentAction(generation, target.id)) return;
    const res = await http(`/api/tracks/${target.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: target.name || "", session_id: props.sessionId }),
    });
    if (res.status === 204) {
      events.emit("track-deleted", { id: target.id });
      if (!panelActive || !isCurrentAction(generation, target.id)) return;
      isEditingDescription.value = false;
      categoryPanel.value?.reset();
      emit("deleted", target.id);
      emit("close");
    } else if (panelActive && isCurrentAction(generation, target.id)) {
      const message = res.status === 403 ? "You are not allowed to delete this track." :
        res.status === 404 ? "Track not found or already deleted." : "Failed to delete track.";
      showToast(message, "error");
    }
  } catch (err) {
    console.error("Delete track error", err);
    if (panelActive && isCurrentAction(generation, target.id)) showToast("Error deleting track.", "error");
  } finally {
    if (isCurrentAction(generation, target.id)) deletingTrack.value = false;
  }
}

function cancelEditName() {
  if (savingName.value) return;
  isEditingName.value = false;
  nameError.value = "";
  nextTick(() => editNameButton.value?.$el?.focus());
}

function revealEditError(input, selector) {
  nextTick(() => {
    input.value?.focus({ preventScroll: true });
    // Run after focus handling so the error remains visible in short panels.
    requestAnimationFrame(() => {
      flyoutContent.value?.querySelector(selector)?.scrollIntoView?.({ block: "end", behavior: "instant" });
    });
  });
}

async function saveName() {
  if (savingName.value) return;
  const name = editedName.value.trim();
  nameError.value = name ? validateTrackName(name) ?? "" : "Track name cannot be empty.";
  if (nameError.value) {
    revealEditError(nameInput, ".edit-name-error");
    return;
  }
  const id = track.value.id;
  const generation = actionGeneration;
  savingName.value = true;
  nameError.value = "";
  try {
    const error = await persistEdit(id, "name", name);
    if (error) {
      if (isCurrentAction(generation, id)) nameError.value = error;
      return;
    }
    events.emit("track-name-updated", { trackId: id, newName: name });
    if (!isCurrentAction(generation, id)) return;
    track.value = { ...track.value, name };
    emit("name-updated", name);
    isEditingName.value = false;
    if (panelActive) {
      showToast("Name saved", "success");
      nextTick(() => editNameButton.value?.$el?.focus());
    }
  } finally {
    if (isCurrentAction(generation, id)) {
      savingName.value = false;
      if (nameError.value) revealEditError(nameInput, ".edit-name-error");
    }
  }
}

function startEditDescription() {
  isEditingDescription.value = true;
  editedDescription.value = track.value.description || "";
  descriptionError.value = "";

  // Auto-focus and auto-resize on next tick
  nextTick(() => {
    if (descriptionTextarea.value) {
      descriptionTextarea.value.focus();
      autoResizeTextarea();
    }
  });
}

function autoResizeTextarea() {
  descriptionError.value = "";
  if (descriptionTextarea.value) {
    descriptionTextarea.value.style.height = "auto";
    descriptionTextarea.value.style.height =
      Math.min(descriptionTextarea.value.scrollHeight, 300) + "px";
  }
}

function cancelEditDescription() {
  if (savingDescription.value) return;
  isEditingDescription.value = false;
  descriptionError.value = "";
  nextTick(() => {
    const trigger = editDescriptionButton.value;
    (trigger?.$el ?? trigger)?.focus();
  });
}
function handleDescriptionKey(event) {
  if (event.isComposing || !(event.ctrlKey || event.metaKey)) return;
  event.preventDefault();
  saveDescription();
}

async function saveDescription() {
  if (savingDescription.value) return;
  descriptionError.value = validateTrackDescription(editedDescription.value) ?? "";
  if (descriptionError.value) {
    revealEditError(descriptionTextarea, ".description-edit-block");
    return;
  }
  const id = track.value.id;
  const description = editedDescription.value;
  const generation = actionGeneration;
  savingDescription.value = true;
  descriptionError.value = "";
  try {
    const error = await persistEdit(id, "description", description);
    if (error) {
      if (isCurrentAction(generation, id)) descriptionError.value = error;
      return;
    }
    events.emit("track-description-updated", { trackId: id, newDescription: description });
    if (!isCurrentAction(generation, id)) return;
    track.value = { ...track.value, description };
    emit("description-updated", description);
    isEditingDescription.value = false;
    if (panelActive) {
      showToast("Description saved", "success");
      nextTick(() => {
        const trigger = editDescriptionButton.value;
        (trigger?.$el ?? trigger)?.focus();
      });
    }
  } finally {
    if (isCurrentAction(generation, id)) {
      savingDescription.value = false;
      if (descriptionError.value) revealEditError(descriptionTextarea, ".description-edit-block");
    }
  }
}

// Utility functions - memoized for performance
// Date formatting function

function formatClassification(classification) {
  // Format classification with proper capitalization
  return classification
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function formatDataset(dataset) {
  if (!dataset) return "Unknown";

  // Handle common dataset names
  const datasetNames = {
    original_gpx: "Original GPX",
    original: "Original",
    aster30m: "ASTER 30m",
    srtm30m: "SRTM 30m",
    srtm90m: "SRTM 90m",
    mapzen: "Mapzen",
    eudem25m: "EU-DEM 25m",
    ned10m: "NED 10m",
    "open-elevation": "Open-Elevation",
  };

  return (
    datasetNames[dataset] || dataset.charAt(0).toUpperCase() + dataset.slice(1)
  );
}

// Export track as GPX
async function exportTrack() {
  if (!track.value?.id || exportingTrack.value) return;
  const target = { id: track.value.id, name: track.value.name };
  const generation = actionGeneration;

  exportError.value = "";
  exportingTrack.value = true;
  try {
    // Include session header so backend can apply per-session rate limits when available
    const headers = sessionHeaders(props.sessionId || getSessionId());

    const response = await http(`/api/tracks/${target.id}/export`, {
      headers,
    });

    // Handle rate-limited responses (HTTP 429). Show a toast and start client cooldown based on Retry-After header.
    if (response && response.status === 429) {
      if (!isCurrentAction(generation, target.id)) return;
      let retry = null;
      try {
        if (
          response &&
          response.headers &&
          typeof response.headers.get === "function"
        ) {
          retry = response.headers.get("retry-after");
        } else if (response && response.headers instanceof Map) {
          retry = response.headers.get("retry-after");
        }
      } catch (e) {
        retry = null;
      }
      const delay = Number(retry);
      const seconds = Number.isSafeInteger(delay) && delay > 0 ? delay : 10;
      startExportCooldown(seconds);
      if (panelActive) showToast(
        `Please wait ${seconds} seconds before exporting again.`,
        "error"
      );
      return;
    }

    if (!response.ok) {
      throw new Error("Failed to export track");
    }

    // Read server-provided cooldown header (if any)
    let cooldown = null;
    try {
      if (
        response &&
        response.headers &&
        typeof response.headers.get === "function"
      ) {
        cooldown =
          response.headers.get("x-export-rate-limit-seconds") ||
          response.headers.get("retry-after");
      } else if (response && response.headers instanceof Map) {
        cooldown =
          response.headers.get("x-export-rate-limit-seconds") ||
          response.headers.get("retry-after");
      }
    } catch (e) {
      cooldown = null;
    }
    const cooldownSeconds = cooldown ? parseInt(cooldown, 10) : null;

    // Get the GPX content as blob
    const blob = await response.blob();

    // Create download link
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;

    // Determine filename: prefer Content-Disposition header filename, else sanitize track name preserving Unicode.
    function sanitizeFilename(name, fallback) {
      if (!name) return fallback;
      // Normalize to decompose combined characters, if available
      const normalized =
        name && typeof name.normalize === "function"
          ? name.normalize("NFKD")
          : name;
      // Allow Unicode letters/numbers, spaces, hyphens, underscores and dots; remove other characters
      const cleaned = String(normalized)
        .replace(/[\u200B-\u200D\uFEFF]/g, "")
        .replace(/[^\p{L}\p{N}\s_.-]+/gu, "");
      const collapsed = cleaned.trim().replace(/\s+/g, "_").replace(/_+/g, "_");
      const trimmed = collapsed.replace(/^\.+|\.+$/g, "");
      return trimmed || fallback;
    }

    // Try to extract filename from Content-Disposition header
    let filename = null;
    let disposition = null;
    try {
      if (response && response.headers) {
        if (typeof response.headers.get === "function") {
          disposition = response.headers.get("content-disposition");
        } else if (response.headers instanceof Map) {
          disposition = response.headers.get("content-disposition");
        }
      }
    } catch (e) {
      disposition = null;
    }

    if (disposition) {
      const m1 = disposition.match(/filename\*=UTF-8''([^;\n]+)/i);
      const m2 = disposition.match(/filename\s*=\s*"?([^";\n]+)"?/i);
      let rawName = null;
      if (m1) rawName = decodeURIComponent(m1[1]);
      else if (m2) rawName = m2[1];
      if (rawName) {
        // Strip path and extension
        rawName = rawName
          .split("/")
          .pop()
          .replace(/\.[^.]+$/, "");
        filename = sanitizeFilename(rawName, "");
      }
    }

    if (!filename) {
      const trackName = target.name || "";
      // Try robust Unicode-preserving sanitization first (may throw if Unicode property escapes are not supported)
      try {
        const alt = trackName
          ? trackName
              .replace(/[^\p{L}\p{N}\s_.-]+/gu, "")
              .trim()
              .replace(/\s+/g, "_")
          : "";
        filename = sanitizeFilename(trackName, alt) || alt;
      } catch (e) {
        // Fallback to earlier sanitizer that may strip non-ASCII but guarantees a safe name
        filename = sanitizeFilename(trackName, "");
      }
    }

    // If filename is still empty use track-id; otherwise ensure it doesn't contain path separators or unsafe chars
    if (filename) {
      const unsafe = /[<>:"/\\|?*\x00-\x1F]/;
      if (unsafe.test(filename)) {
        const cleaned2 = filename
          .replace(/[<>:"/\\|?*\x00-\x1F]+/g, "")
          .replace(/\s+/g, "_");
        filename = cleaned2 || `track-${target.id}`;
      }
    } else {
      filename = `track-${target.id}`;
    }

    link.download = `${filename}.gpx`;

    // Trigger download
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    // Clean up
    window.URL.revokeObjectURL(url);

    // Start client cooldown if server provided one
    if (isCurrentAction(generation, target.id) && cooldownSeconds && !isNaN(cooldownSeconds) && cooldownSeconds > 0) {
      startExportCooldown(cooldownSeconds);
    }
  } catch (error) {
    console.error("Export failed:", error);
    if (isCurrentAction(generation, target.id)) exportError.value = "Could not export GPX. Select Export GPX to try again.";
  } finally {
    if (isCurrentAction(generation, target.id)) exportingTrack.value = false;
  }
}

// Share track link
async function shareTrack() {
  if (!track.value?.id) return;

  copyingLink.value = true;
  shareError.value = "";
  linkCopied.value = false;
  clearTimeout(copiedTimer);
  const url = `${window.location.origin}/track/${track.value.id}`;
  try {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const field = document.createElement("textarea");
      field.value = url;
      field.className = "sr-only";
      const previous = document.activeElement;
      document.body.appendChild(field);
      try {
        field.select();
        if (!document.execCommand("copy")) throw new Error("Copy was declined");
      } finally {
        field.remove();
        if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
      }
    }
    linkCopied.value = true;
    copiedTimer = setTimeout(() => { linkCopied.value = false; }, 2500);
  } catch {
    shareError.value = "Could not copy. Copy the link from the address bar.";
  } finally {
    copyingLink.value = false;
  }
}

function handleClose() {
  if (isClosing.value) return;
  // Keep the panel visible until the route guard has resolved.
  if (unsavedDetails.value) return emit("close");
  const id = track.value?.id;
  const generation = actionGeneration;
  isClosing.value = true;
  // Stop any ongoing polling
  stopElevationPolling();
  closeTimer = setTimeout(() => {
    closeTimer = null;
    if (panelActive && isCurrentAction(generation, id)) emit("close");
  }, 300); // Match this with CSS transition duration
}

function toggleCollapse() {
  isCollapsed.value = !isCollapsed.value;
}

// Touch handling state
const touchStartY = ref(0);
const touchStartScrollTop = ref(0);

// Prevent scroll propagation to the map behind
function handleWheel(event) {
  // Allow wheel events to bubble up only if the flyout-content can't scroll
  if (!flyoutContent.value) return;

  const { scrollTop, scrollHeight, clientHeight } = flyoutContent.value;
  const isAtTop = scrollTop === 0;
  const isAtBottom = scrollTop + clientHeight >= scrollHeight;

  // Prevent propagation if scrolling within bounds
  if ((!isAtTop && event.deltaY < 0) || (!isAtBottom && event.deltaY > 0)) {
    event.stopPropagation();
  }
}

function handleContentFocus(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement) || window.innerWidth < 900) return;
  // Native keyboard scrolling can leave controls behind a sticky header.
  requestAnimationFrame(() => {
    const content = flyoutContent.value;
    const header = content?.querySelector(".track-header");
    if (!content?.isConnected || !header || document.activeElement !== target || header.contains(target)) return;
    if (getComputedStyle(header).position !== "sticky") return;
    const covered = header.getBoundingClientRect().bottom + 8 - target.getBoundingClientRect().top;
    if (covered > 0) content.scrollBy({top: -covered, behavior: "instant"});
  });
}

function handleContentWheel(event) {
  // Always stop propagation for content area
  event.stopPropagation();
}

// Touch event handlers for mobile devices
function handleTouchStart(event) {
  // Record the initial touch position and scroll position
  if (flyoutContent.value && event.touches.length === 1) {
    touchStartY.value = event.touches[0].clientY;
    touchStartScrollTop.value = flyoutContent.value.scrollTop;
  }
}

function handleTouchMove(event) {
  // Prevent default only if we're at the scroll boundaries
  if (!flyoutContent.value || event.touches.length !== 1) return;

  const touchY = event.touches[0].clientY;
  const touchDeltaY = touchStartY.value - touchY;
  const { scrollTop, scrollHeight, clientHeight } = flyoutContent.value;

  const isAtTop = scrollTop === 0;
  const isAtBottom = scrollTop + clientHeight >= scrollHeight - 1; // -1 for rounding

  // Prevent propagation if scrolling within bounds
  if ((!isAtTop || touchDeltaY > 0) && (!isAtBottom || touchDeltaY < 0)) {
    event.stopPropagation();
  }
}

function handleTouchEnd(event) {
  // Reset touch tracking
  touchStartY.value = 0;
  touchStartScrollTop.value = 0;
}

function handleContentTouchMove(event) {
  // Always stop propagation for content area to prevent map interaction
  if (!flyoutContent.value) return;

  const { scrollTop, scrollHeight, clientHeight } = flyoutContent.value;
  const canScroll = scrollHeight > clientHeight;

  if (canScroll) {
    // Let the content scroll naturally, but prevent map interaction
    event.stopPropagation();
  } else {
    // If content can't scroll, prevent the touch event entirely
    event.preventDefault();
    event.stopPropagation();
  }
}

// Watch for changes in editedDescription to auto-resize textarea
watch(editedDescription, () => {
  nextTick(() => {
    autoResizeTextarea();
  });
});

// Watch for track changes to set appropriate chart mode
watch(
  () => props.track,
  (newTrack) => {
    if (newTrack) {
      // Set chart mode based on available data
      const hasElevation = hasElevationData.value;
      const hasHR = hasHeartRateData.value;
      const hasTemp = hasTemperatureData.value;
      const hasPace = hasPaceData.value;
      const hasSlope = hasSlopeData.value;

      if (import.meta.env.DEV) {
        console.log("[TrackDetailPanel] Chart mode logic:", {
          currentMode: chartMode.value,
          hasElevation,
          hasSlope,
          hasHR,
          hasTemp,
          hasPace,
        });
      }

      if (hasElevation && (hasHR || hasTemp || hasPace)) {
        // If elevation and at least one other type are available, keep current mode or default to 'both'
        if (
          ![
            "elevation",
            "pulse",
            "temperature",
            "pace",
            "elevation-with-slope",
            "both",
          ].includes(chartMode.value)
        ) {
          chartMode.value = "both";
        }
      } else if (hasElevation && hasSlope) {
        // If we have both elevation and slope, only set elevation-with-slope if no valid mode is set
        if (!["elevation", "elevation-with-slope"].includes(chartMode.value)) {
          chartMode.value = "elevation-with-slope";
        }
      } else if (hasElevation) {
        if (!["elevation"].includes(chartMode.value)) {
          chartMode.value = "elevation";
        }
      } else if (hasHR) {
        chartMode.value = "pulse";
      } else if (hasTemp) {
        chartMode.value = "temperature";
      } else if (hasPace) {
        chartMode.value = "pace";
      }

      if (import.meta.env.DEV) {
        console.log("[TrackDetailPanel] Final chart mode:", chartMode.value);
      }
    }
  },
  { immediate: true }
);

// Expose methods for testing
defineExpose({
  pollForElevationData,
  startElevationPolling,
  stopElevationPolling,
  isPollingForElevation,
  enrichmentPollingInterval,
});
</script>

<style scoped>
.track-detail-flyout {
  anchor-name: --track-sheet;
  position: fixed;
  inset-inline-start: 0;
  inset-inline-end: 0;
  inset-block-end: 0;
  z-index: 1001;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-block-end: 0;
  border-radius: 12px 12px 0 0;
  box-shadow: 0 -2px 12px #162b4814;
  padding: 16px 0 0;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  margin: 0;
  min-height: 200px;
  max-height: 50dvh;
  display: flex;
  flex-direction: column;
  color: var(--color-ink);
  box-sizing: border-box;
  /* Prevent touch actions from propagating to map */
  touch-action: none;
}

.track-detail-flyout.closing {
  transform: translateY(100%);
  opacity: 0;
}

.track-detail-flyout.collapsed {
  min-height: 0px;
  max-height: 0px;
  padding: 0;
  overflow: visible;
}

.flyout-content {
  width: 100%;
  max-width: 100%;
  margin: 0;
  padding: 0 16px 24px;
  box-sizing: border-box;
  overflow-y: auto;
  flex: 1;
  /* Allow vertical scrolling only within content */
  touch-action: pan-y;
  /* Enable momentum scrolling on iOS */
  -webkit-overflow-scrolling: touch;
}

.track-detail-flyout.collapsed .flyout-content {
  padding: 0;
  overflow: clip;
  max-height: 0;
  min-height: 0;
  height: 0;
  opacity: 0;
}

.track-detail-flyout.collapsed .flyout-content * {
  margin: 0 !important;
  padding: 0 !important;
}

/* Custom scrollbar styling */
.flyout-content::-webkit-scrollbar {
  width: 6px;
}

.flyout-content::-webkit-scrollbar-track {
  background: transparent;
}

.flyout-content::-webkit-scrollbar-thumb {
  background: oklch(0% 0 none / 0.2);
  border-radius: 3px;
}

@media (hover: hover) and (pointer: fine) {
  .flyout-content::-webkit-scrollbar-thumb:hover {
    background: oklch(0% 0 none / 0.3);
  }
}

.panel-controls-tab {
  position: fixed;
  inset-block-end: 16px;
  inset-inline-end: 16px;
  z-index: 1300; /* Same as TrackFilterControl */
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  box-shadow: var(--control-shadow);
  display: flex;
  align-items: center;
  justify-content: center;
  /* Force layer creation for better rendering */
  transform: translateZ(0);
  will-change: transform;
}

@media (hover: hover) and (pointer: fine) {
  .panel-controls-tab:hover {
    /* Keep subtle transform but avoid highlighting the whole tab area
       — highlight will be applied to the inner button for consistency */
    transform: translateY(-1px);
  }
}

.collapse-toggle-btn {
  /* Match sizing, padding and hover area to other icon buttons like .close-button */
  background: none;
  border: none;
  cursor: pointer;
  color: var(--color-muted);
  padding: 6px;
  border-radius: var(--radius-control);
  display: flex;
  align-items: center;
  justify-content: center;
  user-select: none;
  box-sizing: border-box;
  min-width: 44px;
  height: 44px;
}

/* When the collapse button is inside the floating tab, keep it small and centered */
.panel-controls-tab .collapse-toggle-btn {
  width: 44px;
  height: 44px;
  padding: 6px;
}

.close-button {
  background: none;
  border: none;
  cursor: pointer;
  color: var(--color-muted);
  padding: 6px;
  border-radius: var(--radius-control);
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  height: 44px;
  box-sizing: border-box;
}

@media (hover: hover) and (pointer: fine) {
  .close-button:hover {
    background: var(--color-canvas);
    color: var(--color-ink);

  }

  .collapse-toggle-btn:hover {
    /* Neutral, subtle highlight to match other icon buttons */
    background: oklch(0% 0 none / 0.06);
    color: var(--color-ink);

  }
}

.collapse-toggle-btn:active {
  transform: scale(0.95);
}

.close-button:active {
  transform: scale(0.95);
}

/* Track Header */
.track-header {
  margin-block-end: 20px;
  position: relative;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.header-actions.grouped {
  gap: 16px;
}

.header-actions svg {
  inline-size: 18px;
  block-size: 18px;
  flex-shrink: 0;
}

.header-actions .action-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header-actions .divider {
  width: 1px;
  align-self: stretch;
  background: linear-gradient(
    to bottom,
    oklch(0% 0 none / 0.08),
    oklch(0% 0 none / 0.15),
    oklch(0% 0 none / 0.08)
  );
  border-radius: 1px;
}

.track-actions .ui-control {
  color: var(--color-muted);
}
.track-actions .ui-control:is(:focus-visible, [aria-expanded="true"]) {
  background: var(--color-soft);
}
@media (hover: hover) {
  .track-actions .ui-control:hover:not(:disabled) { color: var(--color-action); }
}

.export-gpx-btn {
  background: none;
  border: none;
  color: var(--color-muted);
  cursor: pointer;
  padding: 6px;
  border-radius: var(--radius-control);
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  height: 44px;
}

@media (hover: hover) and (pointer: fine) {
  .export-gpx-btn:hover {
    background: color-mix(in oklch, var(--color-action) 10%, transparent);
    color: var(--color-action);

  }
}

.export-gpx-btn:active {
  transform: scale(0.95);
}

.export-gpx-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  transform: none;
}

.delete-track-btn {
  background: none;
  border: none;
  color: var(--color-danger);
  cursor: pointer;
  padding: 6px;
  border-radius: var(--radius-control);
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  height: 44px;
}

@media (hover: hover) and (pointer: fine) {
  .delete-track-btn:hover {
    background: color-mix(in oklch, var(--color-danger) 10%, transparent);
    color: var(--color-danger);

  }
}

.delete-track-btn:active {
  transform: scale(0.95);
}

.delete-track-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  transform: none;
}

.track-header h2 {
  margin: 0 0 8px 0;
  font-size: 1.40625rem;
  color: var(--color-ink);
  font-weight: 600;
}

/* Track Name */
.track-name-block {
  position: relative;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-block-end: 12px;
}

.title-with-edit {
  display: flex;
  align-items: center;
  gap: 8px;
}

.track-header .title-with-edit h2 {
  margin: 0;
  line-height: 1.2;
  font-size: 1.40625rem;
  color: var(--color-ink);
  font-weight: 600;
}

.track-name-block .header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* Name Edit Mode */
.name-edit-block {
  padding: 0;
  margin: 0 0 16px;
}

.edit-name-input {
  width: 100%;
  font-size: 1rem;
  font-weight: 500;
  color: var(--color-ink);
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: 8px;
  padding: 8px 12px;
  margin-block-end: 16px;
  font-family: inherit;
  box-sizing: border-box;
  transition:
    border-color 0.2s var(--ease-out, ease-out),
    box-shadow 0.2s var(--ease-out, ease-out);
}

.edit-name-input:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
  border-color: var(--color-action);
}

.edit-name-actions {
  display: flex;
  gap: 12px;
  margin-block-end: 0;
}

.edit-name-error {
  color: var(--color-danger);
  font-size: 0.9em;
  margin-block-start: 8px;
  padding: 8px 12px;
  background: color-mix(in oklch, var(--color-danger) 6%, var(--color-surface));
  border-radius: var(--radius-control);
  border: 1px solid var(--color-danger);
  display: flex;
  align-items: center;
  gap: 8px;
}

/* Track Description */
.track-description-block {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 0;
  margin: 0 0 16px;
  position: relative;
}
.description-content {
  flex: 1;
  min-inline-size: 0;
}

.track-description-text {
  color: var(--color-muted);
  font-size: 0.9375rem;
  line-height: 1.6;
  margin: 0;
  word-break: break-word;
  white-space: pre-wrap;
}

.description-edit-block {
  padding: 0;
  margin: 0 0 16px;
}

.edit-description-input {
  width: 100%;
  min-height: 80px;
  max-height: 300px;
  border-radius: 8px;
  border: 1px solid var(--color-line);
  padding: 8px 12px;
  font-size: 1rem;
  margin-block-end: 16px;
  resize: none;
  background: var(--color-surface);
  color: var(--color-ink);
  font-family: inherit;
  box-sizing: border-box;
  line-height: 1.5;
  overflow-y: auto;
  transition:
    border-color 0.2s var(--ease-out, ease-out),
    box-shadow 0.2s var(--ease-out, ease-out);
}

.edit-description-input:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
  border-color: var(--color-action);
}

.edit-description-input::placeholder {
  color: var(--color-muted);
  font-style: italic;
}

.edit-description-actions {
  display: flex;
  gap: 12px;
  margin-block-end: 0;
}

.edit-description-error {
  color: var(--color-danger);
  font-size: 0.9em;
  margin-block-start: 8px;
  padding: 8px 12px;
  background: color-mix(in oklch, var(--color-danger) 6%, var(--color-surface));
  border-radius: var(--radius-control);
  border: 1px solid var(--color-danger);
  display: flex;
  align-items: center;
  gap: 8px;
}

/* Stats Sections */
:deep(.stats-section) {
  margin-block-end: 24px;
  padding-block-end: 20px;
  border-block-end: 1px solid var(--color-line);
}

:deep(.stats-section:last-of-type) {
  border-block-end: none;
}

:deep(.stats-section h3) {
  margin: 0 0 12px 0;
  font-size: 1.125rem;
  color: var(--color-ink);
  font-weight: 600;
}

:deep(.section-header-with-tooltip) {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-block-end: 12px;
}

:deep(.section-header-with-tooltip h3) {
  margin: 0;
  font-size: 1.125rem;
  color: var(--color-ink);
  font-weight: 600;
}

/* The info icon renders inside CategoriesPanel and StatisticsPanel, so every
   rule here needs :deep() — without it the scoped selector never matched
   and the icon rendered as bare text with no tooltip. */
:deep(.info-icon) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--color-muted);
  cursor: help;
  opacity: 0.7;
  transition:
    opacity 0.2s var(--ease-out, ease-out),
    color 0.2s var(--ease-out, ease-out),
    background-color 0.2s var(--ease-out, ease-out);
  border-radius: 50%;
  width: 18px;
  height: 18px;
  position: relative;
}

@media (hover: hover) and (pointer: fine) {
  :deep(.info-icon:hover) {
    opacity: 1;
    color: var(--color-action-hover);
    background-color: color-mix(in oklch, var(--color-action) 10%, transparent);
  }
}

:deep(.info-icon:focus-visible) {
  outline: 2px solid var(--color-action);
  outline-offset: 2px;
  box-shadow: 0 0 0 4px color-mix(in oklch, var(--color-action) 18%, transparent);
  color: var(--color-action);
  background-color: color-mix(in oklch, var(--color-action) 8%, transparent);
}

.info-icon svg {
  pointer-events: none;
  width: 14px;
  height: 14px;
}



/* Unit and chart toggles live in StatisticsPanel, so they need :deep() for
   the same scope reason as the stat rows above. */
:deep(.section-header) {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-block-end: 16px;
}

/* Unit Toggles */
:deep(.unit-toggles) {
  display: flex;
  background: var(--color-canvas);
  border-radius: var(--radius-control);
  padding: 2px;
}

:deep(.unit-toggle) {
  min-block-size: 44px;
  min-inline-size: 44px;
  background: transparent;
  border: none;
  padding: 6px 12px;
  border-radius: 4px;
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  color: var(--color-muted);
}

:deep(.unit-toggle.active) {
  background: oklch(100% 0 none);
  color: var(--color-ink);
  box-shadow: 0 1px 3px oklch(0% 0 none / 0.1);
}

@media (hover: hover) and (pointer: fine) {
  :deep(.unit-toggle:hover:not(.active)) {
    background: oklch(100% 0 none / 0.7);
  }
}

:deep(.unit-toggle:active) {
  transform: scale(0.97);
}

/* Chart Toggles */
:deep(.chart-toggles) {
  display: flex;
  background: var(--color-canvas);
  border-radius: var(--radius-control);
  padding: 2px;
}

:deep(.chart-toggle) {
  min-block-size: 44px;
  min-inline-size: 44px;
  background: transparent;
  border: none;
  padding: 6px 12px;
  border-radius: 4px;
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  color: var(--color-muted);
}

:deep(.chart-toggle.active) {
  background: oklch(100% 0 none);
  color: var(--color-ink);
  box-shadow: 0 1px 3px oklch(0% 0 none / 0.1);
}

@media (hover: hover) and (pointer: fine) {
  :deep(.chart-toggle:hover:not(.active):not(:disabled)) {
    background: oklch(100% 0 none / 0.7);
  }
}

:deep(.chart-toggle:active:not(:disabled)) {
  transform: scale(0.97);
}

:deep(.chart-toggle:disabled) {
  opacity: 0.5;
  cursor: not-allowed;
}

/* Header Actions Container */
.header-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

/* Force Update Button */

/* Stop Polling Button in Header */
.stop-polling-btn-header {
  background: none;
  border: none;
  color: var(--color-danger);
  cursor: pointer;
  padding: 6px;
  border-radius: var(--radius-control);
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  height: 44px;
  box-sizing: border-box;
}

@media (hover: hover) and (pointer: fine) {
  .stop-polling-btn-header:hover {
    background: color-mix(in oklch, var(--color-danger) 10%, transparent);
    color: var(--color-danger);

  }
}

.stop-polling-btn-header:active {
  transform: scale(0.95);
}

/* Speed/Pace Grid */
:deep(.speed-pace-grid) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

/* Basic Info Grid */
:deep(.basic-info-grid) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

/* The Basic info / Elevation panels and the categories tags render inside
   CategoriesPanel and StatisticsPanel. Those child components carry their own
   scope id, so a bare selector in this scoped block never matched them and the
   stats, tabs and tags all fell back to unstyled defaults. :deep() crosses
   that boundary while keeping these rules in one place. */
:deep(.stats-section .stat-item) {
  background: var(--color-canvas);
  border-radius: var(--radius-control);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

:deep(.stats-section .stat-label) {
  font-size: 0.8125rem;
  color: var(--color-muted);
  font-weight: 500;
}

:deep(.stats-section .stat-value) {
  font-size: 1rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink);
}

/* Elevation Stats */
:deep(.stats-section .elevation-stats) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-block-start: 16px;
}

/* Slope Stats Grid */
:deep(.stats-section .slope-stats-grid) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

/* Chart Section within stats */
:deep(.stats-section .chart-section) {
  margin: 16px 0;
  border-radius: 8px;
  overflow: clip;
}

/* Heart Rate Stats */
:deep(.stats-section .hr-stats) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

/* Categories. The read-only tag list renders inside .stats-section, so the
   selector keys off that rather than a .categories-section that does not
   exist in the DOM. */
:deep(.categories) {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}



.category-tag.editable {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px 6px 12px;
  background: oklch(95.3% 0.0218 239.4);
  border: 1px solid oklch(88.5% 0.0546 243.4);
  transition:
    background-color 0.2s var(--ease-out, ease-out),
    border-color 0.2s var(--ease-out, ease-out);
}

@media (hover: hover) and (pointer: fine) {
  .category-tag.editable:hover {
    background: oklch(88.5% 0.0546 243.4);
    border-color: oklch(81.6% 0.0896 243.6);
  }
}

.remove-tag {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  background: oklch(0% 0 none / 0.1);
  border: none;
  border-radius: 50%;
  cursor: pointer;
  color: var(--color-action);
}

@media (hover: hover) and (pointer: fine) {
  .remove-tag:hover {
    background: oklch(0% 0 none / 0.2);
    transform: scale(1.1);
  }
}

.remove-tag:active {
  transform: scale(0.95);
}

.remove-tag svg {
  display: block;
}

/* Categories Inline Edit Mode */
.categories-inline-edit {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start !important; /* Align multiselect to the left, not center or stretch */
  justify-content: flex-start !important;
}

/* Size the multiselect trigger to fit its tag contents instead of stretching to container */
.categories-inline-edit .track-category-select-inline {
  width: max-content; /* shrink to content width */
  min-width: 140px; /* sensible minimum for empty state */
  max-width: 100%;
  display: inline-flex;
  align-items: center;
  align-self: flex-start !important; /* Force self-alignment to left */
  margin-inline-start: 0 !important; /* No start margin */
  margin-inline-end: auto !important; /* Push to start */
  --ms-tag-bg: oklch(69.6% 0.1491 162.5);
  --ms-tag-color: var(--color-surface);
  --ms-tag-radius: 4px;
  --ms-tag-font-size: 0.87rem;
  --ms-tag-font-weight: 600;
  font-size: 0.87rem;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: oklch(100% 0 none);
  min-height: 44px;
}

/* Mobile: fall back to full width for narrow screens */
@media (max-width: 700px) {
  .categories-inline-edit .track-category-select-inline {
    width: 100% !important;
    display: block;
  }
}

/* Mark the multiselect with a unique class for dropdown alignment */
.track-category-select-inline {
  position: relative;
}

/* Override multiselect wrapper centering - force left alignment */
/* Use :deep() to penetrate into the Multiselect component */
.categories-inline-edit
  .track-category-select-inline
  :deep(.multiselect-wrapper) {
  margin: 0 !important; /* Remove auto-centering margin */
  margin-inline-start: 0 !important;
  margin-inline-end: 0 !important;
}

/* Also target the multiselect root element itself */
.categories-inline-edit :deep(.multiselect) {
  margin: 0 !important;
  margin-inline-start: 0 !important;
  margin-inline-end: 0 !important;
}

/* The saving indicator pairs a spinner with the word "Saving...". Without an
   explicit box and flex-shrink: 0 the SVG flexes to fill the row and the text
   ends up riding along inside the rotating element. */
.saving-indicator {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.8125rem;
  color: var(--color-muted);
  padding: 4px 0;
}

:deep(.saving-indicator .spinner) {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.edit-error {
  padding: 8px 12px;
  background: color-mix(in oklch, var(--color-danger) 6%, var(--color-surface));
  border: 1px solid oklch(65.4% 0.1926 25.1);
  border-radius: var(--radius-control);
  color: var(--color-danger);
  font-size: 0.9em;
}

.auto-classifications {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}



/* Chart Section */
.chart-section {
  margin: 20px 0;
}

/* Chart Section within stats sections has different spacing */
.stats-section .chart-section {
  margin: 16px 0;
  border-radius: 8px;
  overflow: clip;
}

.elevation-profile-placeholder {
  height: 150px;
  background-color: oklch(95.5% 0 none);
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  color: var(--color-muted);
  font-style: italic;
}

:deep(.toggle-row) {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 0.95em;
  color: oklch(33.5% 0.0331 260.9);
}

:deep(.toggle-row input) {
  width: 16px;
  height: 16px;
}

/* Track Metadata — rendered by TrackInfoPanel, same scope reason as above. */
:deep(.track-metadata) {
  margin-block-start: 24px;
}

:deep(.track-metadata h3) {
  margin: 0 0 16px 0;
  font-size: 1.125rem;
  color: var(--color-ink);
  font-weight: 600;
}

:deep(.metadata-grid) {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}

:deep(.metadata-item) {
  background: var(--color-canvas);
  border-radius: var(--radius-control);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

:deep(.metadata-label) {
  font-size: 0.8125rem;
  color: var(--color-muted);
  font-weight: 500;
}

:deep(.metadata-value) {
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-ink);
}

/* Panel controls responsive adjustments */
@media (max-width: 640px) {
  .panel-controls-tab {
    inset-block-end: 12px;
    inset-inline-end: 12px;
    width: 44px;
    height: 44px;
    border-radius: 12px;
    /* Solid background for better visibility on mobile */
    background: var(--color-surface);
    backdrop-filter: none;
    border: 1px solid oklch(0% 0 none / 0.12);
    box-shadow: 0 4px 12px oklch(0% 0 none / 0.15);
  }

  .collapse-toggle-btn svg {
    width: 20px;
    height: 20px;
  }
}

/* Mobile responsiveness */
@media (max-width: 700px) {
  .track-detail-flyout {
    border-radius: 12px 12px 0 0;
    padding: 16px 0 0;
  }

  .flyout-content {
    padding: 0 16px 28px 16px;
  }

  :deep(.speed-pace-grid) {
    grid-template-columns: 1fr;
  }

  .elevation-stats {
    grid-template-columns: 1fr;
  }

  :deep(.basic-info-grid) {
    grid-template-columns: 1fr;
  }

  .hr-stats {
    grid-template-columns: 1fr;
  }

  .section-header {
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }

  .header-actions {
    align-self: flex-end;
    width: 100%;
    justify-content: flex-end;
  }

  .unit-toggles {
    align-self: flex-end;
  }
}

@media (max-width: 500px) {
  .metadata-grid {
    grid-template-columns: 1fr;
  }
}

/* Safari-specific mobile fixes */
@supports (-webkit-appearance: none) {
  @media (max-width: 640px) {
    .panel-controls-tab {
      background: var(--color-surface) !important;
      backdrop-filter: none !important;
      border: 1px solid oklch(0% 0 none / 0.12) !important;
      box-shadow: 0 4px 12px oklch(0% 0 none / 0.15) !important;
      transform: translate3d(0, 0, 0);
      backface-visibility: hidden;
      -webkit-backface-visibility: hidden;
    }
  }
}

/* Keep the same touch target in every input mode. */
@media (max-width: 640px), (pointer: coarse) {
  .close-button,
  .distance-markers-btn,
  .track-actions .ui-control,
  .export-gpx-btn,
  .collapse-toggle-btn,
  .delete-track-btn,
  .panel-controls-tab {
    min-width: 44px;
    height: 44px;
  }
}
.track-name-block {
  flex-wrap: wrap;
  align-items: center;
}

.title-with-edit {
  min-width: 0;
  max-width: 100%;
  flex: 1 1 240px;
}

.track-header .title-with-edit h2 {
  min-width: 0;
  overflow-wrap: anywhere;
}

.track-name-block .header-actions {
  flex: 0 0 auto;
  width: auto;
  margin-inline-start: auto;
  justify-content: flex-end;
  gap: 8px;
}

.header-actions.grouped {
  gap: 8px;
  flex-wrap: wrap;
}

.track-name-block .header-actions { flex: 1 1 100%; justify-content: space-between; }
.track-name-block .title-with-edit { flex: 1 1 100%; }
.track-title {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  text-align: start;
  border: 0;
  background: transparent;
  padding: 0;
  font: inherit;
  color: inherit;
}
button.track-title { cursor: pointer; min-height: 44px; }
button.track-title:hover { color: var(--color-action); }
.track-title-text { min-width: 0; overflow-wrap: anywhere; }
.title-clamped { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.track-name-block .track-actions .ui-control,
.secondary-track-actions .export-gpx-btn,
.secondary-track-actions .delete-track-btn { width: auto; min-height: 44px; height: auto; padding: 6px; gap: 6px; font-size: 13px; white-space: nowrap; flex-shrink: 0; }
.track-name-block .header-actions .track-actions { flex-wrap: nowrap; gap: 4px; }
.track-name-block .header-actions .panel-actions { flex-shrink: 0; gap: 0; }
.track-name-block { gap: 6px; }
.track-header { margin-block-end: 8px; }
.track-overview {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
}
.track-overview :deep(.section-header) {
  min-height: 48px;
  margin-block-end: 8px;
}
.track-overview :deep(.section-header h3) { margin: 0; }
.track-overview :deep(.stats-section) {
  padding-block-end: 0;
  border: 0;
}
.track-overview > *, .track-note { min-width: 0; }
.track-note { max-inline-size: 70ch; }
@media (min-width: 900px) {
  .flyout-content {
    max-inline-size: 1600px;
    margin-inline: auto;
    scroll-padding-block-start: 88px;
  }
  .track-header {
    position: sticky;
    inset-block-start: 0;
    z-index: 3;
    background: var(--color-surface);
    padding-block-end: 8px;
  }
  /* A deliberately expanded title must scroll with the body instead of
     consuming the reading area on short desktop windows. */
  .track-header:has(.track-title[aria-expanded="true"]) {
    position: relative;
  }
  /* Leave room for the title, retry controls and message. Only the field scrolls. */
  .description-edit-block:has(.edit-description-error) .edit-description-input {
    min-height: 44px;
    max-height: clamp(44px, 50dvh - 15rem, 300px);
    margin-block-end: 8px;
  }
  .track-overview:has(.profile-section) {
    grid-template-columns: minmax(285px, 30%) minmax(0, 1fr);
    gap: 0 24px;
    grid-template-rows: auto 1fr;
    border-block-start: 1px solid var(--color-line);
    padding-block-start: 8px;
  }
  .track-overview .profile-section {
    grid-column: 2;
    grid-row: 1 / 3;
    padding-inline-start: 24px;
    border-inline-start: 1px solid var(--color-line);
  }
  .track-overview:not(:has(.profile-section)) { max-width: 44rem; }
}
:deep(.basic-info-grid) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
:deep(.stats-section) { margin-block-end: 12px; padding-block-end: 12px; }
:deep(.stats-section .stat-item) { padding: 8px; }
@media (min-width: 760px) {
  .track-name-block .title-with-edit { flex: 1 1 240px; }
  .track-name-block .header-actions { flex: 0 0 auto; }
}

@media (min-width: 900px) and (max-height: 599px) {
  .collapsible-content:has(.edit-description-error) .track-header { position: relative; }
}

@media (max-width: 700px) {
  .track-overview { display: flex; flex-direction: column; align-items: stretch; }
  .overview-stats { display: contents; }
  .track-overview :deep(.basic-section .section-header) { margin-block-end: 0; }
  .overview-stats :deep(.stats-section:nth-child(2)), .track-note { order: 1; }
  .track-name-block .title-with-edit { padding-inline-end: 44px; }
  .track-name-block .header-actions { flex-wrap: nowrap; }
  .track-name-block .close-button { position: absolute; inset-block-start: 0; inset-inline-end: 0; }
}

@media (max-height: 500px) and (min-width: 700px) {
  .track-detail-flyout { padding-block-start: 8px; }
  :deep(.section-header) { margin-block-end: 8px; }
  :deep(.stats-section .stat-item) { padding: 6px; }
}

/* Motion is opt-in: transitions that move or scale an element, smooth panel
   scrolling and the saving spinner only run when the visitor has not asked for
   reduced motion. Color-only transitions stay ungated above. */
@media (prefers-reduced-motion: no-preference) {
  .track-detail-flyout {
    transition:
      transform 0.3s cubic-bezier(0.22, 1, 0.36, 1),
      opacity 0.3s var(--ease-out, ease-out);
  }

  .flyout-content {
    scroll-behavior: smooth;
  }

  .panel-controls-tab {
    transition: transform 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  }

  .collapse-toggle-btn {
    transition:
      background-color 0.2s cubic-bezier(0.4, 0, 0.2, 1),
      color 0.2s cubic-bezier(0.4, 0, 0.2, 1),
      transform 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  }

  .close-button,
  .distance-markers-btn,
  .track-actions .ui-control,
  .export-gpx-btn,
  .delete-track-btn,
  .stop-polling-btn-header {
    transition:
      background-color 0.2s var(--ease-out, ease-out),
      color 0.2s var(--ease-out, ease-out),
      transform 0.2s var(--ease-out, ease-out);
  }

  .track-description-block {
    transition:
      background-color 0.2s var(--ease-out, ease-out),
      border-color 0.2s var(--ease-out, ease-out),
      box-shadow 0.2s var(--ease-out, ease-out),
      transform 0.2s var(--ease-out, ease-out);
  }

  .remove-tag {
    transition:
      background-color 0.2s var(--ease-out, ease-out),
      transform 0.2s var(--ease-out, ease-out);
  }

  :deep(.unit-toggle),
  :deep(.chart-toggle) {
    transition:
      background-color 0.2s var(--ease-out, ease-out),
      color 0.2s var(--ease-out, ease-out),
      box-shadow 0.2s var(--ease-out, ease-out),
      transform 0.2s var(--ease-out, ease-out);
  }

  :deep(.saving-indicator .spinner) {
    animation: spin 1s linear infinite;
  }
}
</style>

<style>
/* Global styles for multiselect dropdown (rendered via teleport to body) */
/* Force left alignment for category multiselect dropdown */
/* Note: These styles target the dropdown that is rendered via teleport to body */

/* CRITICAL: Force left alignment for multiselect component and ALL its children */
/* Use very specific selectors to override library defaults */
.categories-inline-edit .track-category-select-inline,
.categories-inline-edit .track-category-select-inline.multiselect,
.categories-inline-edit > .multiselect,
.categories-inline-edit > .track-category-select-inline {
  margin: 0 !important;
  margin-inline-start: 0 !important;
  margin-inline-end: auto !important;
  align-self: flex-start !important;
}

/* Target the internal wrapper that has margin: 0 auto by default */
.categories-inline-edit .multiselect-wrapper,
.categories-inline-edit .track-category-select-inline .multiselect-wrapper,
.categories-inline-edit .multiselect .multiselect-wrapper,
.track-category-select-inline .multiselect-wrapper {
  margin: 0 !important;
  margin-inline-start: 0 !important;
  margin-inline-end: auto !important;
  justify-content: flex-start !important;
}

/* Also override the .multiselect root styles */
.categories-inline-edit .multiselect,
.track-category-select-inline.multiselect {
  margin: 0 !important;
  margin-inline-start: 0 !important;
  margin-inline-end: auto !important;
}

/* Touch targets for the toggles that live in this unscoped block. The scoped
   rule above cannot reach them because StatisticsPanel renders its own root
   and so carries a different scope id. */
@media (max-width: 640px), (pointer: coarse) {
  .unit-toggle,
  .chart-toggle {
    min-height: 44px;
    padding: 0 14px;
  }
}

</style>
