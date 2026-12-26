import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { h, KeepAlive, nextTick, ref } from 'vue';
import ElevationChart from '../ElevationChart.vue';
vi.mock('vue-chartjs', () => ({ Line: { name: 'Line', template: '<canvas />', props: ['data', 'options'] } }));
vi.mock('vue-router', () => ({ useRouter: () => ({ afterEach: () => () => {} }) }));
let wrapper: VueWrapper;
type Chart = { emitChartPointHover: (point: object) => void; emitChartPointLeave: (fixed?: boolean) => void };
function create(props = {}) {
    wrapper = mount(ElevationChart, {
        props: {
            elevationData: [1, 2],
            totalDistance: 1,
            coordinateData: [
                [40, 1],
                [40, 2],
            ],
            ...props,
        },
    });
    return wrapper.vm as unknown as Chart;
}
const point = (index = 0) => ({ index, distanceKm: index, coordinateIndex: index, latlng: [40, index + 1] });
beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('MODE', 'production');
    vi.spyOn(navigator, 'hardwareConcurrency', 'get').mockReturnValue(2);
});
afterEach(() => {
    wrapper?.unmount();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});
describe('profile queued interactions', () => {
    it('cancels reduced-FPS hover after the pointer leaves', async () => {
        const chart = create();
        chart.emitChartPointHover(point());
        chart.emitChartPointLeave();
        await vi.advanceTimersByTimeAsync(40);
        expect(wrapper.emitted('chart-point-hover')).toBeUndefined();
    });
    it('coalesces reduced-FPS hover into the latest point', async () => {
        const chart = create();
        chart.emitChartPointHover(point());
        chart.emitChartPointHover(point(1));
        await vi.advanceTimersByTimeAsync(40);
        expect(wrapper.emitted('chart-point-hover')).toEqual([[point(1)]]);
    });
    it('delivers the latest hover at 30 FPS while long-track movement continues at 60 FPS', async () => {
        vi.spyOn(navigator, 'hardwareConcurrency', 'get').mockReturnValue(8);
        const chart = create({
            elevationData: Array(5001).fill(100),
            coordinateData: Array.from({ length: 5001 }, (_, i) => [40, 1 + i / 10000]),
        });
        chart.emitChartPointHover(point(0));
        await vi.advanceTimersByTimeAsync(16);
        chart.emitChartPointHover(point(1));
        await vi.advanceTimersByTimeAsync(16);
        chart.emitChartPointHover(point(2));
        await vi.advanceTimersByTimeAsync(1);
        expect(wrapper.emitted('chart-point-hover')).toEqual([[point(2)]]);
        await vi.advanceTimersByTimeAsync(15);
        chart.emitChartPointHover(point(3));
        await vi.advanceTimersByTimeAsync(16);
        chart.emitChartPointHover(point(4));
        await vi.advanceTimersByTimeAsync(17);
        expect(wrapper.emitted('chart-point-hover')).toEqual([[point(2)], [point(4)]]);
    });
    it('does not deliver an unfixed hover after a point was pinned', async () => {
        const chart = create();
        chart.emitChartPointHover(point());
        await wrapper.get('.elevation-chart-container').trigger('keydown', { key: 'Enter' });
        await vi.advanceTimersByTimeAsync(40);
        expect(wrapper.emitted('chart-point-click')?.at(-1)?.[0]).toMatchObject({ isFixed: true });
        expect(wrapper.emitted('chart-point-hover')).toBeUndefined();
    });
    it('cancels pending reduced-FPS hover when the chart is destroyed', async () => {
        const chart = create();
        chart.emitChartPointHover(point());
        wrapper.unmount();
        await vi.advanceTimersByTimeAsync(40);
        expect(wrapper.emitted('chart-point-hover')).toBeUndefined();
    });
    it('clears the parent marker when a pinned chart is destroyed', async () => {
        const leave = vi.fn();
        create({ 'onChart-point-leave': leave });
        await wrapper.get('.elevation-chart-container').trigger('keydown', { key: 'Enter' });
        wrapper.unmount();
        expect(leave).toHaveBeenLastCalledWith({ clearFixed: true });
    });
    it('clears the parent pin when switching sensors replaces the chart instance', async () => {
        const mode = ref('elevation'),
            fixed = ref(false);
        wrapper = mount({
            setup: () => () =>
                h(ElevationChart, {
                    key: mode.value,
                    chartMode: mode.value,
                    elevationData: [1, 2],
                    heartRateData: [100, 120],
                    totalDistance: 1,
                    coordinateData: [
                        [40, 1],
                        [40, 2],
                    ],
                    'onChart-point-click': () => {
                        fixed.value = true;
                    },
                    'onChart-point-leave': (payload: { clearFixed: boolean }) => {
                        if (payload.clearFixed) fixed.value = false;
                    },
                }),
        });
        await wrapper.get('.elevation-chart-container').trigger('keydown', { key: 'Enter' });
        expect(fixed.value).toBe(true);
        mode.value = 'pulse';
        await nextTick();
        expect(fixed.value).toBe(false);
    });
    it('cancels queued hover when its cached track screen is deactivated', async () => {
        const shown = ref(true);
        wrapper = mount({
            setup: () => () =>
                h(KeepAlive, null, {
                    default: () =>
                        shown.value
                            ? h(ElevationChart, {
                                  elevationData: [1, 2],
                                  totalDistance: 1,
                                  coordinateData: [
                                      [40, 1],
                                      [40, 2],
                                  ],
                              })
                            : h('div', 'Other screen'),
                }),
        });
        const chart = wrapper.findComponent(ElevationChart);
        (chart.vm as unknown as Chart).emitChartPointHover(point());
        shown.value = false;
        await nextTick();
        await vi.advanceTimersByTimeAsync(40);
        expect(chart.emitted('chart-point-hover')).toBeUndefined();
    });
    it('clears a pinned sample when a sensor-only profile changes', async () => {
        create({ elevationData: null, chartMode: 'pulse', heartRateData: [100, 120] });
        await wrapper.get('.elevation-chart-container').trigger('keydown', { key: 'Enter' });
        await wrapper.setProps({ heartRateData: [150, 160] });
        expect(wrapper.find('[data-testid="profile-position"]').text()).not.toContain('Pinned');
        expect(wrapper.emitted('chart-point-leave')?.at(-1)?.[0]).toEqual({ clearFixed: true });
    });
});
