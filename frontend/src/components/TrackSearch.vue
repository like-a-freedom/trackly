<template>
  <div
    v-if="isVisible"
    class="search-overlay ui-reveal"
    @click.self="closeSearch"
    @keydown.esc.stop="!$event.isComposing && closeSearch()"
  >
    <div
      ref="searchModal"
      class="search-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="search-dialog-title"
      @keydown.tab="trapFocus"
    >
      <h2 id="search-dialog-title" class="sr-only">Search tracks</h2>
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
          placeholder="Search tracks"
          class="search-input"
          aria-label="Search tracks by name"
          :aria-controls="searchResults.length && !isLoading ? 'track-search-results' : undefined"
          :aria-activedescendant="isLoading ? undefined : activeResultId || undefined"
          aria-autocomplete="list"
          @keydown.enter="handleSearchKey($event)"
          @keydown.down="handleSearchKey($event, 1)"
          @keydown.up="handleSearchKey($event, -1)"
        >
        <button
          v-if="searchQuery"
          class="clear-button ui-control"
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
        <button type="button" class="dismiss-button ui-control" aria-keyshortcuts="Escape" @click="closeSearch">
          <kbd>Esc<span class="sr-only"> Cancel search</span></kbd>
          <span>Cancel</span>
        </button>
      </div>

      <div
        v-if="isLoading"
        class="search-loading"
      >
        <div class="loading-spinner" />
        <span>Searching...</span>
      </div>

      <div v-else-if="searchError" class="search-error">
        <ErrorNotice role="presentation" :aria-atomic="undefined">{{ searchError }}</ErrorNotice>
        <button type="button" class="ui-control" aria-label="Retry search" @click="handleRetrySearch">Retry</button>
      </div>
      <div
        v-else-if="searchResults.length > 0"
        id="track-search-results"
        class="search-results"
        role="listbox"
        aria-label="Search results"
        @touchstart.stop
        @touchmove.stop
        @touchend.stop
      >
        <a
          v-for="(track, index) in searchResults"
          :id="`search-result-${track.id}`"
          :key="track.id"
          :href="`/track/${track.id}`"
          tabindex="-1"
          class="search-result-item"
          :class="{ 'is-active': index === activeIndex }"
          role="option"
          :aria-selected="index === activeIndex"
          @click.exact.prevent="selectTrack(track)"
          @mousemove="handleResultMove($event, index)"
        >
          <div class="track-info">
            <h3 class="track-name">
              {{ track.name || 'Unnamed Track' }}
            </h3>
            <p
              v-if="track.description"
              class="track-description"
            >
              {{ track.description }}
            </p>
            <div class="track-meta">
              <span v-if="track.length_km != null" class="track-length">{{ formatDistance(track.length_km) }}</span>
              <span
                v-if="track.categories && track.categories.length > 0"
                class="track-categories"
              >
                {{ track.categories?.map(trackCategoryLabel).join(", ") }}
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
        </a>
      </div>

      <div
        v-else-if="searchQuery.trim() && !isLoading"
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
        class="visually-hidden sr-only"
        role="status"
        aria-live="polite"
      >
        {{ statusMessage }}
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import ErrorNotice from "./ErrorNotice.vue";
import { ref, computed, watch, nextTick, onBeforeUnmount, toRef } from "vue";
import { useModalIsolation } from "../composables/useModalIsolation";
import { storeToRefs } from "pinia";
import { useSearchStore } from "../stores/search";
import { trackCategoryLabel } from "../domain/trackCategories";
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
let disposed = false;
function invalidateSearch() {
  requestVersion++;
  searchController?.abort();
  searchController = null;
  if (searchTimeout.value) clearTimeout(searchTimeout.value);
  searchTimeout.value = null;
}
const searchTimeout = ref<ReturnType<typeof setTimeout> | null>(null);
const activeIndex = ref(-1);
let selectedId: string | null = null;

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
  ).filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);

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
  if (isLoading.value || !props.isVisible) return;
  const count = searchResults.value.length;
  if (count === 0) return;
  const next = activeIndex.value + delta;
  activeIndex.value = next < 0 ? count - 1 : next >= count ? 0 : next;
  revealSelection();
}

function revealSelection() {
  nextTick(() => searchModal.value?.querySelector('.is-active')?.scrollIntoView?.({ block: 'nearest' }));
}

function handleResultMove(event: MouseEvent, index: number) {
  // WebKit can dispatch mousemove under a stationary cursor when the list scrolls.
  if (event.movementX || event.movementY) activeIndex.value = index;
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
      const version = requestVersion;
      nextTick(() => {
        if (!props.isVisible || disposed) return;
        searchInput.value?.focus();
        // If we have saved search state, perform search to restore results
        if (version === requestVersion && searchQuery.value.trim()) {
          performSearch();
        }
      });
    } else {
      invalidateSearch();
      isLoading.value = false;
      // Return focus to whatever opened the dialog
      nextTick(() => {
        if (props.isVisible || disposed) return;
        if (previouslyFocused?.isConnected) {
          previouslyFocused.focus();
        }
        previouslyFocused = null;
      });
    }
    // Don't clear search state when closing - preserve it for restoration
  },
  { immediate: true },
);

const formatDistance = (km: number): string => {
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  return `${km.toFixed(1)} km`;
};

const onInputChange = () => {
  invalidateSearch();
  selectedId = null;
  searchError.value = '';
  searchResults.value = [];
  activeIndex.value = -1;
  isLoading.value = props.isVisible && Boolean(searchQuery.value.trim());
  if (isLoading.value) searchTimeout.value = setTimeout(performSearch, 300);
};

watch(searchQuery, (query, previous) => {
  if (query.trim() !== previous.trim()) onInputChange();
}, { flush: 'sync' });

function handleSearchKey(event: KeyboardEvent, direction?: 1 | -1) {
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (direction) moveActive(direction);
  else onEnter();
}

// Enter selects the highlighted result if there is one, otherwise it searches.
const onEnter = (): void => {
  if (searchController || !props.isVisible) return;
  const track = searchResults.value[activeIndex.value];
  if (track) {
    selectTrack(track);
    return;
  }
  performSearch();
};

const performSearch = async () => {
  if (!props.isVisible || disposed) return;
  invalidateSearch();
  searchResults.value = [];
  activeIndex.value = -1;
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
    // The list can change while a track is open. Restore by identity, not row.
    const restored = selectedId ? results.findIndex(track => track.id === selectedId) : -1;
    activeIndex.value = results.length ? Math.max(0, restored) : -1;
    if (restored >= 0) revealSelection();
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

const handleRetrySearch = () => {
  // Retry disappears during loading. Keep keyboard events inside the dialog.
  searchInput.value?.focus();
  return performSearch();
};

const selectTrack = (track: Track): void => {
  if (isLoading.value || !props.isVisible) return;
  invalidateSearch();
  selectedId = track.id;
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
  invalidateSearch();
  isLoading.value = false;
  activeIndex.value = -1;
  emit("close");
};

onBeforeUnmount(() => { disposed = true; invalidateSearch(); });
</script>

<style scoped>
.search-overlay {
  position: fixed;
  inset: 0;
  z-index: 3500;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  background: color-mix(in srgb, var(--color-ink) 24%, transparent);
  backdrop-filter: blur(3px);
  padding: min(18dvh, 12rem) var(--map-right) var(--map-bottom) var(--map-left);
}
.search-modal {
  --secondary: var(--color-muted);
  color: var(--color-ink);
  background: var(--color-surface);
  border-radius: 14px;
  box-shadow: 0 18px 54px rgb(22 43 72 / 22%), 0 3px 8px rgb(22 43 72 / 10%);
  display: flex;
  flex-direction: column;
  inline-size: min(640px, 100%);
  max-block-size: 100%;
  box-sizing: border-box;
  overflow: auto;
  overscroll-behavior: contain;
}
@media (prefers-reduced-transparency: reduce) {
  .search-overlay { backdrop-filter: none; background: var(--overlay-scrim); }
}
.search-input-container {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  padding: 8px 10px 8px 18px;
}
.search-icon, .track-arrow { display: flex; color: var(--secondary); }
.search-icon { margin-inline-end: 12px; }
.search-icon svg { width: 24px; height: 24px; stroke-width: 1.75; }
.search-input {
  min-width: 0;
  flex: 1;
  background: transparent;
  border: none;
  padding: 0;
  height: 44px;
  font-size: 1.25rem;
  color: inherit;
  caret-color: var(--color-action);
}
.search-input::placeholder { color: var(--secondary); opacity: 1; }
.search-input:focus-visible { outline: none; }
.search-input-container:focus-within .search-icon { color: var(--color-action); }
.search-modal .ui-control {
  background: transparent;
  color: var(--secondary);
  padding-inline: 8px;
  outline-offset: -2px;
}
.search-modal .ui-control:is(:hover, :focus-visible, :active) { color: var(--color-action); }
.dismiss-button kbd {
  font: inherit;
  font-size: var(--text-xs);
  line-height: 1.5;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--color-canvas);
}
.dismiss-button > span { display: none; }
.dismiss-button:hover kbd, .search-modal .clear-button:hover { background: var(--color-soft); }
.search-loading, .no-results, .search-error {
  border-block-start: 1px solid var(--color-line);
  padding: 20px 16px 24px;
  color: var(--secondary);
  font-size: var(--text-sm);
  text-align: center;
  overflow-wrap: anywhere;
}
.search-loading, .search-error { display: flex; align-items: center; justify-content: center; gap: 12px; }
.search-error { justify-content: space-between; padding-block: 8px; text-align: start; }
.search-error .ui-control { color: inherit; text-decoration: underline; text-underline-offset: 3px; }
.loading-spinner {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid var(--color-line);
  border-top-color: currentColor;
}
@media (prefers-reduced-motion: no-preference) {
  .loading-spinner { animation: spin 0.6s linear infinite; }
}
.search-results {
  border-block-start: 1px solid var(--color-line);
  max-height: min(60dvh, 44rem);
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px;
  scroll-padding-block: 6px;
}
.search-result-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  gap: 12px;
  border-radius: var(--radius-control);
  color: var(--color-ink);
  text-decoration: none;
}
.search-result-item.is-active, .search-result-item:active {
  background: var(--color-action);
  color: var(--color-surface);
  --secondary: var(--color-surface);
}
@media (forced-colors: active) {
  .search-result-item.is-active, .search-input:focus-visible {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
}
.track-info { min-width: 0; overflow-wrap: anywhere; }
.track-name, .no-results p {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: var(--weight-bold);
  line-height: var(--leading-snug);
  color: inherit;
}
.track-description, .track-meta, .no-results p.no-results-hint {
  font-size: var(--text-xs);
  line-height: var(--leading-normal);
  font-weight: var(--weight-normal);
  color: var(--secondary);
  margin: 3px 0 0;
}
.track-description { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.track-meta { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.track-length { font-variant-numeric: tabular-nums; font-weight: var(--weight-medium); }
.no-results-icon { margin-bottom: 8px; }
.no-results-icon svg { width: 32px; height: 32px; stroke-width: 1.5; }
@media (max-width: 640px), (pointer: coarse) {
  .search-overlay { padding-block-start: min(8dvh, 64px); }
  .search-input-container { padding: 6px 6px 6px 12px; }
  .search-icon { margin-inline-end: 8px; }
  .search-icon svg { width: 20px; height: 20px; }
  .search-input { font-size: 1rem; }
  .dismiss-button > span { display: inline; }
  .dismiss-button kbd { display: none; }
  .search-result-item { padding-inline: 10px; }
}
@media (max-height: 480px) {
  .search-overlay { padding-block: 12px; }
  .no-results { padding-block: 8px 16px; }
  .no-results-icon { display: none; }
}
</style>
