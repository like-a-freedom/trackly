<script setup lang="ts">
import { useId } from 'vue';
import { ChevronDown, CircleAlert } from 'lucide-vue-next';
import type { ApiError } from '../errors/apiError';

defineProps<{ title?: string; error?: ApiError }>();
const titleId = useId();
</script>

<template>
  <section
    role="alert"
    aria-atomic="true"
    :aria-labelledby="title ? titleId : undefined"
    :tabindex="error ? -1 : undefined"
    class="error-notice box-border min-w-0 text-start text-sm leading-5 text-ink [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
    :class="error ? 'rounded-control border border-line bg-surface p-3' : 'flex items-start gap-2'"
  >
    <div class="flex min-w-0 flex-auto items-start gap-2">
      <CircleAlert aria-hidden="true" class="mt-0.5 h-4 w-4 shrink-0 text-danger" />
      <div class="min-w-0 flex-1">
        <p v-if="title" :id="titleId" class="m-0 font-semibold">{{ title }}</p>
        <template v-if="error">
          <p class="m-0 mbs-1">{{ error.message }}</p>
          <p class="m-0 mbs-2 text-muted">{{ error.action }}</p>
        </template>
        <slot />
      </div>
    </div>
    <slot name="actions" />
    <details v-if="error && (error.status || error.reference)" class="group mbs-2 border-bs border-line">
      <summary class="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-muted hover:bg-canvas active:bg-canvas focus-visible:outline-2 focus-visible:outline-focus-ring">
        <span>Technical details</span>
        <ChevronDown aria-hidden="true" class="h-4 w-4 shrink-0 group-open:rotate-180" />
      </summary>
      <dl class="m-0 grid gap-2 text-xs">
        <div v-if="error.status"><dt class="font-semibold">Response</dt><dd class="m-0">HTTP {{ error.status }}</dd></div>
        <div><dt class="font-semibold">Request</dt><dd class="m-0">{{ error.method }} {{ error.path }}</dd></div>
        <div v-if="error.reference"><dt class="font-semibold">Error reference</dt><dd class="m-0 select-all">{{ error.reference }}</dd></div>
      </dl>
    </details>
  </section>
</template>
