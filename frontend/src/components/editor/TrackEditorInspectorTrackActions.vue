<template>
  <section
    class="sidebar-section"
    data-testid="track-actions"
  >
    <div class="section-header">
      <h3 class="section-title">
        Track actions
      </h3>
    </div>
    <div class="track-actions">
      <button
        class="btn-secondary btn-sm ui-secondary"
        v-if="canDuplicate"
        data-testid="duplicate-track-btn"
        @click="$emit('duplicateTrack')"
      >
        Duplicate track
      </button>
      <button
        class="btn-secondary btn-sm ui-secondary"
        data-testid="reverse-track-btn"
        @click="$emit('reverseTrack')"
      >
        Reverse track
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ canDuplicate?: boolean }>(), { canDuplicate: true });
defineEmits(["duplicateTrack", "reverseTrack"]);
</script>

<style scoped>
.sidebar-section {
  padding: 12px;
  border-block-end: 1px solid oklch(95.5% 0 none);
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-ink);
  margin: 0 0 8px;
}

.track-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.btn-sm {
  padding: 4px 10px;
}
</style>
