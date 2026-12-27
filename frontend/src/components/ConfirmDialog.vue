<template>
  <transition name="dialog-fade">
    <div
      v-if="visible"
      class="dialog-overlay ui-reveal"
      @click="onOverlayClick"
    >
      <div
        ref="dialogElement"
        class="dialog ui-surface"
        :aria-describedby="items?.length === 1 ? `${messageId} ${messageId}-items` : messageId"
        role="dialog"
        aria-modal="true"
        :aria-label="title || 'Confirm action'"
        tabindex="-1"
        @keydown="handleKeydown"
        @click.stop
      >
        <div class="dialog-content" :tabindex="items?.length ? 0 : undefined">
          <h3
            v-if="title"
            class="dialog-title"
          >
            {{ title }}
          </h3>
          <p :id="messageId" class="dialog-message">
            {{ message }}
          </p>
          <ul v-if="items?.length" :id="`${messageId}-items`" class="mt-2 mb-0 ps-5 text-sm">
            <li v-for="(item, index) in items" :key="index" class="mt-1">{{ item }}</li>
          </ul>
        </div>
        <div class="dialog-actions">
          <button
            class="dialog-btn dialog-btn-cancel ui-secondary"
            @click="onCancel"
          >
            {{ cancelText }}
          </button>
          <button
            class="dialog-btn dialog-btn-confirm ui-danger"
            @click="onConfirm"
          >
            {{ confirmText }}
          </button>
        </div>
      </div>
    </div>
  </transition>
</template>

<script setup lang="ts">
import { ref, nextTick, onBeforeUnmount, useId } from 'vue';
import { useModalIsolation } from '../composables/useModalIsolation';

interface Props {
  title?: string;
  message: string;
  items?: string[];
  confirmText?: string;
  cancelText?: string;
  closeOnOverlay?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  title: '',
  confirmText: 'Confirm',
  cancelText: 'Cancel',
  closeOnOverlay: true
});

const emit = defineEmits<{
  confirm: [];
  cancel: [];
  close: [];
}>();

const messageId = useId();
const visible = ref(false);
const dialogElement = ref<HTMLElement | null>(null);
useModalIsolation(visible, dialogElement);
let previousFocus: HTMLElement | null = null;
let previousOverflow = '';

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') { event.preventDefault(); onCancel(); return; }
  if (event.key !== 'Tab') return;
  const focusable = Array.from(dialogElement.value?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, select, textarea, [tabindex="0"]') ?? []);
  const first = focusable[0];
  const last = focusable.at(-1);
  if (!first) { event.preventDefault(); dialogElement.value?.focus(); return; }
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}


function show() {
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  previousOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  visible.value = true;
  nextTick(() => dialogElement.value?.querySelector<HTMLElement>('button')?.focus());
}

function hide() {
  visible.value = false;
  document.body.style.overflow = previousOverflow;
  previousFocus?.focus();
}

function onConfirm() {
  emit('confirm');
  hide();
}

function onCancel() {
  emit('cancel');
  hide();
}

function onOverlayClick() {
  if (props.closeOnOverlay) {
    onCancel();
  }
}

onBeforeUnmount(() => { if (visible.value) hide(); });

defineExpose({
  show,
  hide
});
</script>

<style scoped>
.dialog-overlay {
  position: fixed;
  inset: 0;
  background: var(--overlay-scrim);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 4000;
  padding: var(--map-top) var(--map-right) var(--map-bottom) var(--map-left);
}
.dialog {
  display: flex;
  flex-direction: column;
  inline-size: min(440px, 100%);
  max-block-size: 100%;
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.dialog-content {
  padding: 20px;
  overflow: auto;
  overflow-wrap: anywhere;
  min-block-size: 44px;
}
.dialog-title { margin: 0 0 8px; font-size: var(--text-md); font-weight: var(--weight-bold); }
.dialog-message { margin: 0; font-size: var(--text-sm); line-height: var(--leading-normal); }
.dialog-actions {
  flex-shrink: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
  padding: 0 20px 20px;
}
.dialog-btn { min-width: 80px; max-width: 100%; }
.dialog-fade-enter-from, .dialog-fade-leave-to { opacity: 0; }
@media (max-width: 500px) {
  .dialog-content { padding: 16px; }
  .dialog-actions { padding: 0 16px 16px; flex-direction: column-reverse; }
  .dialog-btn { width: 100%; }
}
</style>
