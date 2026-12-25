<template>
  <div
    v-if="isVisible"
    class="search-overlay ui-reveal"
    @click.self="closeSearch"
    @keydown.esc.stop="closeSearch"
  >
    <div
      ref="searchModal"
      class="search-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="search-dialog-title"
      @keydown.tab="trapFocus"
    >
      <h2
        id="search-dialog-title"
        class="visually-hidden"
      >
        Search tracks
      </h2>
      <div class="flex items-center justify-between gap-3 px-4 pt-3">
        <span class="text-sm font-semibold text-white">Search tracks</span>
        <button type="button" class="min-h-11 appearance-none rounded border-0 bg-transparent px-3 text-sm text-white focus-visible:outline-2" @click="closeSearch">Cancel</button>
      </div>
      <div class="search-input-container">
        <div class="search-icon"
             aria-hidden="true">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <circle
              cx="11"
              cy="11"
              r="8"
            />
            <path d="M21 21l-4.35-4.35" />
          </svg>
        </div>
        <input
          ref="searchInput"
          v-model="searchQuery"
          type="text"
          placeholder="Search tracks..."
          class="search-input"
          aria-label="Search tracks by name"
          @keydown.enter="onEnter"
          @keydown.down.prevent="moveActive(1)"
          @keydown.up.prevent="moveActive(-1)"
          @input="onInputChange"
        >
        <button
          v-if="searchQuery"
          class="clear-button"
          type="button"
          aria-label="Clear search query"
          @click="clearSearch"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <line
              x1="18"
              y1="6"
              x2="6"
              y2="18"
            />
            <line
              x1="6"
              y1="6"
              x2="18"
              y2="18"
            />
          </svg>
        </button>
      </div>

      <div
        v-if="isLoading"
        class="search-loading"
      >
        <div class="loading-spinner" />
        <span>Searching...</span>
      </div>

      <div v-else-if="searchError" class="p-5 text-sm text-white">
        <p>{{ searchError }}</p>
        <button type="button" class="ui-secondary mt-3 min-h-11 px-3" aria-label="Retry search" @click="handleRetrySearch">Retry</button>
      </div>
      <div
        v-else-if="searchResults.length > 0"
        class="search-results"
        role="listbox"
        :aria-activedescendant="activeResultId || undefined"
        aria-label="Search results"
        @touchstart.stop
        @touchmove.stop
        @touchend.stop
      >
        <div
          v-for="(track, index) in searchResults"
          :id="`search-result-${track.id}`"
          :key="track.id"
          class="search-result-item"
          :class="{ 'is-active': index === activeIndex }"
          role="option"
          :aria-selected="index === activeIndex"
          @click="selectTrack(track)"
          @mousemove="activeIndex = index"
        >
          <div class="track-info">
            <h3 class="track-name">
              {{ track.name }}
            </h3>
            <p
              v-if="track.description"
              class="track-description"
            >
              {{ track.description }}
            </p>
            <div class="track-meta">
              <span class="track-length">{{
                formatDistance(track.length_km ?? 0)
              }}</span>
              <span
                v-if="track.categories && track.categories.length > 0"
                class="track-categories"
              >
                {{ track.categories?.map(capitalize).join(", ") }}
              </span>
            </div>
          </div>
          <div class="track-arrow">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <polyline points="9,18 15,12 9,6" />
            </svg>
          </div>
        </div>
      </div>

      <div
        v-else-if="searchQuery && !isLoading"
        class="no-results"
      >
        <div class="no-results-icon"
             aria-hidden="true">
          <svg
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1"
          >
            <circle
              cx="11"
              cy="11"
              r="8"
            />
            <path d="M21 21l-4.35-4.35" />
          </svg>
        </div>
        <p>No tracks match "{{ searchQuery }}".</p>
        <p class="no-results-hint">
          Try a shorter name, or clear the search to browse the map.
        </p>
      </div>

      <!-- Announces result count to screen readers as the query narrows -->
      <div
        class="visually-hidden"
        role="status"
        aria-live="polite"
      >
        {{ statusMessage }}
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onBeforeUnmount, toRef } from "vue";
import { useModalIsolation } from "../composables/useModalIsolation";
import { storeToRefs } from "pinia";
import { useSearchStore } from "../stores/search";
import { capitalize } from "../utils/string";
import { getSessionId, sessionHeaders } from "../utils/session";
import { http } from "../http-instance";

interface Track {
  id: string;
  name?: string;
  description?: string;
  length_km?: number;
  categories?: string[];
}

interface Props {
  isVisible?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  isVisible: false,
});

const emit = defineEmits<{
  close: [];
  "track-selected": [track: Track];
}>();

const searchInput = ref<HTMLInputElement | null>(null);
const searchModal = ref<HTMLElement | null>(null);
useModalIsolation(toRef(props, 'isVisible'), searchModal);
const isLoading = ref(false);
const searchError = ref('');
let requestVersion = 0;
let searchController: AbortController | null = null;
function invalidateSearch() {
  requestVersion++;
  searchController?.abort();
  searchController = null;
  if (searchTimeout.value) clearTimeout(searchTimeout.value);
  searchTimeout.value = null;
}
const searchTimeout = ref<ReturnType<typeof setTimeout> | null>(null);
const activeIndex = ref(-1);

// Use global search state
const searchStore = useSearchStore();
const { searchQuery } = storeToRefs(searchStore);
const searchResults = ref<Track[]>([]);
const { saveSearchState } = searchStore;

const activeResultId = computed(() => {
  const track = searchResults.value[activeIndex.value];
  return track ? `search-result-${track.id}` : "";
});

const statusMessage = computed(() => {
  if (isLoading.value) return "Searching";
  if (searchError.value) return searchError.value;
  if (!searchQuery.value.trim()) return "";
  const count = searchResults.value.length;
  if (count === 0) return `No tracks match ${searchQuery.value}`;
  return count === 1 ? "1 track found" : `${count} tracks found`;
});

// The element that opened the dialog, so focus can be handed back on close
let previouslyFocused: HTMLElement | null = null;

// Keep Tab and Shift+Tab inside the dialog. Without this, Tab walks into the
// map canvas behind the overlay and Escape stops reaching the close handler.
function trapFocus(event: KeyboardEvent): void {
  const modal = searchModal.value;
  if (!modal) return;

  const focusables = Array.from(
    modal.querySelectorAll<HTMLElement>(
      'input:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => el.offsetParent !== null);

  if (focusables.length === 0) return;

  event.preventDefault();
  const index = focusables.indexOf(document.activeElement as HTMLElement);
  const next = index < 0 ? (event.shiftKey ? focusables.length - 1 : 0)
    : (index + (event.shiftKey ? -1 : 1) + focusables.length) % focusables.length;
  focusables[next]?.focus();
}

// Move the visual selection without moving DOM focus, so the caret in the
// input stays put while the option row is announced via aria-activedescendant.
function moveActive(delta: number): void {
  const count = searchResults.value.length;
  if (count === 0) return;
  const next = activeIndex.value + delta;
  activeIndex.value = next < 0 ? count - 1 : next >= count ? 0 : next;
}

// Watch for visibility to focus input and handle search restoration
watch(
  () => props.isVisible,
  (visible) => {
    if (visible) {
      // Safari does not focus a button on click, so body is a real outcome here.
      // Prefer the search trigger, and fall back to it when focus was on body.
      previouslyFocused = document.activeElement as HTMLElement | null;
      if (!previouslyFocused || previouslyFocused === document.body) {
        previouslyFocused =
          document.querySelector<HTMLElement>(".search-button") ?? null;
      }
      activeIndex.value = -1;
      nextTick(() => {
        searchInput.value?.focus();
        // If we have saved search state, perform search to restore results
        if (searchQuery.value.trim()) {
          performSearch();
        }
      });
    } else {
      invalidateSearch();
      isLoading.value = false;
      // Return focus to whatever opened the dialog
      nextTick(() => {
        if (previouslyFocused?.isConnected) {
          previouslyFocused.focus();
        }
        previouslyFocused = null;
      });
    }
    // Don't clear search state when closing - preserve it for restoration
  },
);

const formatDistance = (km: number): string => {
  if (km < 1) {
    return `${Math.round(km * 1000)}m`;
  }
  return `${km.toFixed(1)}km`;
};

const onInputChange = () => {
  invalidateSearch();
  searchError.value = '';
  searchResults.value = [];
  activeIndex.value = -1;
  isLoading.value = Boolean(searchQuery.value.trim());
  if (isLoading.value) searchTimeout.value = setTimeout(performSearch, 300);
};

// Enter selects the highlighted result if there is one, otherwise it searches.
const onEnter = (): void => {
  const track = searchResults.value[activeIndex.value];
  if (track) {
    selectTrack(track);
    return;
  }
  performSearch();
};

const performSearch = async () => {
  invalidateSearch();
  const query = searchQuery.value.trim();
  const version = requestVersion;
  if (!query) { searchResults.value = []; activeIndex.value = -1; isLoading.value = false; return; }
  searchController = new AbortController();
  isLoading.value = true;
  searchError.value = '';
  try {
    const response = await http(`/api/tracks/search?query=${encodeURIComponent(query)}`, {
      headers: sessionHeaders(getSessionId()), signal: searchController.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const results: Track[] = await response.json();
    if (version !== requestVersion) return;
    searchResults.value = results;
    activeIndex.value = results.length > 0 ? 0 : -1;
    saveSearchState(query, results);
  } catch (error) {
    if (version !== requestVersion) return;
    console.error('Track search failed:', error);
    searchResults.value = [];
    activeIndex.value = -1;
    searchError.value = 'Could not search tracks. Please retry.';
  } finally {
    if (version === requestVersion) { isLoading.value = false; searchController = null; }
  }
};

const handleRetrySearch = async () => {
  await performSearch();
  if (props.isVisible) searchInput.value?.focus();
};

const selectTrack = (track: Track): void => {
  emit("track-selected", track);
};

const clearSearch = () => {
  invalidateSearch();
  searchError.value = '';
  isLoading.value = false;
  searchStore.clearSearchState();
  searchQuery.value = "";
  searchResults.value = [];
  activeIndex.value = -1;
  // Keep focus in the field so clearing doesn't strand a keyboard user.
  searchInput.value?.focus();
};

const closeSearch = () => {
  emit("close");
};

onBeforeUnmount(invalidateSearch);
</script>

<style scoped>
/* macOS Spotlight: a compact floating panel near the top of the screen, the
   whole rest of the map dimmed by a vignette, and a single dense input row
   with no visible field border. The browser's own field chrome is suppressed
   so the row reads as one object rather than a box inside a box. */
.search-overlay {
  position: fixed;
  inset: 0;
  /* A radial vignette rather than a flat wash: it darkens the corners the
     user is not looking at and leaves the panel area legible. */
  background: radial-gradient(
    ellipse at center top,
    oklch(0% 0 none / 0.28) 0%,
    oklch(0% 0 none / 0.45) 100%
  );
  backdrop-filter: blur(3px);
  z-index: 3500;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: min(18vh, 64px);
  padding-bottom: 24px;
}

.search-modal {
  background: oklch(27% 0.0055 286 / 0.94);
  backdrop-filter: blur(40px) saturate(180%);
  border-radius: 12px;
  box-shadow:
    0 0 0 0.5px oklch(100% 0 none / 0.14),
    0 24px 60px oklch(0% 0 none / 0.5);
  width: 90%;
  max-width: 640px;
  max-height: calc(100dvh - min(18vh, 64px) - 24px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  /* Prevent touch actions from propagating to map */
  touch-action: none;
}

.search-input-container {
  position: relative;
  display: flex;
  align-items: center;
  padding: 14px 18px;
  /* A hairline rather than a 1px rule: it separates the input row from the
     results without reading as a second card edge. */
  border-block-end: 0.5px solid oklch(100% 0 none / 0.14);
}

.search-icon {
  color: oklch(100% 0 none / 0.55);
  margin-inline-end: 12px;
  flex-shrink: 0;
}

.search-input {
  flex: 1;
  border: none;
  /* 16px, not a scale step: anything smaller makes iOS Safari zoom the
     viewport on focus, which tears the dialog off screen. */
  font-size: 1rem;
  line-height: var(--leading-snug);
  background: transparent;
  color: oklch(100% 0 none / 0.95);
  min-width: 0;
  caret-color: var(--accent);
}

/* The field is borderless by design, so focus needs an explicit indicator.
   The container highlight carries it rather than an outline on the input:
   an outline here would draw a box inside the panel's own rounded edge. */
.search-input:focus-visible {
  outline: 2px solid transparent;
}

.search-input-container:has(.search-input:focus-visible) {
  background: oklch(100% 0 none / 0.08);
  box-shadow: inset 2px 0 0 var(--accent);
}

.search-input::placeholder {
  color: oklch(100% 0 none / 0.42);
}

.clear-button {
  background: none;
  border: none;
  color: oklch(100% 0 none / 0.55);
  cursor: pointer;
  padding: 4px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-inline-start: 8px;
}

.clear-button:active {
  transform: scale(0.95);
}

@media (hover: hover) and (pointer: fine) {
  .clear-button:hover {
    background: oklch(100% 0 none / 0.12);
    color: oklch(100% 0 none / 0.85);
  }
}

.search-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px 20px;
  color: oklch(100% 0 none / 0.6);
}

.loading-spinner {
  width: 16px;
  height: 16px;
  border: 2px solid oklch(100% 0 none / 0.2);
  border-top-color: oklch(100% 0 none / 0.75);
  border-radius: 50%;
  /* Explicit box and no flex: without both the ring flexes and drags the
     "Searching..." label around with it. */
  flex: 0 0 auto;
  margin-inline-end: 12px;
}

@keyframes spin {
  0% {
    transform: rotate(0deg);
  }
  100% {
    transform: rotate(360deg);
  }
}

.search-results {
  max-height: 400px;
  min-height: 0;
  overflow-y: auto;
  /* Allow vertical scrolling only within search results */
  touch-action: pan-y;
  /* Enable momentum scrolling on iOS */
  -webkit-overflow-scrolling: touch;
}

.search-result-item {
  display: flex;
  align-items: center;
  padding: 12px 18px;
  cursor: pointer;
  border-block-end: 0.5px solid oklch(100% 0 none / 0.08);
  transition: background-color 0.15s var(--ease-out, ease-out);
}

.search-result-item:active {
  background: oklch(100% 0 none / 0.12);
}

@media (hover: hover) and (pointer: fine) {
  .search-result-item:hover {
    background: oklch(100% 0 none / 0.08);
  }
}

/* Keyboard selection. Marked by an accent fill plus a left bar, so the
   current row never depends on colour alone. */
.search-result-item.is-active {
  background: var(--accent);
  box-shadow: inset 3px 0 0 oklch(100% 0 none / 0.9);
}

.search-result-item:last-child {
  border-block-end: none;
}

/* On the selected row the text sits on the accent fill, so it inverts */
.search-result-item.is-active .track-name,
.search-result-item.is-active .track-description,
.search-result-item.is-active .track-meta {
  color: var(--color-surface);
}

.track-info {
  flex: 1;
  min-width: 0; /* lets a long name truncate instead of stretching the row */
}

/* hook */
.track-name {
  font-size: var(--text-sm);
  font-weight: var(--weight-bold);
  line-height: var(--leading-tight);
  margin: 0 0 2px 0;
  color: oklch(100% 0 none / 0.95);
  text-wrap: balance;
}

/* bridge */
.track-description {
  font-size: var(--text-xs);
  color: oklch(100% 0 none / 0.6);
  margin: 0 0 4px 0;
  line-height: var(--leading-normal);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  /* line-clamp truncation still needs overflow:hidden */
  overflow: hidden;
  text-wrap: pretty;
}

/* detail */
.track-meta {
  display: flex;
  gap: 12px;
  font-size: var(--text-xs);
  color: oklch(100% 0 none / 0.8);
}

.track-length {
  font-weight: var(--weight-medium);
  font-variant-numeric: tabular-nums;
}

.track-categories {
  opacity: 0.8;
}

.track-arrow {
  color: oklch(84.5% 0 none);
  margin-inline-start: 12px;
}

.no-results {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 48px 20px;
  color: oklch(100% 0 none / 0.5);
  text-align: center;
}

.no-results-icon {
  margin-block-end: 16px;
  opacity: 0.4;
}

.no-results p {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
  line-height: var(--leading-tight);
  color: oklch(100% 0 none / 0.85);
  text-wrap: balance;
}

.no-results-hint {
  margin-block-start: 8px !important;
  font-size: var(--text-xs) !important;
  font-weight: var(--weight-normal) !important;
  line-height: var(--leading-normal) !important;
  color: oklch(100% 0 none / 0.8) !important;
  max-width: 40ch;
  text-wrap: pretty;
}

/* Available to assistive tech, absent from the visual layout */
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
  /* The h2 carries UA default type that would still be read aloud, so it is
     pinned to the base step rather than left at the browser's 2em heading. */
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
  line-height: var(--leading-snug);
}

/* Force light theme for consistency with the rest of the interface */

/* Spinner motion is opt-in: it only runs when reduced motion is not requested. */
@media (prefers-reduced-motion: no-preference) {
  .loading-spinner {
    animation: spin 1s linear infinite;
  }
}
</style>
