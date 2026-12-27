<script lang="ts">
let nextHintId = 0;
let closeActiveHint: (() => void) | undefined;
</script>
<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
const props = defineProps<{target: HTMLElement; text: string}>();
const tooltip = ref<HTMLElement>();
const placement = props.target.closest<HTMLElement>('[data-hint-placement]')?.dataset.hintPlacement;
const shortcut = props.target.getAttribute('aria-keyshortcuts');
// The module-scoped counter is read by the next mounted instance.
// eslint-disable-next-line no-useless-assignment
const id = `hint-${nextHintId++}`;
const anchor = `--${id.replace(/[^a-zA-Z0-9-]/g, '-')}`;
const hintAnchor = placement === 'sheet' ? '--track-sheet'
  : placement === 'filter-actions' ? '--filter-actions' : anchor;
let timer: ReturnType<typeof setTimeout> | undefined;
let oldAnchor = '';
const visibilityObserver = new MutationObserver(() => {
  if (!props.target.isConnected || props.target.closest('[inert]')) handleHide();
});
function handleHide() {
  clearTimeout(timer);
  visibilityObserver.disconnect();
  tooltip.value?.hidePopover?.();
  if (closeActiveHint === handleHide) closeActiveHint = undefined;
  document.removeEventListener('pointerdown', handleOutside, true);
  document.removeEventListener('keydown', handleKey, true);
  window.removeEventListener('scroll', handleHide, true);
  window.removeEventListener('resize', handleHide);
}
function handleShow() {
  if (!props.text || !props.target.isConnected) return;
  // At phone widths the open disclosure occupies the entire space beside the tools.
  if (window.innerWidth <= 640 && props.target.closest('[data-compact-hints]')) return;
  clearTimeout(timer);
  if (closeActiveHint !== handleHide) closeActiveHint?.();
  closeActiveHint = handleHide;
  visibilityObserver.observe(document.body, {childList:true,subtree:true,attributes:true,attributeFilter:['inert']});
  tooltip.value?.showPopover?.({source:props.target});
  document.addEventListener('pointerdown', handleOutside, true);
  document.addEventListener('keydown', handleKey, true);
  window.addEventListener('scroll', handleHide, true);
  window.addEventListener('resize', handleHide);
}
function handleKeepOpen() { clearTimeout(timer); }
function handleLeave() {
  if (document.activeElement === props.target) return;
  timer = setTimeout(handleHide, 100);
}
function handleOutside(event: Event) {
  const node = event.target as Node;
  if (!props.target.contains(node) && !tooltip.value?.contains(node)) handleHide();
}
function handleKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' || closeActiveHint !== handleHide) return;
  if (props.target.closest('[inert]')) {
    handleHide();
    return;
  }
  // A hint must not consume the panel's own keyboard dismissal.
  if (!props.target.closest('.map-disclosure-panel')) event.stopPropagation();
  handleHide();
}
const listeners = {mouseenter:handleShow,mouseleave:handleLeave,focusin:handleShow,focusout:handleHide,click:handleHide};
onMounted(() => {
  oldAnchor = props.target.style.getPropertyValue('anchor-name');
  props.target.style.setProperty('anchor-name', anchor);
  const descriptions = props.target.getAttribute('aria-describedby');
  props.target.setAttribute('aria-describedby', [descriptions,id].filter(Boolean).join(' '));
  for (const [event, handler] of Object.entries(listeners)) props.target.addEventListener(event, handler as EventListener);
});
onBeforeUnmount(() => {
  handleHide();
  props.target.style.setProperty('anchor-name', oldAnchor);
  const descriptions = (props.target.getAttribute('aria-describedby') ?? '').split(' ').filter(value => value !== id).join(' ');
  if (descriptions) props.target.setAttribute('aria-describedby', descriptions);
  else props.target.removeAttribute('aria-describedby');
  for (const [event, handler] of Object.entries(listeners)) props.target.removeEventListener(event, handler as EventListener);
});
</script>
<template>
  <span ref="tooltip" :id="id" popover="manual" role="tooltip" class="app-hint" :data-placement="placement"
    :style="{'position-anchor': hintAnchor}" @click.stop @mouseenter="handleKeepOpen" @mouseleave="handleLeave"
  >{{ text }}<kbd v-if="shortcut" aria-hidden="true">{{ shortcut }}</kbd></span>
</template>
<style scoped>
.app-hint {
  position: fixed;
  inset: 0;
  margin: auto;
  inline-size: max-content;
  max-inline-size: min(240px, calc(100vi - 16px));
  block-size: fit-content;
  box-sizing: border-box;
  padding-block: 8px;
  padding-inline: 12px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-control);
  background: var(--color-surface);
  color: var(--color-ink);
  box-shadow: var(--control-shadow);
  font: 400 0.8125rem/1.4 var(--font-family, system-ui, sans-serif);
  text-align: start;
  white-space: normal;
  overflow-wrap: anywhere;
}
.app-hint kbd {
  margin-inline-start: 8px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--color-canvas);
  color: var(--color-muted);
  font: inherit;
}
@media (max-width: 640px), (pointer: coarse) {
  .app-hint kbd { display: none; }
}
@supports (position-area: block-end) {
  .app-hint {
    inset: auto;
    margin: 8px;
    position-area: block-start;
    position-try-fallbacks: --hint-inline-end, --hint-inline-start, flip-block;
  }
  .app-hint:is([data-placement="filter-actions"], [data-placement="sheet"]) { justify-self: end; }
  .app-hint[data-placement="before"] { position-area: inline-start; }
  .app-hint[data-placement="side"] { position-area: inline-end; }
  .app-hint[data-placement="below"] { position-area: block-end; }
  .app-hint[data-placement="corner"] { position-area: block-end inline-end; }
}
@position-try --hint-inline-end { position-area: inline-end; }
@position-try --hint-inline-start { position-area: inline-start; }
</style>
