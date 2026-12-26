<script setup lang="ts">
import { MapPinOff } from 'lucide-vue-next';

defineProps<{ title: string; description: string }>();
</script>

<template>
  <main class="error-message box-border flex h-full overflow-y-auto bg-canvas p-4 text-center text-ink">
    <section class="m-auto max-w-sm">
      <MapPinOff aria-hidden="true" :size="32" class="text-muted" />
      <h2 class="mb-2 mt-4 text-xl font-semibold">{{ title }}</h2>
      <p class="m-0 text-base leading-normal text-muted [text-wrap:pretty]">{{ description }}</p>
      <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
        <slot>
          <RouterLink class="ui-primary inline-flex box-border items-center no-underline" to="/">Back to map</RouterLink>
        </slot>
      </div>
    </section>
  </main>
</template>
