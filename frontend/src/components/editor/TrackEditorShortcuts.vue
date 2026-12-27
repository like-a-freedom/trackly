<template>
  <dialog
    ref="dialog"
    class="shortcuts rounded-xl border border-line bg-surface p-0 text-ink shadow-lg"
    aria-labelledby="editor-shortcuts-name"
    @keydown.esc.stop.prevent="dialog?.close()"
    @click.self="dialog?.close()"
  >
    <div>
      <header
        class="sticky top-0 flex items-center justify-between border-b border-line bg-surface py-2 pl-5 pr-2"
      >
        <h2 id="editor-shortcuts-name" class="m-0 text-lg font-semibold">Keyboard shortcuts</h2>
        <button class="editor-control" aria-label="Close shortcuts" autofocus @click="dialog?.close()">
          <X :size="18" />
        </button>
      </header>
      <dl class="m-0 divide-y divide-line px-5 py-2">
        <div
          v-for="[keys, description] in rows"
          :key="keys"
          class="flex items-center justify-between gap-5 py-2 text-sm"
        >
          <dt>{{ description }}</dt>
          <dd class="m-0 shrink-0 text-right">
            <kbd class="font-semibold">{{ keys }}</kbd>
          </dd>
        </div>
      </dl>
      <p class="m-0 bg-canvas px-5 py-3 text-[13px] leading-relaxed text-muted">
        Profiles 1–6 select hiking, walking, running, cycling, MTB and driving. Press 0 to follow the track
        category. Drawing shortcuts use physical keys and pause while typing. {{ mod }} S also saves while typing.
      </p>
    </div>
  </dialog>
</template>
<script setup lang="ts">
import { ref } from "vue";
import { X } from "lucide-vue-next";
const dialog = ref<HTMLDialogElement>();
defineExpose({ open: () => dialog.value?.showModal() });
const mod = /mac|iPhone|iPad/i.test(navigator.platform) ? "⌘" : "Ctrl";
const rows = [
  ["A / D", "Auto / Straight"],
  ["Shift + click", "One straight leg"],
  ["1 – 6 / 0", "Activity / follow category"],
  ["R", "Recalculate active segment"],
  ["Backspace", "Remove last leg"],
  [mod + " Z / " + mod + " Shift Z", "Undo / redo"],
  ["P / T", "Place / freehand"],
  ["F / V", "Section / view only"],
  ["N", "New segment"],
  [mod + " J", "Merge active segment with next or previous if last"],
  ["L / I", "Points / details"],
  ["E", "Elevation profile"],
  ["← / →", "Previous / next point"],
  ["Home / + / −", "Fit route / zoom"],
  [mod + " S", "Save track"],
  [mod + " E", "Export GPX"],
  ["Esc", "Close panel or exit tool"],
  ["?", "Keyboard shortcuts"],
];
</script>
<style scoped>
.shortcuts {
  width: min(420px, calc(100vw - 32px));
  max-height: 85dvh;
  overflow-y: auto;
}
.shortcuts::backdrop {
  background: #0e22364a;
}
</style>
