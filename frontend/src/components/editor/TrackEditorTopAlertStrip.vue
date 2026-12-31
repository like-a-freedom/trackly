<template>
  <section
    v-if="showDraftBanner || error || message"
    data-testid="top-alert-strip"
    aria-label="Editor alerts"
    class="pointer-events-none flex flex-col items-center gap-1 text-sm"
  >
    <div
      v-if="showDraftBanner"
      class="editor-surface pointer-events-auto flex flex-wrap items-center justify-center gap-x-1 p-1"
      data-testid="top-alert-draft"
    >
      <span class="px-2">{{ dirty ? "New changes have no local backup" : "Unsaved draft found" }}</span>
      <button
        class="editor-control px-2 text-action"
        data-testid="top-alert-restore-draft"
        @click="$emit('restoreDraft')"
      >
        Restore
      </button>
      <button class="editor-control px-2" data-testid="top-alert-delete-draft" @click="$emit('deleteDraft')">
        Discard draft
      </button>
    </div>
    <ErrorNotice
      v-if="error"
      class="editor-surface pointer-events-auto px-3 py-2"
      data-testid="top-alert-error"
    >{{ error }}</ErrorNotice>
    <div
      v-if="!error && !showDraftBanner && message"
      class="editor-surface px-3 py-2 font-medium"
      data-testid="top-alert-tips"
      role="status"
    >
      {{ message }}
    </div>
  </section>
</template>
<script setup lang="ts">
import ErrorNotice from "../ErrorNotice.vue";
import { computed } from "vue";
const props = defineProps<{
  showDraftBanner?: boolean;
  dirty?: boolean;
  error?: string | null;
  totalPoints: number;
  hint?: string;
}>();
defineEmits(["restoreDraft", "deleteDraft"]);
const message = computed(
  () =>
    props.hint ??
    (props.totalPoints === 0
      ? "Select a starting point on the map"
      : props.totalPoints === 1
        ? "Add a second point to draw the route"
        : ""),
);
</script>
