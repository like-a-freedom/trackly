<script setup>
import { hasMetric } from "../../domain/metricAvailability";
import { computed,ref } from 'vue';
import { ChevronDown } from 'lucide-vue-next';
import {sensorValues,paceValues,profileAxis,cumulativeAscent} from '@/utils/profileAxis';
import TrackActionButton from "../TrackActionButton.vue";
import ElevationChart from '../ElevationChart.vue';

const props = defineProps({
    track: { type: Object, required: true },
    isOwner: { type: Boolean, default: false },
    coordinateData: { type: Array, default: () => [] },
    parsedTimeData: { type: Array, default: () => [] },
    chartMode: { type: String, default: 'elevation' },
    chartUpdateKey: { type: Number, default: 0 },
    formattedDistance: { type: String, default: '' },
    formattedDuration: { type: String, default: '' },
    distanceUnit: { type: String, default: 'km' },
    isPollingForElevation: { type: Boolean, default: false },
    enrichingElevation: { type: Boolean, default: false },
});

const emit = defineEmits([
    'force-enrich-elevation',
    'stop-elevation-polling',
    'chart-mode-change',
    'chart-point-hover',
    'chart-point-leave',
    'chart-point-click',
]);

const expanded = ref(true);
const segmentStarts = computed(() => {
    let count = 0;
    return (props.track.segments ?? []).map(segment => {
        const start = count;
        count += segment.length;
        return start;
    });
});
const heights = computed(() => sensorValues(props.track.elevation_profile, ['ele','elevation']));
const hasHeights = computed(() => heights.value.length > 0);
const hasElevationData = computed(() => hasHeights.value || props.track.elevation_gain > 0 || Math.abs(props.track.elevation_loss) > 0 || hasMetric(props.track.elevation_max));
const seriesTotals = computed(() => {
    if (!hasHeights.value) return null;
    const axis = profileAxis({coordinates: props.coordinateData,starts:segmentStarts.value,count:heights.value.length,
        lengthKm:props.track.length_km,samples:props.track.elevation_profile});
    return {
        gain: cumulativeAscent(axis, heights.value).at(-1),
        loss: cumulativeAscent(axis, heights.value.map(value => value == null ? null : -value)).at(-1)
    };
});
const gainMeters = computed(() => seriesTotals.value?.gain ?? props.track.elevation_gain);
const lossMeters = computed(() => seriesTotals.value?.loss ?? props.track.elevation_loss);

const hasHeartRateData = computed(() => sensorValues(props.track.hr_data,['hr','pulse'],true).length > 0);
const hasTemperatureData = computed(() => sensorValues(props.track.temp_data,['temp','temperature']).length > 0);
const hasPaceData = computed(() => paceValues(props.track.pace_data,props.track.speed_data).length > 0);

const hasSlopeData = computed(() =>
    props.track.slope_segments?.length > 0
);

const hasAnyChartData = computed(() =>
    hasHeights.value || hasHeartRateData.value || hasTemperatureData.value || hasPaceData.value
);

const series = computed(() => [
    { mode: 'elevation', label: 'Elevation', available: hasHeights.value },
    { mode: 'pulse', label: 'Heart rate', available: hasHeartRateData.value },
    { mode: 'temperature', label: 'Temperature', available: hasTemperatureData.value },
    { mode: 'pace', label: 'Pace', available: hasPaceData.value },
].filter(item => item.available));
const modes = computed(() => {
    const choices = series.value.map(({ mode, label }) => ({ mode, label }));
    if (hasHeights.value && hasSlopeData.value) choices.push({ mode: 'elevation-with-slope', label: 'Elevation + Slope' });
    if (hasHeights.value && series.value.length > 1) choices.push({ mode: 'both', label: 'Combined' });
    return choices;
});
const combinedDescription = computed(() => new Intl.ListFormat('en-GB').format(
    series.value.map(({ label }, index) => index ? label.toLowerCase() : label)
));
const showModeControls = computed(() => modes.value.length > 1 || !hasHeights.value);
const hasElevationOrHeartRateData = computed(() => hasAnyChartData.value || hasElevationData.value);
const activeMode = computed(() => {
    return modes.value.some(item => item.mode === props.chartMode) ? props.chartMode : modes.value[0]?.mode;
});

const netElevation = computed(() => {
    const gain = gainMeters.value || 0;
    const loss = Math.abs(lossMeters.value || 0);
    const net = gain - loss;
    return net > 0 ? `+${net.toFixed(0)}` : net.toFixed(0);
});

const chartTitle = computed(() =>
    props.track.name || 'Elevation'
);

function handleChartModeChange(mode) {
    emit('chart-mode-change', mode);
}
</script>

<template>
    <!-- Elevation Stats with Chart -->
    <div v-if="hasElevationOrHeartRateData" class="stats-section">
        <div class="section-header">
            <h3>{{ series.length > 1 ? 'Track profile' : (series[0]?.label || 'Elevation') }}</h3>
            <button v-if="hasAnyChartData" type="button" class="ui-control px-2 text-sm font-medium text-action"
                :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? 'Hide profile' : 'Show profile' }}</button>
            <div class="header-actions">
                <!-- Force Update Elevation Button -->
                <TrackActionButton
                    v-if="isOwner && hasElevationData"
                    action="refresh"
                    class="force-update-btn"
                    label="Recalculate elevation"
                    :loading="enrichingElevation"
                    hint="Force update elevation data from external service"
                    @click="emit('force-enrich-elevation')"
                />

                <!-- Stop Polling Button (only shown when polling is active) -->
                <button
                    v-if="isPollingForElevation"
                    class="stop-polling-btn-header"
                    v-tooltip="'Stop automatic elevation data polling'" :aria-label="'Stop automatic elevation data polling'"
                    @click="emit('stop-elevation-polling')"
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <rect x="6" y="6" width="12" height="12" rx="2" />
                    </svg>
                </button>

                <div v-if="showModeControls && expanded" class="chart-toggles">
                    <label v-if="modes.length > 4" class="relative flex min-w-0 items-center gap-2 ps-2 text-sm text-muted">
                        Profile
                        <select class="ui-field h-11 min-w-0 w-auto appearance-none pe-8" :value="activeMode"
                            @change="handleChartModeChange($event.target.value)">
                            <option v-for="item in modes" :key="item.mode" :value="item.mode">{{ item.label }}</option>
                        </select>
                        <ChevronDown aria-hidden="true" class="pointer-events-none absolute end-2" :size="16" />
                    </label>
                    <template v-else>
                        <button v-for="item in modes" :key="item.mode" type="button" class="chart-toggle"
                            :class="{ active: activeMode === item.mode }" :aria-pressed="activeMode === item.mode"
                            :data-testid="item.mode === 'elevation-with-slope' ? 'elevation-slope-toggle' : undefined"
                            v-tooltip="item.mode === 'elevation-with-slope' ? 'Elevation profile with slope gradient overlay' : undefined"
                            @click="handleChartModeChange(item.mode)">
                            {{ item.label }}
                        </button>
                    </template>
                </div>
            </div>
        </div>
        <p v-if="expanded && activeMode === 'both'" role="status" class="my-1 text-sm text-muted">{{ combinedDescription }}</p>

        <!-- Elevation Chart -->
        <div v-if="hasAnyChartData" v-show="expanded" class="chart-section">
            <div class="mb-1 flex flex-wrap gap-x-3 text-sm font-medium tabular-nums text-ink" data-testid="profile-totals" aria-label="Track totals">
                <span v-if="formattedDistance">{{ formattedDistance }}</span>
                <span v-if="hasMetric(gainMeters)">+{{ Math.round(gainMeters) }} m</span>
                <span v-if="formattedDuration && formattedDuration !== 'N/A'">{{ formattedDuration }}</span>
            </div>
            <ElevationChart
                :key="`chart-${track.id}-${track.elevation_enriched_at || track.updated_at || 'default'}-${chartMode}-${chartUpdateKey}`"
                :elevation-data="track.elevation_profile"
                :heart-rate-data="track.hr_data"
                :temperature-data="track.temp_data"
                :slope-data="track.slope_segments"
                :speed-data="track.speed_data"
                :pace-data="track.pace_data"
                :coordinate-data="coordinateData"
                :segment-starts="segmentStarts"
                :time-data="parsedTimeData"
                :avg-speed="track.avg_speed"
                :moving-avg-speed="track.moving_avg_speed"
                :track-name="chartTitle"
                :total-distance="track.length_km"
                :chart-mode="activeMode"
                :distance-unit="distanceUnit"
                :elevation-stats="{
                    gain: track.elevation_gain,
                    loss: track.elevation_loss,
                    min: track.elevation_min,
                    max: track.elevation_max,
                    enriched: track.elevation_enriched,
                    dataset: track.elevation_dataset,
                }"
                @chart-point-hover="(payload) => emit('chart-point-hover', payload)"
                @chart-point-leave="(payload) => emit('chart-point-leave', payload)"
                @chart-point-click="(payload) => emit('chart-point-click', payload)"
            />
        </div>

        <!-- Elevation Statistics -->
        <div v-if="hasElevationData" class="elevation-stats">
            <div
                v-if="hasMetric(gainMeters)"
                class="stat-item"
            >
                <span class="stat-label">Total ascent</span>
                <span class="stat-value">{{ gainMeters.toFixed(0) }} m</span>
            </div>
            <div
                v-if="hasMetric(lossMeters)"
                class="stat-item"
            >
                <span class="stat-label">Total descent</span>
                <span class="stat-value">{{ Math.abs(lossMeters).toFixed(0) }} m</span>
            </div>
            <div
                v-if="hasMetric(gainMeters) && hasMetric(lossMeters)"
                class="stat-item"
            >
                <span class="stat-label">Net elevation</span>
                <span class="stat-value">{{ netElevation }} m</span>
            </div>
            <div
                v-if="hasMetric(track.elevation_min)"
                class="stat-item"
            >
                <span class="stat-label">Minimum elevation</span>
                <span class="stat-value">{{ track.elevation_min.toFixed(0) }} m</span>
            </div>
            <div
                v-if="hasMetric(track.elevation_max)"
                class="stat-item"
            >
                <span class="stat-label">Maximum elevation</span>
                <span class="stat-value">{{ track.elevation_max.toFixed(0) }} m</span>
            </div>
        </div>
    </div>
</template>

<style scoped>
.section-header { flex-wrap: wrap; gap: 12px; }
.section-header h3 { margin: 0; }
.header-actions:empty { display: none; }
.header-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; min-inline-size: 0; max-inline-size: 100%; }
.chart-toggles { flex-wrap: wrap; min-inline-size: 0; }
</style>
