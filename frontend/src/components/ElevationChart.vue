<template>
  <div
    ref="chartContainer"
    class="elevation-chart-container"
    tabindex="0"
    role="group"
    :aria-label="`${chartMode} profile. Use arrow keys to explore points; Enter pins a point.`"
    @touchstart.stop="onTouchStart"
    @touchmove.stop="onTouchMove"
    @touchend.stop="onTouchEnd" @touchcancel="lastTouchedIndex = null"
    @keydown="onKeyDown"
  >
    <div v-if="chartData.datasets?.length" class="relative h-[clamp(128px,23dvh,224px)]">
    <Line ref="chart"

      :key="`chart-${props.chartMode}`"
      :data="plotData"
      :options="chartOptions"
      :aria-label="`${chartMode} profile`"
    />
    <div v-if="cursor != null" class="pointer-events-none absolute inset-y-3 w-px bg-action" :style="{left:cursor+'px'}" />
    </div>
    <div
      v-else-if="elevationStats.gain !== undefined || elevationStats.loss !== undefined"
      class="elevation-stats-display"
    >
      <div class="stat-item">
        <span class="stat-label">Elevation Gain</span>
        <span class="stat-value">{{ (elevationStats.gain || 0).toFixed(0) }} m</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">Elevation Loss</span>
        <span class="stat-value">{{ Math.abs(elevationStats.loss || 0).toFixed(0) }} m</span>
      </div>
      <div
        v-if="Number.isFinite(elevationStats.min)"
        class="stat-item"
      >
        <span class="stat-label">Min Elevation</span>
        <span class="stat-value">{{ elevationStats.min.toFixed(0) }} m</span>
      </div>
      <div
        v-if="Number.isFinite(elevationStats.max)"
        class="stat-item"
      >
        <span class="stat-label">Max Elevation</span>
        <span class="stat-value">{{ elevationStats.max.toFixed(0) }} m</span>
      </div>
      <div
        v-if="elevationStats.dataset"
        class="stat-item"
      >
        <span class="stat-label">Data Source</span>
        <span class="stat-value">{{ formatDataset(elevationStats.dataset) }}</span>
      </div>
    </div>
    <p v-else>
      No elevation, pulse, or temperature data available for this track.
    </p>
    <div v-if="chartData.datasets?.length" class="flex min-h-11 items-center gap-1">
      <output class="block flex-1 text-sm tabular-nums text-ink" data-testid="profile-position" aria-live="polite">
        <span v-if="selection" class="sr-only">Point {{ selection.index + 1 }}.</span>
        <strong v-if="isChartPointFixed" class="text-action">Pinned · </strong>
        {{ keyboardReadout || 'Select a point on the profile or use the arrow keys.' }}
      </output>
      <button v-if="isChartPointFixed" type="button" class="min-h-11 border-0 bg-transparent px-2 text-action"
        @keydown.stop @click="emitChartPointLeave(true); chartContainer?.focus({preventScroll:true})">Unpin</button>
    </div>
  </div>
</template>

<!-- eslint-disable vue/block-lang -->
<script setup lang="ts">
// @ts-nocheck - Complex Chart.js types and dynamic data shapes
import { ref, computed, watch, shallowRef, onMounted, onBeforeUnmount, onDeactivated, type PropType } from 'vue';
import { formatPace } from '@/utils/format';
import {sensorValues,paceValues,sampleMeters,profileAxis, cumulativeAscent, slopesAtPositions} from '@/utils/profileAxis';
import { useRouter } from 'vue-router';
import { Line } from 'vue-chartjs';
import {
  Chart as ChartJS,
  Title,
  Tooltip,
  Legend,
  LineElement,
  CategoryScale,
  LinearScale,
  PointElement,
  Filler
} from 'chart.js';

import { getSlopeColor, getSlopeCategory } from '../utils/slopeColors.js';

ChartJS.register(
  Title,
  Tooltip,
  Legend,
  LineElement,
  CategoryScale,
  LinearScale,
  PointElement,
  Filler
);

const props = defineProps({
  segmentStarts: {type: Array as PropType<number[]>,default: () => []},
  elevationData: {
    type: Array,
    default: () => []
  },
  heartRateData: {
    type: Array,
    default: undefined // Optional
  },
  temperatureData: {
    type: Array,
    default: undefined // Optional
  },
  slopeData: {
    type: Array,
    default: () => []
  },
  trackName: {
    type: String,
    default: 'Elevation Profile'
  },
  totalDistance: {
    type: Number,
    required: true
  },
  chartMode: {
    type: String,
    default: 'elevation'
  },
  elevationStats: {
    type: Object,
    default: () => ({})
  },
  distanceUnit: {
    type: String,
    default: 'km'
  },
  timeData: {
    type: Array,
    default: () => []
  },
  speedData: {
    type: Array as PropType<(number | null)[]>,
    default: () => []
  },
  paceData: {
    type: Array as PropType<(number | null)[]>,
    default: () => []
  },
  coordinateData: {
    type: Array as PropType<number[][]>,
    default: () => []
  },
  avgSpeed: {
    type: Number,
    default: undefined
  },
  movingAvgSpeed: {
    type: Number,
    default: undefined
  }
});

// Define emits for chart interaction
const emit = defineEmits(['chart-point-hover', 'chart-point-leave', 'chart-point-click']);

// Router for detecting route changes
const router = useRouter();

// State for hover/click interactions
const isChartPointFixed = ref(false);
const lastEmittedPoint = ref(null);
let hoverRafId = null;
let hoverTimeoutId: ReturnType<typeof setTimeout> | null = null;
let pendingHoverPoint = null;

function cancelPendingHover() {
  if (hoverRafId !== null) cancelAnimationFrame(hoverRafId);
  if (hoverTimeoutId !== null) clearTimeout(hoverTimeoutId);
  hoverRafId = null;
  hoverTimeoutId = null;
  pendingHoverPoint = null;
}

function flushPendingHover() {
  hoverRafId = null;
  hoverTimeoutId = null;
  const point = pendingHoverPoint;
  pendingHoverPoint = null;
  if (point) emit('chart-point-hover', point);
}

// Determine if we should use reduced FPS for performance
const shouldReduceFPS = computed(() => {
  const hardwareConcurrency = navigator.hardwareConcurrency || 4;
  const trackLength = props.coordinateData?.length || 0;
  return hardwareConcurrency < 4 || trackLength > 5000 || !window.requestAnimationFrame;
});

// Utility function to emit chart-point-hover with RAF throttling
function emitChartPointHover(payload) {
  if (isChartPointFixed.value || !payload) return;
  activeKeyboardIndex.value = payload.index;
  
  // Skip if same point (avoid duplicate emissions)
  const payloadKey = `${payload.index}_${payload.distanceKm}`;
  if (lastEmittedPoint.value === payloadKey) return;
  lastEmittedPoint.value = payloadKey;
  
  // Use RAF for throttling in production, immediate in test mode
  if (import.meta.env.MODE === 'test') {
    emit('chart-point-hover', payload);
    return;
  }
  
  pendingHoverPoint = payload;
  if (hoverRafId !== null || hoverTimeoutId !== null) return;
  
  // Use RAF or fallback throttle based on performance criteria
  if (window.requestAnimationFrame && !shouldReduceFPS.value) {
    hoverRafId = requestAnimationFrame(flushPendingHover);
  } else {
    // Reduced FPS mode - throttle to 33ms (~30 FPS)
    hoverTimeoutId = setTimeout(flushPendingHover, 33);
  }
}

// Helpers for touch/keyboard support
const chartContainer = ref(null);
const lastTouchInfo = ref({ time: 0, x: 0, y: 0, moved: false });
const lastTouchedIndex = ref(null);
const chart = ref();
const activeKeyboardIndex = ref<number | null>(null);
const selection = computed(() => activeKeyboardIndex.value === null ? null : buildPayloadForIndex(activeKeyboardIndex.value));
const cursor = ref<number | null>(null);

function positionCursor() {
  const scale = chart.value?.chart?.scales?.x;
  cursor.value = scale && selection.value ? scale.getPixelForValue(selection.value.distanceKm) : null;
}
watch(selection, positionCursor, {flush:'post'});

const paceUnit = computed(() => props.distanceUnit === 'mi' ? 'min/mi' : 'min/km');
const keyboardReadout = computed(() => {
  const point = selection.value;
  if (!point) return '';
  const details = [point.distanceLabel];
  for (const dataset of chartData.value.datasets ?? []) {
    const raw = dataset.data?.[point.index];
    const value = typeof raw === 'object' && raw !== null ? raw.y : raw;
    if (!Number.isFinite(value)) continue;
    if (dataset.yAxisID === 'y-elevation') details.push(Math.round(value)+' m');
    else if (dataset.yAxisID === 'y-pace') details.push(formatPace(value, paceUnit.value));
    else details.push(dataset.label+' '+Number(value.toFixed(2)));
  }
  if (Number.isFinite(point.ascent)) details.push('+'+Math.round(point.ascent)+' m ascent');
  if (Number.isFinite(point.slope)) details.push(Number(point.slope.toFixed(1))+'% slope');
  if (point.time != null) details.push(formatTime(point.time));
  return details.join(' · ');
});

function buildPayloadForIndex(index: number, isFixed = false) {
  const {axis = [], labels, datasets = [], ascent} = chartData.value;
  const pointIndex = Math.max(0, Math.min(index, axis.length - 1));
  const position = axis[pointIndex];
  if (!position) return null;
  const {coordinateIndex, segmentIndex, meters} = position;
  const raw = datasets.find(ds => ds.yAxisID === 'y-elevation')?.data[pointIndex];
  const timeCount = props.timeData?.length || 0;
  const timeIndex = timeCount === props.coordinateData?.length && coordinateIndex !== null
    ? coordinateIndex : timeCount === axis.length ? pointIndex : null;
  return {
    index: pointIndex, coordinateIndex, segmentIndex, distanceKm: meters / 1000,
    distanceLabel: labels[pointIndex], elevation: raw?.y ?? null,
    ascent: raw?.y != null ? ascent[pointIndex] : undefined, slope: raw?.slope,
    time: timeIndex === null ? undefined : props.timeData[timeIndex],
    latlng: coordinateIndex === null ? null : props.coordinateData[coordinateIndex], isFixed,
  };
}

function getIndexFromClientX(clientX: number) {
  const instance = chart.value?.chart;
  const rect = (instance?.canvas ?? chartContainer.value)?.getBoundingClientRect();
  const x = clientX - (rect?.left ?? 0);
  const axis = chartData.value.axis ?? [];
  const meters = instance?.scales.x ? instance.scales.x.getValueForPixel(x) * 1000 :
    (axis.at(-1)?.meters ?? 0) * x / (rect?.width || 1);
  let lo = 0, hi = axis.length-1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (axis[mid].meters < meters) lo = mid + 1;
    else hi = mid;
  }
  return lo && meters - axis[lo-1].meters < axis[lo].meters - meters ? lo-1 : lo;
}
function togglePoint(index: number) {
  const fixed = !isChartPointFixed.value || index !== activeKeyboardIndex.value;
  const point = buildPayloadForIndex(index, fixed);
  if (!point) return;
  cancelPendingHover();
  activeKeyboardIndex.value = index;
  isChartPointFixed.value = fixed;
  emit('chart-point-click', point);
}

function processTouchPoint(clientX, clientY) {
  const idx = getIndexFromClientX(clientX);
  lastTouchedIndex.value = idx;
  const payload = buildPayloadForIndex(idx, false);
  emitChartPointHover(payload);
}

function onTouchStart(event: TouchEvent | MouseEvent) {
  try {
    const t = (event.touches && event.touches[0]) || event;
    lastTouchInfo.value = { time: Date.now(), x: t.clientX || 0, y: t.clientY || 0, moved: false };
    processTouchPoint(t.clientX || 0, t.clientY || 0);
  } catch (e) {
    console.warn('[ElevationChart] touchstart error', e);
  }
}

function onTouchMove(event: TouchEvent | MouseEvent) {
  try {
    const t = (event.touches && event.touches[0]) || event;
    const dx = Math.abs(t.clientX - lastTouchInfo.value.x);
    const dy = Math.abs(t.clientY - lastTouchInfo.value.y);
    if (dx > 5 || dy > 5) lastTouchInfo.value.moved = true;
    processTouchPoint(t.clientX || 0, t.clientY || 0);
  } catch (e) {
    console.warn('[ElevationChart] touchmove error', e);
  }
}

function onTouchEnd(event: TouchEvent | MouseEvent) {
  try {
    const duration = Date.now() - lastTouchInfo.value.time;
    // Treat as tap if short and not moved
    if (!lastTouchInfo.value.moved && duration < 300 && lastTouchedIndex.value !== null) {
      togglePoint(lastTouchedIndex.value);
      lastTouchInfo.value.time = Date.now();
    } else {
      emitChartPointLeave(false);
    }
  } catch (e) {
    console.warn('[ElevationChart] touchend error', e);
  }
}

function onKeyDown(event: KeyboardEvent) {
  const last = (chartData.value.labels?.length ?? 0) - 1;
  if (last < 0) return;
  let index = activeKeyboardIndex.value;
  switch(event.key) {
    case 'Home': index = 0; break;
    case 'End': index = last; break;
    case 'ArrowRight': index = Math.min(last, (index ?? -1) + 1); break;
    case 'ArrowLeft': index = Math.max(0, (index ?? last+1) - 1); break;
    case 'Enter':
    case ' ': togglePoint(index ?? 0); event.preventDefault(); return;
    case 'Escape': handleEscapeKey(event); event.stopPropagation(); return;
    default: return;
  }
  event.preventDefault();
  activeKeyboardIndex.value = index;
  const point = buildPayloadForIndex(index, isChartPointFixed.value);
  if (isChartPointFixed.value) emit('chart-point-click', point);
  else emitChartPointHover(point);
}

// Utility function to emit chart-point-leave
function emitChartPointLeave(clearFixed = false) {
  // Clear last emitted point tracking
  lastEmittedPoint.value = null;
  
  // Cancel any pending RAF
  cancelPendingHover();
  
  // If clearing fixed state, reset it
  if (clearFixed || !isChartPointFixed.value) {
    isChartPointFixed.value = false;
    activeKeyboardIndex.value = null;
  }
  
  emit('chart-point-leave', { clearFixed });
}

const pulseSamples = computed(() => sensorValues(props.heartRateData, ['hr','pulse'], true));
const temperatureSamples = computed(() => sensorValues(props.temperatureData, ['temp','temperature']));
const paceSamples = computed(() => paceValues(props.paceData, props.speedData));
const hasPulse = computed(() => pulseSamples.value.length > 0);
const hasTemperature = computed(() => temperatureSamples.value.length > 0);
const hasPace = computed(() => paceSamples.value.length > 0);

const chartData = computed(() => {
    const {elevationData, slopeData, coordinateData,
        totalDistance, chartMode, elevationStats, distanceUnit} = props;
    const hasPulseValue = hasPulse.value, hasTemperatureValue = hasTemperature.value, hasPaceValue = hasPace.value;
    if ((!elevationData || elevationData.length === 0) && (!hasPulseValue) && (!hasTemperatureValue) && (!hasPaceValue) && (!elevationStats.gain && !elevationStats.loss)) {
      return {};
    }
    
    const elevation = sensorValues(elevationData, ['ele','elevation']);
    const elevationPointCount = elevation.length;
    const pulse = pulseSamples.value;
    const pulsePointCount = pulse.length;
    // Slope extraction - only process if needed for elevation-with-slope mode
    let slope = [];
    let slopePointCount = 0;
    
    if (chartMode === 'elevation-with-slope' && slopeData && slopeData.length > 0) {
      if (slopeData.every((p: unknown) => typeof p === 'number' || p === null)) {
        slope = slopeData;
      } else if (slopeData.every((p: unknown) => Array.isArray(p) && p.length === 2)) {
        slope = slopeData.map((p: number[]) => p[1]);
      } else if (slopeData.every((p: unknown) => typeof p === 'object' && p !== null && 'dist' in p && 'slope' in p)) {
        slope = slopeData.map((p: { slope: number }) => p.slope);
      } else if (slopeData.every((p: unknown) => typeof p === 'object' && p !== null && 'distance_m' in p && 'slope_percent' in p)) {
        // Handle slope_segments format from our API
        slope = slopeData.map((p: { slope_percent: number }) => p.slope_percent);
      }
      
      slopePointCount = slope.length;
    }
    
    const temperature = temperatureSamples.value;
    const temperaturePointCount = temperature.length;
    const pace = paceSamples.value;
    const pacePointCount = pace.length;
    const preserveHeights = elevationPointCount > 1 &&
      (elevationPointCount === coordinateData?.length || sampleMeters(elevationData[0]) !== undefined);
    const targetPointCount = preserveHeights ? elevationPointCount :
      Math.max(elevationPointCount, pulsePointCount, temperaturePointCount, pacePointCount, 2);
    const axis = profileAxis({
      coordinates: coordinateData ?? [], starts: props.segmentStarts, count: targetPointCount,
      lengthKm: totalDistance, samples: elevationData,
    });
    const miles = distanceUnit === 'mi';
    const labels = axis.map(({meters}) => (meters / 1000 * (miles ? 0.621371 : 1)).toFixed(2) + (miles ? ' mi' : ' km'));

    function align(data: (number | null)[]) {
      if (data.length === targetPointCount) return data;
      if (data.length === coordinateData?.length && data.length) {
        return axis.map(position => data[position.coordinateIndex] ?? null);
      }
      const length = axis.at(-1)?.meters;
      return axis.map(({meters},i) => {
        if (!data.length) return null;
        const pos = (length ? Math.min(1,meters / length) : i / (axis.length-1)) * (data.length-1);
        const a = data[Math.floor(pos)], b = data[Math.ceil(pos)];
        return a == null || b == null ? null : a + (b-a) * (pos - Math.floor(pos));
      });
    }
    const interpolatedElevation = align(elevation);
    const interpolatedPulse = align(pulse);
    const interpolatedTemperature = align(temperature);
    const interpolatedPace = align(pace);
    const interpolatedSlope = slopePointCount && slopeData[0]?.distance_m !== undefined
      ? slopesAtPositions(axis, slopeData) : align(slope);
    const ascent = cumulativeAscent(axis, interpolatedElevation);

    const slopeFillCallback = chartMode === 'elevation-with-slope' && slopePointCount > 0 ? 
      (context) => {
        // Get slope data for this segment
        const pointIndex = context.p0?.raw?.index ?? context.p0DataIndex;
        const slopeValue = interpolatedSlope[pointIndex];
        return slopeValue == null ? 'transparent' : getSlopeColor(slopeValue);
      } : 
      null;

    const datasets = [];
    
    if (chartMode === 'elevation' || chartMode === 'both' || chartMode === 'elevation-with-slope') {
      if (elevationPointCount > 0) {
        // Create a completely new dataset object for each mode to ensure Chart.js updates
        let elevationDataset;
        
        if (chartMode === 'elevation-with-slope' && slopePointCount > 0 && slopeFillCallback) {
          // Elevation + Slope mode
          elevationDataset = {
            label: 'Elevation (m)',
            backgroundColor: 'rgba(25, 84, 187, 0.12)',
            borderColor: '#1954bb',
            borderWidth: 2,
            tension: 0.3,
            fill: true,
            pointRadius: 0,
            yAxisID: 'y-elevation',
            data: interpolatedElevation.map((elev, index) => ({
              x: labels[index],
              y: elev,
              slope: interpolatedSlope[index],
              slopeCategory: interpolatedSlope[index] == null ? undefined : getSlopeCategory(interpolatedSlope[index])
            })),
            segment: {
              backgroundColor: slopeFillCallback,
              // Keep solid border color for the line on top
              borderColor: '#1954bb',
            }
          };
        } else {
          // Regular elevation mode
          elevationDataset = {
            label: 'Elevation (m)',
            backgroundColor: 'rgba(25, 84, 187, 0.12)',
            borderColor: '#1954bb',
            borderWidth: 2,
            tension: 0.3,
            fill: true,
            pointRadius: 0,
            yAxisID: 'y-elevation',
            data: interpolatedElevation.map((elev, index) => ({
              x: labels[index],
              y: elev
            }))
            // No segment property for regular mode
          };
        }
        
        datasets.push(elevationDataset);
      }
      // Note: elevation stats are shown in template only when no chart data exists
    }
    if ((chartMode === 'pulse' || chartMode === 'both' || (chartMode === 'elevation' && !elevationPointCount)) && hasPulseValue) {
      datasets.push({
        label: 'Pulse (bpm)',
        backgroundColor: 'rgba(255, 99, 132, 0.13)',
        borderColor: 'rgba(255, 99, 132, 1)',
        borderWidth: 2,
        tension: 0.3,
        fill: false,
        pointRadius: 0,
        data: interpolatedPulse,
        yAxisID: 'y-pulse',
      });
    }
    if ((chartMode === 'temperature' || chartMode === 'both') && hasTemperatureValue) {
      datasets.push({
        label: 'Temperature (°C)',
        backgroundColor: 'rgba(255, 165, 0, 0.13)',
        borderColor: 'rgba(255, 165, 0, 1)',
        borderWidth: 2,
        tension: 0.3,
        fill: false,
        pointRadius: 0,
        data: interpolatedTemperature,
        yAxisID: 'y-temperature',
      });
    }
    if ((chartMode === 'pace' || chartMode === 'both') && hasPaceValue) {
      datasets.push({
        label: 'Pace (' + paceUnit.value + ')',
        backgroundColor: 'rgba(156, 39, 176, 0.13)',
        borderColor: 'rgba(156, 39, 176, 1)',
        borderWidth: 2,
        tension: 0.3,
        fill: false,
        pointRadius: 0,
        data: miles ? interpolatedPace.map(value => value == null ? null : value / 0.621371) : interpolatedPace,
        yAxisID: 'y-pace',
      });
    }
    
    return { labels, datasets, axis, ascent };
});

// Chart.js consumes numeric distances. Null separators break the stroke without
// creating navigable samples between two real GPS segments.
const plotData = computed(() => {
  const {axis = [],datasets = []} = chartData.value;
  return {datasets: datasets.map(ds => {
    const data = [];
    axis.forEach((point,index) => {
      const x = point.meters / 1000;
      if (point.breakBefore) data.push({x,y:null});
      const raw = ds.data[index];
      const sample = typeof raw === 'object' && raw !== null ? raw : {y:raw};
      data.push({...sample,x,index});
    });
    return {...ds,data,fill: props.segmentStarts.length > 1 ? false : ds.fill,spanGaps:false,tension:0};
  })};
});
function sampleIndex(element, dataset = 0) {
  return plotData.value.datasets[element.datasetIndex ?? dataset]?.data[element.dataIndex ?? element.index]?.index;
}

// Use shallowRef for chart options to avoid deep reactivity
const chartOptions = shallowRef({});

// Update chart options when dependencies change
watch([
  () => props.chartMode,
  () => hasPulse.value,
  () => hasTemperature.value,
  () => hasPace.value,
  () => props.slopeData,
  () => props.trackName,
  () => props.distanceUnit,
  () => props.timeData
], () => {
  const showElevation = props.chartMode === 'elevation' || props.chartMode === 'both' || props.chartMode === 'elevation-with-slope';
  const showPulse = (props.chartMode === 'pulse' || props.chartMode === 'both') && hasPulse.value;
  const showTemperature = (props.chartMode === 'temperature' || props.chartMode === 'both') && hasTemperature.value;
  const showPace = (props.chartMode === 'pace' || props.chartMode === 'both') && hasPace.value;
  
  const distanceLabel = props.distanceUnit === 'mi' ? 'Distance (mi)' : 'Distance (km)';
  
  // Custom external tooltip function with access to Vue context
  const externalTooltipHandler = ({tooltip}) => {
    if (!tooltip.opacity) return emitChartPointLeave(false);
    const element = tooltip.dataPoints?.[0];
    const index = element && sampleIndex(element);
    if (index != null) emitChartPointHover(buildPayloadForIndex(index));
  };

  chartOptions.value = {
    animation: false,
    onResize: () => requestAnimationFrame(positionCursor),
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      mode: 'nearest',
      axis: 'x',
      intersect: false,
    },
    onClick: (event: { native: { target: HTMLElement } }, elements: Array<{ index: number }>, chart: unknown) => {
      // Browsers also fire a synthetic click for a handled touch tap.
      if (Date.now() - lastTouchInfo.value.time < 500) return;
      const index = elements[0] && sampleIndex(elements[0]);
      if (index != null) togglePoint(index);
    },
    onHover: (event: { native: { target: HTMLElement } }, elements: Array<{ index: number }>) => {
      // Change cursor to crosshair when hovering over chart
      event.native.target.style.cursor = elements.length > 0 ? 'crosshair' : 'default';
    },
    plugins: {
      legend: {
        display: props.chartMode === "both"
      },
      title: {
        display: false,
        text: props.trackName
      },
      tooltip: {
        enabled: false, // Disable default tooltip completely
        external: externalTooltipHandler
      }
    },
    scales: {
      x: {
        type: 'linear',
        bounds: 'data',
        ticks: {maxTicksLimit:5,callback: (km: number) => Number((km*(props.distanceUnit === 'mi' ? 0.621371 : 1)).toFixed(2))},
        title: {
          display: true,
          text: distanceLabel
        }
      },
      ...(showElevation ? {
        'y-elevation': {
          type: 'linear',
          display: true,
          position: 'left',
          title: {
            display: true,
            text: 'Elevation (m)'
          },
          beginAtZero: false
        }
      } : {}),
      ...(showPulse ? {
        'y-pulse': {
          type: 'linear',
          display: true,
          position: showElevation ? 'right' : 'left',
          title: {
            display: true,
            text: 'Pulse (bpm)'
          },
          beginAtZero: false,
          grid: {
            drawOnChartArea: !showElevation // only draw grid if not dual axis
          }
        }
      } : {}),
      ...(showTemperature ? {
        'y-temperature': {
          type: 'linear',
          display: true,
          position: (showElevation || showPulse) ? 'right' : 'left',
          title: {
            display: true,
            text: 'Temperature (°C)'
          },
          beginAtZero: false,
          grid: {
            drawOnChartArea: !(showElevation || showPulse) // only draw grid if not dual axis
          }
        }
      } : {}),
      ...(showPace ? {
        'y-pace': {
          type: 'linear',
          display: true,
          position: (showElevation || showPulse || showTemperature) ? 'right' : 'left',
          title: {
            display: true,
            text: 'Pace (' + paceUnit.value + ')'
          },
          beginAtZero: false,
          reverse: true, // Lower pace (faster) should be at the top
          grid: {
            drawOnChartArea: !(showElevation || showPulse || showTemperature) // only draw grid if not dual axis
          }
        }
      } : {})
    }
  };
}, { immediate: true });

watch(() => [props.chartMode, props.elevationData, props.coordinateData, props.heartRateData,
  props.temperatureData, props.paceData, props.speedData, props.timeData, props.slopeData, props.totalDistance],
  () => emitChartPointLeave(true));

function formatDataset(dataset) {
  if (!dataset) return 'Unknown';
  
  // Handle common dataset names
  const datasetNames = {
    'original_gpx': 'Original GPX',
    'original': 'Original',
    'aster30m': 'ASTER 30m',
    'srtm30m': 'SRTM 30m',
    'srtm90m': 'SRTM 90m',
    'mapzen': 'Mapzen',
    'eudem25m': 'EU-DEM 25m',
    'ned10m': 'NED 10m',
    'open-elevation': 'Open-Elevation'
  };
  
  return datasetNames[dataset] || dataset.charAt(0).toUpperCase() + dataset.slice(1);
}

import { formatDateTime } from '../utils/format';

function formatTime(timeValue) {
  if (!timeValue && timeValue !== 0) return 'Unknown';
  
  // Handle different time formats
  if (typeof timeValue === 'string') {
    // ISO string or similar
    return formatDateTime(timeValue);
  } else if (typeof timeValue === 'number') {
    // Unix timestamp or elapsed seconds
    if (timeValue > 1000000000) {
      // Looks like Unix timestamp
      return formatDateTime(timeValue);
    } else {
      // Elapsed seconds from start
      const hours = Math.floor(timeValue / 3600);
      const minutes = Math.floor((timeValue % 3600) / 60);
      const seconds = Math.floor(timeValue % 60);
      
      if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
      } else {
        return `${minutes}:${seconds.toString().padStart(2, '0')}`;
      }
    }
  } else if (timeValue instanceof Date) {
    return formatDateTime(timeValue);
  }
  
  return 'Unknown';
}

// ESC key handler to hide tooltip and clear fixed point
function handleEscapeKey(event: KeyboardEvent) {
  if (event.key === 'Escape' || event.keyCode === 27) {

    // Emit leave event with clearFixed to reset fixed state
    emitChartPointLeave(true);
  }
}

// Route change handler to clean tooltip
function handleRouteChange() {

  // Also clear any chart interaction state
  emitChartPointLeave(true);
}

// Setup event listeners
let removeAfterEachHook: (() => void) | null = null;

onMounted(() => {
  // Listen for ESC key globally
  document.addEventListener('keydown', handleEscapeKey);
  
  // Listen for route changes
  removeAfterEachHook = router.afterEach(handleRouteChange);
});

onBeforeUnmount(() => {
  // Remove event listeners
  document.removeEventListener('keydown', handleEscapeKey);
  removeAfterEachHook?.();
  removeAfterEachHook = null;
  
  emitChartPointLeave(true);
});

onDeactivated(() => emitChartPointLeave(true));

// Expose internals for deterministic unit testing
defineExpose({
  __debugBuildPayloadForIndex: buildPayloadForIndex,
  chartData,
  plotData,
  chartMode: computed(() => props.chartMode),
  chartOptions,
  distanceUnit: computed(() => props.distanceUnit),
  elevationData: computed(() => props.elevationData),
  heartRateData: computed(() => props.heartRateData),
  temperatureData: computed(() => props.temperatureData),
  hasPulse,
  hasTemperature,
  isChartPointFixed,
  lastEmittedPoint,
  totalDistance: computed(() => props.totalDistance),
  trackName: computed(() => props.trackName),
  emitChartPointHover,
  emitChartPointLeave,
  buildPayloadForIndex,
});
</script>

<style scoped>
.elevation-chart-container {
  min-width: 0;
  position: relative;
}

.elevation-stats-display {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 12px;
  padding: 20px;
  background: oklch(98.2% 0.0017 none);
  border-radius: 8px;
  margin: 16px 0;
}

.stat-item {
  background: var(--color-surface);
  border-radius: 6px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  box-shadow: 0 1px 3px oklch(0% 0 none / 0.1);
}

.stat-label {
  font-size: 0.85em;
  color: var(--color-muted);
  font-weight: 500;
}

.stat-value {
  font-size: 1.1em;
  font-weight: 600;
  color: var(--color-ink);
}
</style>
