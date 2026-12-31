<template>
  <header
    :inert="inert || undefined"
    class="editor-heading pointer-events-none relative flex shrink-0 items-center justify-between gap-2 text-ink"
  >
    <div class="editor-surface pointer-events-auto flex min-w-0 items-center gap-1 p-1">
      <RouterLink to="/" class="editor-control shrink-0" aria-label="Back to map" title="Back to map">
        <ArrowLeft :size="19" aria-hidden="true" />
      </RouterLink>
      <strong v-if="loadFailed" class="px-2 text-[15px]" data-testid="top-bar-track-name">Track unavailable</strong>
      <button
        v-else
        class="editor-control min-w-0 gap-2 px-2 text-left"
        data-testid="edit-track-details"
        :title="trackName.trim() || suggestedTrackName || 'New track'"
        @click="emit('editDetails')"
      >
        <span class="min-w-0">
          <strong class="block truncate text-[15px]" data-testid="top-bar-track-name">{{
            inert ? "Loading track…" : trackName.trim() || suggestedTrackName || "New track"
          }}</strong>
          <span
            v-if="savedTrackId && !isDirty && !inert && !saving"
            class="block text-xs text-success"
            data-testid="top-bar-saved-badge"
            role="status"
            >Saved</span
          >
          <span v-else id="editor-save-state" role="status" class="block truncate text-xs font-normal text-muted">{{
            inert ? "Please wait" : saving ? "Saving…" : !savedTrackId ? "Public on save" : isDirty ? "Unsaved changes" : "Draft"
          }}</span>
        </span>
        <span class="sr-only">Edit track details</span>
        <Pencil :size="14" class="shrink-0 text-muted" aria-hidden="true" />
      </button>
    </div>

    <div v-if="!loadFailed" class="editor-surface pointer-events-auto flex shrink-0 items-center gap-1 p-1">
      <div class="editor-history flex">
        <button
          class="editor-control"
          aria-label="Undo"
          title="Undo (Ctrl/⌘ Z)"
          data-testid="left-rail-undo"
          :disabled="!canUndo"
          @click="emit('undo')"
        >
          <Undo2 :size="19" />
        </button>
        <button
          class="editor-control"
          aria-label="Redo"
          title="Redo (Ctrl/⌘ Shift Z)"
          data-testid="left-rail-redo"
          :disabled="!canRedo"
          @click="emit('redo')"
        >
          <Redo2 :size="19" />
        </button>
      </div>
      <div ref="menu" class="relative" @keydown.esc="handleMenuEscape">
        <button
          ref="toggle"
          type="button"
          class="editor-control"
          aria-label="More"
          title="More · Keyboard shortcuts (?)"
          :aria-expanded="open"
          :aria-controls="open ? 'editor-overflow-menu' : undefined"
          data-testid="top-bar-overflow-toggle"
          @click="open = !open"
        >
          <Ellipsis :size="20" />
        </button>
        <div
          v-if="open"
          id="editor-overflow-menu"
          class="editor-menu editor-surface absolute top-full mt-2 grid gap-1 p-3"
          data-testid="top-bar-overflow-menu"
          @keydown.esc.stop="handleClose"
        >
          <button
            class="editor-control justify-start gap-3 px-2"
            @click="
              emit('openTools');
              handleClose();
            "
          >
            <SlidersHorizontal :size="18" /> Route tools
          </button>
          <button
            class="editor-control justify-start gap-3 px-2"
            @click="
              handleClose();
              emit('shortcuts');
            "
          >
            <Keyboard :size="18" /> Keyboard shortcuts <kbd class="ml-auto">?</kbd>
          </button>
          <label class="flex min-h-11 items-center gap-3 px-2 text-sm">
            <input
              type="checkbox"
              class="m-0 size-4 accent-action"
              data-testid="top-bar-distance-markers"
              :checked="showDistanceMarkers"
              @change="emit('toggleDistanceMarkers')"
            />
            Distance markers
          </label>
          <label class="flex items-center justify-between gap-3 px-2 text-sm">
            Snap to roads
            <select
              class="min-h-11 rounded-control border border-line bg-white px-2 text-base"
              aria-label="Snap to roads"
              :value="snapToRoadMode"
              data-testid="top-bar-snap-mode"
              @change="emit('setSnapToRoadMode', ($event.target as HTMLSelectElement).value)"
            >
              <option value="auto">Auto</option>
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </label>
          <p
            v-if="graphCoverage && routingMode === 'auto'"
            class="m-0 px-2 py-2 text-[13px] text-muted"
            data-testid="routing-coverage"
          >
            Road coverage · {{ graphCoverage }}
          </p>
          <div class="mt-1 border-t border-line pt-2">
            <span class="px-2 text-[13px] font-medium text-muted">
              {{ savedTrackId && !isDirty ? "Export route" : "Save to export GPX, KML or GeoJSON" }}
            </span>
            <div v-if="savedTrackId && !isDirty" class="flex gap-1">
              <button
                v-for="format in formats"
                :key="format"
                class="editor-control flex-1 px-2 text-action"
                :disabled="totalPoints < 2"
                :data-testid="'top-bar-export-' + format"
                @click="
                  emit('export', format);
                  handleClose();
                "
              >
                {{ format === "geojson" ? "GeoJSON" : format.toUpperCase() }}
              </button>
            </div>
          </div>
        </div>
      </div>
      <button
        class="save-action inline-flex min-h-11 items-center justify-center gap-2 rounded-control border-0 bg-action px-4 text-sm font-semibold text-white hover:bg-action-hover disabled:cursor-default disabled:bg-canvas disabled:text-muted"
        :disabled="!canSave || saving"
        :title="saveReason || (savedTrackId ? 'Save track (Ctrl/⌘ + S)' : 'Save public track (Ctrl/⌘ + S)')"
        :aria-describedby="[saveReason && 'save-reason', !savedTrackId && 'editor-save-state'].filter(Boolean).join(' ') || undefined"
        data-testid="top-bar-save"
        @click="emit('save')"
      >
        <Check class="save-check" :size="17" aria-hidden="true" />{{ saving ? "Saving…" : "Save" }}
      </button>
      <span v-if="saveReason" id="save-reason" class="sr-only" data-testid="save-requirements">{{
        saveReason
      }}</span>
    </div>
  </header>
  <ErrorNotice
    v-if="!loadFailed && routingMode === 'auto' && graphError"
    :inert="inert || undefined"
    class="routing-alert flex flex-wrap items-center justify-center gap-x-3 bg-amber-50 px-3 text-sm text-ink"
    data-testid="top-bar-status"
  >
    <span>Road routing unavailable. {{ pointError }}</span>
    <template #actions>
      <button
        class="editor-control px-2 text-action"
        data-testid="top-bar-reload-graph"
        @click="emit('reloadGraph')"
      >
        Retry
      </button>
      <button
        class="editor-control px-2 text-action"
        data-testid="top-bar-switch-to-manual"
        @click="emit('switchToManual')"
      >
        Draw straight
      </button>
    </template>
  </ErrorNotice>
</template>

<script setup lang="ts">
import ErrorNotice from "../ErrorNotice.vue";
import { onBeforeUnmount, onMounted, ref } from "vue";
import { ArrowLeft, Check, Ellipsis, Keyboard, Pencil, Redo2, SlidersHorizontal, Undo2 } from "lucide-vue-next";

withDefaults(
  defineProps<{
    inert?: boolean;
    loadFailed?: boolean;
    trackName?: string;
    suggestedTrackName?: string;
    totalPoints?: number;
    canSave?: boolean;
    saving?: boolean;
    canUndo?: boolean;
    canRedo?: boolean;
    savedTrackId?: string | null;
    isDirty?: boolean;
    saveReason?: string;
    showDistanceMarkers?: boolean;
    snapToRoadMode?: string;
    routingMode?: string;
    graphCoverage?: string;
    graphError?: string | null;
    pointError?: string;
  }>(),
  { trackName: "", totalPoints: 0, snapToRoadMode: "auto" },
);
const emit = defineEmits([
  "editDetails",
  "shortcuts",
  "save",
  "undo",
  "redo",
  "export",
  "openTools",
  "toggleDistanceMarkers",
  "setSnapToRoadMode",
  "reloadGraph",
  "switchToManual",
]);
const open = ref(false);
const menu = ref<HTMLElement>();
const toggle = ref<HTMLButtonElement>();
const formats = ["gpx", "kml", "geojson"];
function handleClose() {
  open.value = false;
  toggle.value?.focus();
}
function handleMenuEscape(event: KeyboardEvent) {
  if (!open.value) return;
  event.stopPropagation();
  handleClose();
}
function handleOutside(event: Event) {
  if (open.value && !menu.value?.contains(event.target as Node)) open.value = false;
}
onMounted(() => {
  document.addEventListener("pointerdown", handleOutside);
  document.addEventListener("focusin", handleOutside);
});
onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", handleOutside);
  document.removeEventListener("focusin", handleOutside);
});
</script>

<style scoped>
.editor-heading {
  z-index: 710;
}
.editor-menu {
  right: -72px;
  width: min(270px, calc(100vw - 24px));
  max-height: calc(100dvh - 95px);
  overflow: auto;
}
.routing-alert,
.routing-alert .editor-control {
  font-size: 14px;
}
.editor-history {
  border-inline-end: 1px solid var(--color-line);
  padding-inline-end: 4px;
}
@media (min-width: 760px) {
  .editor-heading {
    position: absolute;
    inset: 12px 12px auto;
  }
  .editor-heading > :first-child {
    max-width: min(42vw, 420px);
  }
  .editor-heading:has(+ .routing-alert) {
    position: relative;
    inset: auto;
    padding: 4px 12px;
  }
  .editor-menu {
    right: 0;
  }
}
@media (max-width: 759px) {
  .editor-heading {
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-line);
    padding: 2px 6px;
    gap: 0;
  }
  .editor-heading > .editor-surface {
    border: 0;
    box-shadow: none;
    padding: 0;
  }
  .routing-alert {
    padding-right: 116px;
    min-height: 68px;
    font-size: 14px;
  }
  .editor-history {
    position: absolute;
    top: calc(100% + 12px);
    right: 12px;
    padding: 2px;
    border: 1px solid var(--color-line);
    border-radius: 12px;
    background: white;
    box-shadow: 0 2px 8px #17365320;
  }
  .save-check {
    display: none;
  }
}
@media (min-width: 560px) and (max-width: 759px) and (max-height: 520px) {
  .editor-history {
    position: static;
    border: 0;
    border-inline-end: 1px solid var(--color-line);
    border-radius: 0;
    padding: 0 4px 0 0;
    box-shadow: none;
  }
}
</style>
