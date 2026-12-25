<template>
  <transition name="toast-fade">
    <div
      v-if="internalVisible"
      class="toast ui-surface ui-reveal"
      :class="type"
      role="status"
      aria-live="polite"
    >
      <component :is="statusIcon" aria-hidden="true" :size="20" class="shrink-0" />
      <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{{ message }}</span>
      <button
        class="toast-close ui-control shrink-0"
        type="button"
        aria-label="Dismiss notification"
        @click="close"
      >
        <X aria-hidden="true" :size="18" />
      </button>
    </div>
  </transition>
</template>
<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-vue-next';

interface Props {
  message: string;
  type?: string;
  duration?: number;
}

const props = withDefaults(defineProps<Props>(), {
  type: 'info',
  duration: 3000
});

const emit = defineEmits<{
  close: [];
}>();
const statusIcon = computed(() => {
  switch (props.type) {
    case 'error': return CircleAlert;
    case 'success': return CircleCheck;
    case 'warning': return TriangleAlert;
    default: return Info;
  }
});
const internalVisible = ref(false);
let timer: ReturnType<typeof setTimeout> | null = null;
function close() {
  internalVisible.value = false;
  emit('close');
}
watch(() => props.message, (msg) => {
  if (msg) {
    internalVisible.value = true;
    if (timer) clearTimeout(timer);
    if (props.duration > 0) {
      timer = setTimeout(close, props.duration);
    }
  } else {
    internalVisible.value = false;
    if (timer) clearTimeout(timer);
  }
});
onUnmounted(() => { if (timer) clearTimeout(timer); });
</script>
<style scoped>
.toast {
  position: fixed;
  z-index: 3000;
  inset-block-end: calc(var(--map-bottom) + 52px);
  inset-inline-start: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 4px 4px 12px;
  box-sizing: border-box;
  width: max-content;
  max-width: min(440px, calc(100dvw - var(--map-left) - var(--map-right)));
  font: 500 var(--text-sm)/var(--leading-snug) system-ui, sans-serif;
}
.toast > svg { color: var(--color-action); }
.toast.success > svg { color: var(--color-success); }
.toast.warning > svg { color: var(--color-warning); }
.toast.error > svg { color: var(--color-danger); }
.toast-fade-enter-from, .toast-fade-leave-to { opacity: 0; }
</style>
