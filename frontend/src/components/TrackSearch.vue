<template>
  <div
    v-if="isVisible"
    class="search-overlay ui-reveal"
    @click.self="closeSearch"
    @keydown.esc.stop="closeSearch"
  >
    <div
      ref="searchModal"
      class="search-modal ui-surface"
      role="dialog"
      aria-modal="true"
      aria-labelledby="search-dialog-title"
      @keydown.tab="trapFocus"
    >
      <header class="flex shrink-0 items-center justify-between gap-3 px-4 py-2">
        <h2 id="search-dialog-title" class="m-0 text-[length:var(--text-md)] font-semibold">Search tracks</h2>
        <button type="button" class="ui-control appearance-none px-2 text-action" @click="closeSearch">Cancel</button>
      </header>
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
          :aria-controls="searchResults.length && !isLoading ? 'track-search-results' : undefined"
          :aria-activedescendant="isLoading ? undefined : activeResultId || undefined"
          aria-autocomplete="list"
          @keydown.enter.prevent="onEnter"
          @keydown.down.prevent="moveActive(1)"
          @keydown.up.prevent="moveActive(-1)"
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
      </div>

      <div
        v-if="isLoading"
        class="search-loading"
      >
        <div class="loading-spinner" />
        <span>Searching...</span>
      </div>

      <div v-else-if="searchError" class="p-4 text-sm text-ink">
        <p>{{ searchError }}</p>
        <button type="button" class="ui-secondary mt-3 min-h-11 px-3" aria-label="Retry search" @click="handleRetrySearch">Retry</button>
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
              <span v-if="track.length_km != null" class="track-length">{{ formatDistance(track.length_km) }}</span>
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
  if (isLoading.value || !props.isVisible) return;
  const count = searchResults.value.length;
  if (count === 0) return;
  const next = activeIndex.value + delta;
  activeIndex.value = next < 0 ? count - 1 : next >= count ? 0 : next;
  nextTick(() => searchModal.value?.querySelector('.is-active')?.scrollIntoView?.({ block: 'nearest' }));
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
  searchError.value = '';
  searchResults.value = [];
  activeIndex.value = -1;
  isLoading.value = props.isVisible && Boolean(searchQuery.value.trim());
  if (isLoading.value) searchTimeout.value = setTimeout(performSearch, 300);
};

watch(searchQuery, (query, previous) => {
  if (query.trim() !== previous.trim()) onInputChange();
}, { flush: 'sync' });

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
  if (isLoading.value || !props.isVisible) return;
  invalidateSearch();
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
  background: var(--overlay-scrim);
  padding: min(8dvh, 64px) var(--map-right) var(--map-bottom) var(--map-left);
}
.search-modal {
  display: flex;
  flex-direction: column;
  inline-size: min(560px, 100%);
  max-block-size: 100%;
  box-sizing: border-box;
  overflow: auto;
  overscroll-behavior: contain;
}
.search-input-container {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  box-sizing: border-box;
  margin: 0 16px 16px;
  padding-inline-start: 12px;
  gap: 8px;
  min-block-size: 46px;
  border-radius: var(--radius-control);
  border: 1px solid var(--color-line);
  background: var(--color-canvas);
}
.search-icon, .track-arrow { display: flex; color: var(--color-muted); }
.search-input {
  width: 100%;
  min-width: 0;
  flex: 1;
  background: transparent;
  border: none;
  padding: 0;
  height: 44px;
  font-size: 1rem;
  color: var(--color-ink);
  caret-color: var(--color-action);
}
.search-input::placeholder { color: var(--color-muted); opacity: 1; }
.search-input:focus-visible { outline: none; }
.search-input-container:focus-within { outline: 2px solid var(--color-focus-ring); outline-offset: 2px; }
.search-loading, .no-results {
  padding: 20px 16px 24px;
  color: var(--color-muted);
  font-size: var(--text-sm);
  text-align: center;
  overflow-wrap: anywhere;
}
.search-loading { display: flex; align-items: center; justify-content: center; gap: 12px; }
.loading-spinner {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid var(--color-line);
  border-top-color: var(--color-action);
}
@media (prefers-reduced-motion: no-preference) {
  .loading-spinner { animation: spin 0.6s linear infinite; }
}
.search-results {
  max-height: 400px;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.search-result-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  gap: 12px;
  border-top: 1px solid var(--color-line);
  cursor: pointer;
}
.search-result-item.is-active, .search-result-item:active { background: var(--color-soft); }
.is-active .track-name, .is-active .track-arrow { color: var(--color-active); }
.track-info { min-width: 0; overflow-wrap: anywhere; }
.track-name, .no-results p {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: var(--weight-bold);
  line-height: var(--leading-snug);
  color: var(--color-ink);
}
.track-description, .track-meta, .no-results p.no-results-hint {
  font-size: var(--text-xs);
  line-height: var(--leading-normal);
  font-weight: var(--weight-normal);
  color: var(--color-muted);
  margin: 4px 0 0;
}
.track-description { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.track-meta { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.track-length { font-variant-numeric: tabular-nums; color: var(--color-ink); font-weight: var(--weight-medium); }
.no-results-icon { margin-bottom: 8px; }
.no-results-icon svg { width: 32px; height: 32px; stroke-width: 1.5; }
@media (max-height: 480px) {
  .search-overlay { padding-block: 12px; }
  .no-results { padding-block: 8px 16px; }
  .no-results-icon { display: none; }
}
</style>
