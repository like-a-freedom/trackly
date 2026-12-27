<template>
  <button
    type="button" class="search-button map-tool"
    aria-keyshortcuts="/"
    v-tooltip="'Search tracks'" :aria-label="'Search tracks'"
    @click="openSearch"
  >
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
  </button>
</template>

<script setup lang="ts">
const emit = defineEmits<{
  "open-search": [];
}>();

const openSearch = () => {
  emit("open-search");
};
</script>
