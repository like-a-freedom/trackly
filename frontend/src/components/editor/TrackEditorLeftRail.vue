<template>
  <nav class="toolbelt editor-surface pointer-events-auto flex items-center gap-1 p-1" aria-label="Editor tools">
    <label class="activity editor-control relative gap-2 px-3" title="Activity (1–6) · 0 follows track category">
      <component :is="activity.icon" aria-hidden="true" :size="18" />
      {{ activity.label }} <ChevronDown :size="14" aria-hidden="true" />
      <select
        aria-label="Routing activity"
        class="absolute inset-0 size-full cursor-pointer opacity-0"
        data-testid="top-bar-routing-profile"
        :value="followActivity ? 'category' : routingProfile"
        @change="emit('setRoutingProfile', ($event.target as HTMLSelectElement).value)"
      >
        <option value="category">Use track category{{ followActivity ? " · " + activity.label : "" }}</option>
        <option v-for="item in activities" :key="item.id" :value="item.id">{{ item.label }}</option>
      </select>
    </label>
    <div class="divider mx-1 h-6 w-px bg-line" />
    <label
      class="editor-control relative gap-2 px-3"
      :class="!poiMode && 'current'"
      title="Auto (A) · Straight (D) · Shift + click for one straight leg"
    >
      <component :is="tool.icon" :size="18" aria-hidden="true" />
      <span class="min-w-0">
        <span class="block">{{ tool.label }}</span>
        <span v-if="tool.id === 'routing'" class="coverage-label block truncate text-[11px] font-normal text-muted" :title="graphCoverage || 'Automatic routing is limited to available road coverage.'" data-testid="auto-coverage">{{ graphCoverage || "Covered roads" }}</span>
      </span>
      <ChevronDown :size="14" aria-hidden="true" />
      <select
        aria-label="Drawing tool"
        :aria-describedby="tool.id === 'routing' ? 'auto-coverage-description' : undefined"
        class="absolute inset-0 size-full cursor-pointer opacity-0"
        :value="poiMode ? 'place' : tool.id"
        @change="emit('setTool', ($event.target as HTMLSelectElement).value)"
      >
        <option v-if="poiMode" disabled value="place">Adding places</option>
        <option v-for="item in tools" :key="item.id" :value="item.id">{{ item.hint }}{{ item.id === 'routing' && graphCoverage ? ' · ' + graphCoverage : '' }}</option>
      </select>
      <span v-if="tool.id === 'routing'" id="auto-coverage-description" class="sr-only">Road coverage · {{ graphCoverage || "Automatic routing is limited to available road coverage." }}</span>
    </label>
    <button
      class="editor-control gap-2 px-3"
      aria-label="Add place"
      title="Add place (P)"
      aria-keyshortcuts="P"
      data-testid="left-rail-poi-toggle"
      :aria-pressed="poiMode"
      @click="emit('togglePoiMode')"
    >
      <MapPin :size="18" /><span>Place</span>
    </button>
    <button
      class="editor-control gap-2 px-3"
      aria-label="Route points"
      title="Route points (L)"
      aria-keyshortcuts="L"
      data-testid="route-points"
      :aria-expanded="panel === 'route'"
      @click="emit('openPanel', 'route')"
    >
      <ListOrdered :size="19" /><span>Points</span>
    </button>
    <button
      class="editor-control gap-2 px-3"
      aria-label="Details"
      title="Details (I)"
      aria-keyshortcuts="I"
      :aria-expanded="panel === 'description'"
      @click="emit('openPanel', 'description')"
    >
      <SlidersHorizontal :size="18" /><span>Details</span>
    </button>
  </nav>
</template>
<script setup lang="ts">
import { computed } from "vue";
import {
  Bike,
  Car,
  ChevronDown,
  Eye,
  Footprints,
  ListOrdered,
  MapPin,
  Mountain,
  MoveUpRight,
  PenTool,
  Route,
  Scissors,
  SlidersHorizontal,
} from "lucide-vue-next";
const props = defineProps<{
  mode: string;
  routingMode: string;
  routingProfile: string;
  followActivity?: boolean;
  poiMode?: boolean;
  panel?: string;
  graphCoverage?: string;
}>();
const emit = defineEmits<{
  setTool: [id: string];
  setRoutingProfile: [id: string];
  togglePoiMode: [];
  openPanel: [id: string];
}>();
const activities = [
  { id: "hiking", label: "Hiking", icon: Footprints },
  { id: "walking", label: "Walking", icon: Footprints },
  { id: "running", label: "Running", icon: Footprints },
  { id: "cycling", label: "Cycling", icon: Bike },
  { id: "mtb", label: "MTB", icon: Mountain },
  { id: "driving", label: "Driving", icon: Car },
];
const tools = [
  { id: "routing", label: "Auto", hint: "Auto · follow roads and trails", icon: Route },
  { id: "straight", label: "Straight", hint: "Straight lines", icon: MoveUpRight },
  { id: "view", label: "View", hint: "View without drawing", icon: Eye },
  { id: "trace", label: "Trace", hint: "Trace freehand", icon: PenTool },
  { id: "fragment", label: "Section", hint: "Select a section", icon: Scissors },
];
const activity = computed(() => activities.find((item) => item.id === props.routingProfile) ?? activities[0]);
const tool = computed(() => {
  const id = ["edit", "routing"].includes(props.mode)
    ? props.routingMode === "auto"
      ? "routing"
      : "straight"
    : props.mode;
  return tools.find((item) => item.id === id) ?? tools[0];
});
</script>
<style scoped>
.toolbelt {
  white-space: nowrap;
}
.coverage-label {
  overflow: visible;
  line-height: 1.15;
}
.toolbelt label:focus-within {
  outline: 2px solid var(--color-action);
}
.toolbelt .current,
.toolbelt button[aria-pressed="true"],
.toolbelt button[aria-expanded="true"] {
  color: var(--color-active);
  background: var(--color-soft);
}
@container editor-canvas (max-width: 759px) {
  .coverage-label {
    max-width: 80px;
    overflow: hidden;
  }
}
@container editor-canvas (max-width: 900px) {
  .toolbelt button.editor-control {
    flex-direction: column;
    gap: 2px;
    min-width: 46px;
    padding-inline: 4px;
    font-size: 12px;
    line-height: 1.15;
  }
  .toolbelt .editor-control {
    padding-inline: 7px;
    gap: 4px;
  }
}
@container editor-canvas (max-width: 480px) {
  .activity {
    position: absolute;
    left: 12px;
    top: 12px;
    background: white;
    box-shadow: 0 2px 8px #17365320;
    border: 1px solid var(--color-line);
    border-radius: 10px;
    min-height: 50px;
  }
  .divider {
    display: none;
  }
}
</style>
