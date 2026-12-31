<template>
  <div class="account-page text-ink" :style="{ '--tracks-toolbar-height': `${tracksToolbarHeight}px` }">
    <ErrorNotice v-if="accountActionError" class="ui-surface mx-4 mbs-4 items-center p-3">
      <span>{{ accountActionError }}</span>
      <template #actions>
        <button v-if="failedAccountAction" type="button" class="ui-secondary shrink-0" :disabled="!!accountActionPending" @click="handleRetryAccountAction">Retry</button>
      </template>
    </ErrorNotice>
    <p v-if="accountActionPending && accountActionPending !== 'confirm-delete'" role="status" class="mx-4 text-sm text-muted">
      {{ accountActionPending === 'delete' ? 'Deleting account…' : 'Signing out…' }}
    </p>
    <!-- Header with profile and settings -->
    <header class="account-header">
      <button
        class="back-btn ui-secondary"
        v-tooltip="'Back to map'" :aria-label="'Back to map'"
        @click="goBack"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path d="M19 12H5" />
          <polyline points="12,19 5,12 12,5" />
        </svg>
        <span>Back</span>
      </button>

      <div v-if="user" class="header-profile">
        <div class="header-avatar">
          <img
            v-if="user?.avatar_url"
            :src="user.avatar_url"
            :alt="user.nickname || user.name || 'User avatar'"
            referrerpolicy="no-referrer"
          >
          <svg
            v-else
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path
              d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"
            />
          </svg>
        </div>
        <span class="header-user-name">{{ user?.nickname || user?.name || "User" }}</span>
      </div>

      <div v-if="user" class="header-actions" @keydown.esc.stop.prevent="handleCloseSettings"
        @focusout="handleSettingsFocusOut">
        <button
          :ref="el => { settingsMenu.buttonRef.value = el }"
          class="settings-btn ui-secondary"
          v-tooltip="settingsMenu.showMenu.value ? undefined : 'Settings'" aria-label="Settings"
          :aria-expanded="settingsMenu.showMenu.value"
          :aria-controls="settingsMenu.showMenu.value ? 'account-settings' : undefined"
          :disabled="!!accountActionPending"
          @click="settingsMenu.toggle"
        >
          <Settings :size="20" aria-hidden="true" />
        </button>

        <!-- Settings dropdown menu -->
        <div
          v-if="settingsMenu.showMenu.value"
          :ref="el => { settingsMenu.menuRef.value = el }"
          id="account-settings"
          class="settings-menu ui-surface ui-reveal"
        >
          <button
            class="menu-item ui-control"
            @click="handleEditNickname"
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
                d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"
              />
              <path
                d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"
              />
            </svg>
            Edit Nickname
          </button>
          <button
            class="menu-item menu-item-danger ui-control"
            @click="confirmDeleteAccount"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <polyline points="3,6 5,6 21,6" />
              <path
                d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
              />
            </svg>
            Delete Account
          </button>
          <div class="menu-separator" />
          <button
            class="menu-item ui-control"
            @click="handleLogout"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16,17 21,12 16,7" />
              <line
                x1="21"
                y1="12"
                x2="9"
                y2="12"
              />
            </svg>
            Sign Out
          </button>
        </div>
      </div>
    </header>

    <!-- Nickname Edit Modal -->
    <Teleport to="body">
      <div
        v-if="nicknameEdit.showModal.value"
        class="modal-overlay ui-reveal"
        @click="nicknameEdit.close"
      >
        <div
          ref="nicknameModalElement"
          class="modal-content ui-surface"
          role="dialog" aria-modal="true" aria-label="Edit nickname" tabindex="-1"
          @click.stop
        >
          <div class="modal-header">
            <h3>Edit Nickname</h3>
            <button
              class="modal-close ui-control"
              aria-label="Close nickname editor"
              @click="nicknameEdit.close"
            >
              <svg
                width="20"
                height="20"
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
          <div class="modal-body">
            <div class="form-group">
              <label
                for="nickname-input"
                class="form-label"
              >Nickname</label>
              <input
                id="nickname-input"
                v-model="nicknameEdit.editValue.value"
                type="text"
                class="form-input ui-field"
                :aria-invalid="!!nicknameEdit.error.value"
                :aria-describedby="nicknameEdit.error.value ? 'nickname-error' : 'nickname-hint'"
                placeholder="Enter a nickname..."
                maxlength="30"
                :disabled="nicknameEdit.saving.value"
                @keyup.enter="nicknameEdit.save"
              >
              <ErrorNotice
                v-if="nicknameEdit.error.value"
                id="nickname-error" class="form-error"
              >{{ nicknameEdit.error.value }}</ErrorNotice>
              <p v-else id="nickname-hint" class="form-hint">
                Use 3-30 characters. Latin letters, numbers, underscores and hyphens are allowed.
              </p>
            </div>
          </div>
          <div class="modal-footer">
            <button
              class="btn-cancel ui-secondary"
              :disabled="nicknameEdit.saving.value"
              @click="nicknameEdit.close"
            >
              Cancel
            </button>
            <button
              class="btn-primary ui-primary"
              :disabled="!nicknameEdit.hasChanged.value || nicknameEdit.saving.value"
              @click="nicknameEdit.save"
            >
              {{ nicknameEdit.saving.value ? "Saving..." : "Save" }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Loading state -->
    <div
      v-if="isLoading && (!isInitialized || user)"
      class="loading-container" role="status"
    >
      <div class="spinner" />
      <p>Loading account...</p>
    </div>

    <section v-else-if="!user" class="account-signin">
      <h2>Sign in to view your tracks</h2>
      <p class="text-balance">Access your saved collection and account settings.</p>
      <LoginButton show-label />
    </section>

    <!-- Account content -->
    <div
      v-else
      class="account-content"
    >
      <!-- My Tracks Section -->
      <section class="account-section tracks-section ui-surface">
        <div class="section-header">
          <h2 ref="tracksHeading" tabindex="-1">My Tracks</h2>
          <span v-if="!trackList.loading.value && !trackList.error.value" class="track-count">
            <template v-if="search.query.value.trim()">{{ search.filteredTracks.value.length }} of </template>{{ trackList.tracks.value.length }} {{ trackList.tracks.value.length === 1 ? 'track' : 'tracks' }}<template v-if="trackList.hasMore.value"> loaded</template>
          </span>
        </div>

        <!-- Search and Bulk Actions Bar -->
        <div
          v-if="trackList.tracks.value.length > 0"
          ref="tracksToolbar"
          class="tracks-toolbar"
        >
          <label class="search-box">
            <svg
              width="16"
              height="16"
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
            <input
              v-model="search.query.value"
              type="text"
              aria-label="Search tracks"
              :aria-describedby="trackList.hasMore.value || search.query.value.trim() ? 'account-search-scope' : undefined"
              placeholder="Search tracks..."
              class="search-input"
            >
          </label>
          <div class="toolbar-actions">
            <label class="select-all-label">
              <input
                type="checkbox"
                ref="selectShownControl"
                aria-label="Select shown tracks"
                :checked="allVisibleSelected"
                :indeterminate="someSelected && !allVisibleSelected"
                @change="bulkOps.toggleSelectAll"
              >
              <span>Select shown tracks</span>
            </label>
            <button
              v-if="selectedTrackIds.length > 0"
              class="btn-bulk ui-secondary"
              :aria-label="`Toggle visibility (${selectedTrackIds.length})`"
              :disabled="bulkOps.bulkOperating.value"
              @click="handleBulkAction($event, bulkOps.bulkToggleVisibility)"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle
                  cx="12"
                  cy="12"
                  r="3"
                />
              </svg>
              <span class="bulk-label-desktop">Toggle visibility</span><span class="bulk-label-mobile">Visibility</span> ({{ selectedTrackIds.length }})
            </button>
            <button
              v-if="selectedTrackIds.length > 0"
              class="btn-bulk btn-bulk-danger ui-secondary"
              :disabled="bulkOps.bulkOperating.value"
              @click="handleBulkAction($event, bulkOps.bulkDelete)"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <polyline points="3,6 5,6 21,6" />
                <path
                  d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
                />
              </svg>
              Delete ({{ selectedTrackIds.length }})
            </button>
          </div>
          <div v-if="trackList.hasMore.value || search.query.value.trim()" id="account-search-scope" class="search-scope text-sm text-muted" role="status">
            <p class="m-0">{{ trackList.hasMore.value ? `Searching ${trackList.tracks.value.length} loaded tracks.` : `Searching all ${trackList.tracks.value.length} tracks.` }}</p>
            <p v-if="trackList.hasMore.value" class="m-0">{{ remainingTracks }} {{ remainingTracks === 1 ? 'track' : 'tracks' }} not loaded yet.</p>
          </div>
          <button v-if="trackList.hasMore.value && search.query.value.trim()" type="button" class="search-more ui-secondary" :disabled="trackList.loading.value" @click="trackList.loadMore">Load more tracks to search</button>
          <ErrorNotice v-if="bulkOps.error.value" class="bulk-error">{{ bulkOps.error.value }}</ErrorNotice>
        </div>

        <p v-if="visibilityStatus || bulkOps.success.value" class="bulk-error text-sm text-muted" role="status">{{ visibilityStatus || bulkOps.success.value }}</p>

        <div
          v-if="trackList.loading.value"
          class="tracks-loading" role="status"
        >
          <div class="spinner-small" />
          <span>Loading tracks...</span>
        </div>

        <ErrorNotice v-else-if="trackList.error.value" class="tracks-load-error flex-col items-center p-4">
          {{ trackList.error.value }}
          <template #actions>
            <button class="btn-secondary ui-secondary" @click="loadAccountTracks">Retry loading tracks</button>
          </template>
        </ErrorNotice>
        <div
          v-else-if="trackList.tracks.value.length === 0"
          class="tracks-empty"
        >
          <div class="empty-icon">
            <svg
              width="48"
              height="48"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
            >
              <path
                d="M9 20l-5.447-2.724A1 1 0 0 1 3 16.382V5.618a1 1 0 0 1 1.447-.894L9 7"
              />
              <path d="M9 20l6-3" />
              <path d="M9 7l6-3" />
              <path d="M15 4v13" />
              <path
                d="M15 17l5.447 2.724A1 1 0 0 0 21 18.382V7.618a1 1 0 0 0-.553-.894L15 4"
              />
            </svg>
          </div>
          <p>You don't have any tracks yet</p>
          <button
            class="btn-secondary ui-secondary"
            @click="goToUpload"
          >
            Upload a track
          </button>
        </div>

        <div
          v-else-if="search.filteredTracks.value.length === 0"
          class="tracks-empty"
        >
          <p>{{ trackList.hasMore.value ? "No loaded tracks match your search" : "No tracks match your search" }}</p>
          <button
            class="btn-secondary ui-secondary"
            @click="search.clear"
          >
            Clear search
          </button>
        </div>

        <div
          v-else
          class="tracks-list-container"
        >
          <div class="tracks-list">
            <div
              v-for="track in search.filteredTracks.value"
              :key="track.id"
              class="track-card"
              :class="{ selected: selectedTrackIds.includes(track.id) }"
            >
              <label
                class="track-checkbox"
                @click.stop
              >
                <input
                  type="checkbox"
                  :aria-label="`Select ${track.name || 'Unnamed Track'}`"
                  :checked="selectedTrackIds.includes(track.id)"
                  @change="bulkOps.toggleSelection(track.id)"
                >
              </label>
              <a class="track-info min-w-0 text-inherit no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-action"
                 :href="`/track/${track.id}`" @click.exact.prevent="handleOpenTrack(track.id)">
                <h3 class="track-name" :title="track.name || undefined">
                  {{ track.name || "Unnamed Track" }}
                </h3>
                <div class="track-meta">
                  <span v-if="hasMetric(track.length_km)" class="track-stat">
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                    >
                      <path
                        d="M13.5,5.5C14.59,5.5 15.5,4.58 15.5,3.5C15.5,2.38 14.59,1.5 13.5,1.5C12.39,1.5 11.5,2.38 11.5,3.5C11.5,4.58 12.39,5.5 13.5,5.5M9.89,19.38L10.89,15L13,17V23H15V15.5L12.89,13.5L13.5,10.5C14.79,12 16.79,13 19,13V11C17.09,11 15.5,10 14.69,8.58L13.69,7C13.29,6.38 12.69,6 12,6C11.69,6 11.5,6.08 11.19,6.08L6,8.28V13H8V9.58L9.79,8.88L8.19,17L3.29,16L2.89,18L9.89,19.38Z"
                      />
                    </svg>
                    {{ formatDistance(track.length_km) }}
                  </span>
                  <span
                    v-if="hasMetric(track.elevation_gain)"
                    class="track-stat"
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                    >
                      <path
                        d="M16,6L18.29,8.29L13.41,13.17L9.41,9.17L2,16.59L3.41,18L9.41,12L13.41,16L19.71,9.71L22,12V6H16Z"
                      />
                    </svg>
                    {{ Math.round(track.elevation_gain) }} m
                  </span>
                  <span class="mobile-visibility">{{ track.is_public ? "Public" : "Private" }}</span>
                  <span class="track-date">{{
                    formatDate(track.created_at)
                  }}</span>
                </div>
              </a>
              <button
                class="visibility-toggle ui-secondary"
                :class="{ public: track.is_public }"
                :disabled="togglingVisibility === track.id"
                v-tooltip="track.is_public ? 'Make private' : 'Make public'"
                :aria-label="`${track.is_public ? 'Public. Make private' : 'Private. Make public'}: ${track.name || 'Unnamed Track'}`"
                @click.stop="handleToggleVisibility(track, $event)"
              >
                <svg
                  v-if="togglingVisibility === track.id"
                  class="spinner-icon"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                >
                  <circle
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    stroke-width="2"
                    fill="none"
                    stroke-dasharray="31.4"
                    stroke-dashoffset="10"
                  />
                </svg>
                <template v-else>
                  <svg
                    v-if="track.is_public"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                  >
                    <path
                      d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"
                    />
                    <circle
                      cx="12"
                      cy="12"
                      r="3"
                    />
                  </svg>
                  <svg
                    v-else
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                  >
                    <path
                      d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"
                    />
                    <line
                      x1="1"
                      y1="1"
                      x2="23"
                      y2="23"
                    />
                  </svg>
                </template>
                <span>{{ track.is_public ? "Public" : "Private" }}</span>
              </button>
              <ErrorNotice v-if="trackList.visibilityError?.value?.trackId === track.id" class="track-visibility-error flex-col" tabindex="-1">
                <span>{{ trackList.visibilityError.value.message }}</span>
                <template #actions>
                  <button class="ui-secondary" :disabled="togglingVisibility === track.id" @click="handleToggleVisibility(track, $event)">Retry visibility change</button>
                </template>
              </ErrorNotice>
            </div>
          </div>
        </div>

        <button
          v-if="trackList.hasMore.value"
          class="btn-load-more ui-secondary"
          :disabled="trackList.loading.value"
          @click="trackList.loadMore"
        >
          {{ trackList.loading.value ? "Loading..." : "Load more" }}
        </button>
      </section>
    </div>
  </div>
</template>

<script>
// Keep one return point in memory, without persisting account searches or selections.
let accountReturn = null;
</script>
<script setup>
import ErrorNotice from "../components/ErrorNotice.vue";
import { ref, computed, nextTick, onMounted } from "vue";
import { useResizeObserver } from "@vueuse/core";
import { Settings } from "lucide-vue-next";
import { useRouter } from "vue-router";
import { hasMetric } from "../domain/metricAvailability";
import LoginButton from "../components/LoginButton.vue";
import { useAuthStore } from "../stores/auth";
import { useAuth } from "../composables/useAuth";
import { useConfirm } from "../composables/useConfirm";
import { http } from "../http-instance";
import { useTrackList } from "../composables/useTrackList";
import { useModalFocus } from "../composables/useModalFocus";
import { useBulkTrackOperations } from "../composables/useBulkTrackOperations";
import { useSettingsMenu } from "../composables/useSettingsMenu";
import { useNicknameEdit } from "../composables/useNicknameEdit";
import { useTrackSearch } from "../composables/useTrackSearch";

defineOptions({
  name: "AccountView",
});

const router = useRouter();
const { user, isLoading, isInitialized, logout, deleteAccount, initialize } = useAuth();
const { confirm } = useConfirm();

// Composables
const settingsMenu = useSettingsMenu();
function handleCloseSettings() {
  if (!settingsMenu.showMenu.value) return;
  settingsMenu.close();
  settingsMenu.buttonRef.value?.focus();
}
function handleSettingsFocusOut(event) {
  if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) settingsMenu.close();
}
const trackList = useTrackList({ limit: 20 });
const search = useTrackSearch(trackList.tracks);
const remainingTracks = computed(() => Math.max(0, (trackList.total?.value ?? trackList.tracks.value.length) - trackList.tracks.value.length));
const nicknameEdit = useNicknameEdit(computed({ get: () => user.value?.nickname || "", set: value => { if (user.value) useAuthStore().user = { ...user.value, nickname: value }; } }));
const handleEditNickname = () => {
  settingsMenu.close();
  settingsMenu.buttonRef.value?.focus();
  nicknameEdit.open(user.value?.nickname || '');
};
const tracksToolbar = ref(null);
const tracksToolbarHeight = ref(0);
useResizeObserver(tracksToolbar, ([entry]) => {
  tracksToolbarHeight.value = entry.borderBoxSize?.[0]?.blockSize ?? tracksToolbar.value?.getBoundingClientRect().height ?? 0;
});
const nicknameModalElement = ref(null);
useModalFocus(nicknameEdit.showModal, nicknameModalElement, nicknameEdit.close);

const selectedTrackIds = ref([]);
const togglingVisibility = ref(null);
const accountActionPending = ref(null);
const accountActionError = ref('');
const failedAccountAction = ref(null);
const handleRetryAccountAction = () => failedAccountAction.value === 'delete' ? confirmDeleteAccount() : handleLogout();

const allVisibleSelected = computed(() => {
  if (search.filteredTracks.value.length === 0) return false;
  return search.filteredTracks.value.every((track) =>
    selectedTrackIds.value.includes(track.id)
  );
});

const someSelected = computed(() => {
  return (
    selectedTrackIds.value.length > 0 &&
    search.filteredTracks.value.some((track) =>
      selectedTrackIds.value.includes(track.id)
    )
  );
});

const bulkOps = useBulkTrackOperations({
  tracks: trackList.tracks,
  visibleTracks: search.filteredTracks,
  selectedIds: selectedTrackIds,
  allVisibleSelected,
  removeTracks: trackList.removeTracks,
  confirm,
});

const selectShownControl = ref(null);
const tracksHeading = ref(null);

async function handleBulkAction(event, action) {
  visibilityStatus.value = '';
  const trigger = event.currentTarget;
  await action();
  // The disabled trigger cannot receive focus until the confirmation has closed.
  await nextTick();
  if (trigger.isConnected && document.activeElement === document.body) {
    trigger.focus({ preventScroll: true });
  } else if (!trigger.isConnected && document.activeElement === document.body) {
    (selectShownControl.value ?? tracksHeading.value)?.focus({ preventScroll: true });
  }
}

// Utility functions
function formatDistance(km) {
  return `${km.toFixed(1)} km`;
}

function formatDate(dateStr) {
  if (!dateStr) return "";
  const date = new Date(dateStr);
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

const visibilityStatus = ref('');

async function handleToggleVisibility(track, event) {
  const trigger = event?.currentTarget;
  const row = trigger?.closest('.track-card');
  if (togglingVisibility.value) return;
  togglingVisibility.value = track.id;
  visibilityStatus.value = '';
  bulkOps.success.value = null;
  let focusMoved = false;
  const noteFocusMove = (event) => {
    if (event.target !== document.body && event.target !== trigger) focusMoved = true;
  };
  try {
    if (!track.is_public) {
      const accepted = await confirm({
        title: 'Make track public?',
        message: 'Anyone will be able to view this track. You can make it private again from your account.',
        items: [track.name || 'Unnamed Track'],
        confirmText: 'Make public',
      });
      if (!accepted) return;
    }
    document.addEventListener('focusin', noteFocusMove);
    await trackList.toggleVisibility(track.id, !track.is_public);
    if (trackList.visibilityError?.value?.trackId !== track.id) {
      visibilityStatus.value = `${track.name || 'Unnamed Track'} is now ${track.is_public ? 'public' : 'private'}.`;
    }
  } finally {
    togglingVisibility.value = null;
    await nextTick();
    document.removeEventListener('focusin', noteFocusMove);
    if (!focusMoved && row?.isConnected && document.activeElement === document.body) {
      row.querySelector('.visibility-toggle')?.focus({ preventScroll: true });
    }
  }
  if (trackList.visibilityError?.value?.trackId !== track.id) return;
  await nextTick();
  if (focusMoved || !row?.isConnected) return;
  const failure = row.querySelector('.track-visibility-error');
  failure?.focus({ preventScroll: true });
  failure?.scrollIntoView?.({ block: 'nearest' });
}

async function handleLogout() {
  if (accountActionPending.value) return;
  accountActionPending.value = 'logout';
  accountActionError.value = '';
  settingsMenu.close();
  try {
    await logout();
    failedAccountAction.value = null;
    await router.replace("/");
  } catch (cause) {
    accountActionError.value = cause instanceof Error ? cause.message : 'Could not confirm logout. Retry.';
    failedAccountAction.value = 'logout';
  } finally { accountActionPending.value = null; }
}

async function confirmDeleteAccount() {
  if (accountActionPending.value) return;
  accountActionPending.value = 'confirm-delete';
  accountActionError.value = '';
  settingsMenu.close();
  try {
  const confirmed = await confirm({
    title: "Delete Account?",
    message:
      "This will permanently delete your account and all your tracks. This action cannot be undone.",
    confirmText: "Delete Account",
    cancelText: "Cancel",
  });

  if (confirmed) {
    accountActionPending.value = 'delete';
    try {
      await deleteAccount();
      failedAccountAction.value = null;
      await router.replace("/");
    } catch (e) {
      accountActionError.value = e.message || 'Could not delete your account. Retry.';
      failedAccountAction.value = 'delete';
    }
  }
  } finally { accountActionPending.value = null; }
}

function handleOpenTrack(id) {
  accountReturn = {
    position: history.state?.position,
    userId: user.value.id,
    query: search.query.value,
    selected: [...selectedTrackIds.value],
    count: trackList.tracks.value.length,
    id,
  };
  router.push(`/track/${id}`);
}

function goBack() {
  router.push("/");
}

function goToUpload() {
  router.push("/");
}

let pendingReturn = null;

async function loadAccountTracks() {
  const saved = pendingReturn;
  const stillReturning = () => saved && saved.userId === user.value?.id && saved.position === history.state?.position
    && search.query.value === saved.query && !selectedTrackIds.value.length;
  do {
    const before = trackList.tracks.value.length;
    if (before) await trackList.loadMore();
    else await trackList.loadTracks();
    if (trackList.error.value) return;
    if (trackList.tracks.value.length === before) break;
  } while (stillReturning() && trackList.hasMore.value && trackList.tracks.value.length < saved.count);

  pendingReturn = null;
  if (!stillReturning()) return;
  const available = new Set(search.filteredTracks.value.map(track => track.id));
  selectedTrackIds.value = saved.selected.filter(id => available.has(id));
  await nextTick();
  if (document.activeElement === document.body) {
    document.querySelector(`.track-info[href="/track/${CSS.escape(saved.id)}"]`)?.focus();
  }
}

onMounted(async () => {
  pendingReturn = accountReturn;
  accountReturn = null;
  await initialize();
  if (!user.value) return;
  if (pendingReturn && pendingReturn.userId === user.value.id && pendingReturn.position === history.state?.position
    && history.state?.forward === `/track/${pendingReturn.id}`) {
    search.query.value = pendingReturn.query;
  } else pendingReturn = null;
  await loadAccountTracks();
});
</script>

<style scoped>
.account-page {
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--color-canvas);
}

.account-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px max(24px, calc((100% - 1200px) / 2));
  background: var(--color-surface);
  border-block-end: 1px solid var(--color-line);
  position: sticky;
  inset-block-start: 0;
  z-index: 100;
}

.back-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  background: transparent;
  border: 1px solid var(--color-line);
  border-radius: 8px;
  color: var(--color-ink);
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.2s var(--ease-out, ease-out),
    border-color 0.2s var(--ease-out, ease-out);
  flex-shrink: 0;
}

.back-btn:active {
  transform: scale(0.97);
}

@media (hover: hover) and (pointer: fine) {
  .back-btn:hover {
    background: var(--color-canvas);
    border-color: var(--color-line);
  }
}

.header-profile {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  min-width: 0;
}

.header-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  overflow: clip;
  background: var(--color-line);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--color-muted);
  flex-shrink: 0;
}

.header-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.header-user-name {
  min-width: 0;
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.header-actions {
  position: relative;
  flex-shrink: 0;
}

.settings-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  background: transparent;
  border: 1px solid var(--color-line);
  border-radius: 8px;
  color: var(--color-ink);
  cursor: pointer;
  transition: background-color 0.2s var(--ease-out, ease-out),
    border-color 0.2s var(--ease-out, ease-out);
}

.settings-btn:active {
  transform: scale(0.95);
}

@media (hover: hover) and (pointer: fine) {
  .settings-btn:hover {
    background: var(--color-canvas);
    border-color: var(--color-line);
  }
}

.settings-menu {
  position: absolute;
  inset-block-start: calc(100% + 8px);
  inset-inline-end: 0;
  min-width: 200px;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: 12px;
  box-shadow: var(--control-shadow);
  padding: 6px;
  z-index: 1000;
}

.menu-item {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  background: transparent;
  border: none;
  border-radius: 8px;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--color-ink);
  text-align: start;
  cursor: pointer;
  transition: background-color 0.15s var(--ease-out, ease-out);
}

.menu-item:active {
  transform: scale(0.97);
}

@media (hover: hover) and (pointer: fine) {
  .menu-item:hover {
    background: var(--color-canvas);
  }
}

.menu-item-danger {
  color: var(--color-danger);
}

@media (hover: hover) and (pointer: fine) {
  .menu-item-danger:hover {
    background: color-mix(in oklch, var(--color-danger) 6%, var(--color-surface));
  }
}

.menu-separator {
  height: 1px;
  background: var(--color-line);
  margin: 6px 0;
}

/* Modal */
.modal-overlay {
  position: fixed;
  inset: 0;
  background: var(--overlay-scrim);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2000;
  padding: 16px;
}

.modal-content {
  box-sizing: border-box;
  width: 100%;
  max-width: 480px;
  max-height: calc(100dvh - 32px);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 16px 24px;
  border-block-end: 1px solid var(--color-line);
}

.modal-header h3 {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 600;
  color: var(--color-ink);
}

.modal-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  background: transparent;
  border: none;
  border-radius: 8px;
  color: var(--color-muted);
  cursor: pointer;
  transition: background-color 0.15s var(--ease-out, ease-out),
    color 0.15s var(--ease-out, ease-out);
}

.modal-close:active {
  transform: scale(0.95);
}

@media (hover: hover) and (pointer: fine) {
  .modal-close:hover {
    background: var(--color-canvas);
    color: var(--color-ink);
  }
}

.modal-body {
  padding: 24px;
}

.modal-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  padding: 16px 24px;
  border-block-start: 1px solid var(--color-line);
}

.form-group {
  margin-block-end: 0;
}

.form-label {
  display: block;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--color-ink);
  margin-block-end: 8px;
}




.form-input {
  box-sizing: border-box;
}

.form-error { margin-block-start: 8px; }

.form-hint {
  margin: 8px 0 0 0;
  font-size: 0.8125rem;
  color: var(--color-muted);
}

.account-signin {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  max-width: 448px;
  margin: 0 auto;
  padding: 48px 24px;
  text-align: center;
}

.account-signin h2 {
  margin: 0;
  font-size: 1.40625rem;
  font-weight: 600;
  line-height: var(--leading-snug);
}

.account-signin p {
  margin: 0;
  max-width: 32ch;
  color: var(--color-muted);
  line-height: 1.5;
}

.loading-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 64px 24px;
  gap: 16px;
  color: var(--color-muted);
}

.spinner {
  width: 40px;
  height: 40px;
  border: 3px solid var(--color-line);
  border-block-start-color: var(--color-action);
  border-radius: 50%;
}

.spinner-small {
  width: 20px;
  height: 20px;
  border: 2px solid var(--color-line);
  border-block-start-color: var(--color-action);
  border-radius: 50%;
}

@media (prefers-reduced-motion: no-preference) {
  .spinner,
  .spinner-small,
  .spinner-icon {
    animation: spin 1s linear infinite;
  }
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.account-content {
  max-width: 1200px;
  margin: 0 auto;
  padding: 24px;
}

.account-section {
  overflow: clip;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 24px;
  border-block-end: 1px solid var(--color-line);
}

.section-header h2 {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 600;
  color: var(--color-ink);
}

.track-count {
  font-size: 0.875rem;
  color: var(--color-muted);
  font-variant-numeric: tabular-nums;
}

/* Tracks Section */
.tracks-toolbar {
  display: grid;
  grid-template-columns: minmax(200px, 1fr) auto;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 24px;
  border-block-end: 1px solid var(--color-line);
  background: var(--color-surface);
}

@media (min-width: 1024px) and (min-height: 480px) {
  .account-page {
    /* Each bar contains a 44px control, 16px padding on each side and a divider. */
    --bar-height: calc(44px + 32px + 1px);
    scroll-padding-block-start: calc(var(--bar-height) + var(--tracks-toolbar-height, var(--bar-height)) + 12px);
  }
  .tracks-toolbar {
    position: sticky;
    inset-block-start: var(--bar-height);
    z-index: 1;
  }
}

.search-scope,
.search-more,
.bulk-error {
  grid-column: 1 / -1;
  margin: 0;
}

.search-more {
  justify-self: start;
}

.search-box {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: min(200px, 100%);
  min-height: 44px;
  box-sizing: border-box;
  max-width: 400px;
  padding: 8px 12px;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: 8px;
  color: var(--color-muted);
}

.search-box:focus-within {
  border-color: var(--color-action);
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.search-input {
  flex: 1;
  min-width: 0;
  width: 100%;
  border: none;
  background: transparent;
  color: var(--color-ink);
  font-size: 1rem; /* 16px: iOS Safari zooms below this */
}

.search-input:focus-visible {
  outline: none;
}

.search-input::placeholder {
  color: var(--color-muted);
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.select-all-label {
  display: flex;
  align-items: center;
  min-height: 44px;
  gap: 8px;
  font-size: 0.8125rem;
  color: var(--color-muted);
  cursor: pointer;
  user-select: none;
}

.select-all-label input {
  cursor: pointer;
}

.btn-bulk {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  background: var(--color-canvas);
  border: 1px solid var(--color-line);
  border-radius: 8px;
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--color-ink);
  cursor: pointer;
  transition: background-color 0.15s var(--ease-out, ease-out),
    border-color 0.15s var(--ease-out, ease-out);
}

.btn-bulk:active:not(:disabled) {
  transform: scale(0.97);
}

@media (hover: hover) and (pointer: fine) {
  .btn-bulk:hover:not(:disabled) {
    background: var(--color-line);
    border-color: var(--color-muted);
  }
}

.btn-bulk:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-bulk-danger {
  color: var(--color-danger);
  border-color: var(--color-danger);
}

@media (hover: hover) and (pointer: fine) {
  .btn-bulk-danger:hover:not(:disabled) {
    background: color-mix(in oklch, var(--color-danger) 6%, var(--color-surface));
    border-color: var(--color-danger);
  }
}

.tracks-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 32px;
  color: var(--color-muted);
}

.tracks-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 48px 24px;
  text-align: center;
  gap: 16px;
}

.empty-icon {
  color: var(--color-line);
}

.tracks-empty p {
  margin: 0;
  color: var(--color-muted);
}

.tracks-list-container {
  overflow: visible;
}

.tracks-list {
  padding: 0;
}

.track-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 16px 24px;
  border-block-end: 1px solid var(--color-line);
  transition: background-color 0.15s var(--ease-out, ease-out);
}

.track-visibility-error { scroll-margin-block: 96px 16px; flex-basis: 100%; }

.mobile-visibility,
.bulk-label-mobile {
  display: none;
}

.track-card:last-child {
  border-block-end: none;
}

@media (hover: hover) and (pointer: fine) {
  .track-card:hover {
    background: var(--color-canvas);
  }
  .track-info:hover .track-name { color: var(--color-action); }
}

.track-card.selected {
  background: var(--color-soft);
}

.track-checkbox {
  flex-shrink: 0;
  display: grid;
  place-items: center;
  width: 44px;
  min-height: 44px;
  cursor: pointer;
}

.track-checkbox input {
  width: 16px;
  height: 16px;
  cursor: pointer;
}

.track-info {
  min-height: 44px;
  flex: 1;
  min-width: 0;
  cursor: pointer;
}

.track-name {
  margin: 0 0 6px 0;
  font-size: 0.95em;
  font-weight: 600;
  color: var(--color-ink);
  white-space: nowrap;
  overflow: clip;
  text-overflow: ellipsis;
}

.track-card.selected .track-name {
  display: block;
  white-space: normal;
  overflow-wrap: anywhere;
  overflow: visible;
  -webkit-line-clamp: unset;
}

.track-meta {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.track-stat {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-muted);
}

.track-stat svg {
  color: var(--color-muted);
}

.track-date {
  font-size: 0.8125rem;
  color: var(--color-muted);
}

.visibility-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 44px;
  min-height: 44px;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 0.8125rem;
  font-weight: 600;
  background: var(--color-canvas);
  color: var(--color-muted);
  border: 1px solid var(--color-line);
  cursor: pointer;
  transition: background-color 0.15s var(--ease-out, ease-out),
    border-color 0.15s var(--ease-out, ease-out);
  flex-shrink: 0;
}

.visibility-toggle:active:not(:disabled) {
  transform: scale(0.97);
}

.visibility-toggle:disabled {
  opacity: 0.7;
  cursor: not-allowed;
}

.visibility-toggle.public {
  background: color-mix(in oklch, var(--color-success) 6%, var(--color-surface));
  color: var(--color-success);
  border-color: color-mix(in oklch, var(--color-success) 30%, var(--color-line));
}

@media (hover: hover) and (pointer: fine) {
  .visibility-toggle:hover:not(:disabled) {
    background: var(--color-line);
    border-color: var(--color-line);
  }

  .visibility-toggle.public:hover:not(:disabled) {
    background: color-mix(in oklch, var(--color-success) 10%, var(--color-surface));
    border-color: var(--color-success);
  }
}

.btn-load-more {
  display: block;
  width: calc(100% - 48px);
  margin: 16px 24px 24px;
  padding: 12px;
  background: var(--color-canvas);
  border: 1px solid var(--color-line);
  border-radius: 8px;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--color-ink);
  cursor: pointer;
  transition: background-color 0.2s var(--ease-out, ease-out),
    border-color 0.2s var(--ease-out, ease-out);
}

.btn-load-more:active:not(:disabled) {
  transform: scale(0.97);
}

@media (hover: hover) and (pointer: fine) {
  .btn-load-more:hover:not(:disabled) {
    background: var(--color-line);
  }
}

.btn-load-more:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

/* Mobile responsiveness */
@media (max-width: 640px) {
  .account-header {
    padding: 12px 16px;
  }

  .back-btn span {
    display: none;
  }

  .back-btn {
    min-width: 44px;
    min-height: 44px;
    padding: 8px;
  }

  .header-user-name {
    font-size: 0.875rem;
  }

  .header-avatar {
    width: 32px;
    height: 32px;
  }

  .settings-menu {
    inset-inline-end: -8px;
  }

  .modal-overlay {
    padding: 0;
    align-items: flex-end;
  }

  .modal-content {
    max-height: 100dvh;
    overflow-y: auto;
    border-radius: 12px 12px 0 0;
    max-width: none;
  }

  .account-content {
    padding: 16px;
  }

  .section-header {
    padding: 16px;
  }

  .tracks-toolbar {
    padding: 12px 16px;
    grid-template-columns: minmax(0, 1fr);
    align-items: stretch;
    gap: 12px;
  }

  .search-box {
    max-width: none;
  }

  .toolbar-actions {
    justify-content: flex-start;
    gap: 8px;
  }

  .select-all-label {
    min-width: 44px;
  }

  .toolbar-actions:has(.btn-bulk) .select-all-label span,
  .btn-bulk svg,
  .bulk-label-desktop {
    display: none;
  }

  .bulk-label-mobile {
    display: inline;
  }

  .mobile-visibility {
    display: inline;
    font-size: 0.8125rem;
    color: var(--color-muted);
  }

  .btn-bulk {
    gap: 4px;
    padding-inline: 8px;
  }

  .track-card {
    padding: 16px;
  }

  .track-name {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    white-space: normal;
    overflow: hidden;
    overflow-wrap: anywhere;
    line-height: var(--leading-snug);
  }

  .visibility-toggle span {
    display: none;
  }

  .visibility-toggle {
    padding: 8px;
    border-radius: 8px;
  }

  .btn-load-more {
    width: calc(100% - 40px);
    margin: 16px 20px 20px;
  }
}
</style>
