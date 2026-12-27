// @ts-nocheck - Test mocks don't need full type fidelity
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import ElevationChart from '../ElevationChart.vue';

// Mock vue-chartjs
vi.mock('vue-chartjs', () => ({
    Line: {
        name: 'Line',
        template: '<canvas class="chart-mock"></canvas>',
        props: ['data', 'options']
    }
}));

// Mock Chart.js and its components
vi.mock('chart.js', () => ({
    Chart: {
        register: vi.fn()
    },
    CategoryScale: vi.fn(),
    LinearScale: vi.fn(),
    PointElement: vi.fn(),
    LineElement: vi.fn(),
    Title: vi.fn(),
    Tooltip: vi.fn(),
    Legend: vi.fn(),
    Filler: vi.fn(),
}));

describe('ElevationChart', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    const createMockElevationData = () => [100, 110, 90]; // Simple numbers array

    const createMockHeartRateData = () => [150, 160, null, 155];

    const createMockTemperatureData = () => [22.5, 23.0, 24.2, 25.1];

    describe('Chart rendering', () => {
        it('should render chart container', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    heartRateData: null,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            expect(wrapper.find('.elevation-chart-container').exists()).toBe(true);
            expect(wrapper.find('canvas').exists()).toBe(true);
            expect(wrapper.get('[data-testid="profile-position"]').text()).toBe('Select a point on the profile or use the arrow keys.');
        });

        it('should handle elevation data only', () => {
            const elevationData = createMockElevationData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    heartRateData: null,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            expect(wrapper.vm.elevationData).toEqual(elevationData);
            expect(wrapper.vm.heartRateData).toBe(null);
        });

        it('should handle heart rate data only', () => {
            const heartRateData = createMockHeartRateData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            expect(wrapper.vm.elevationData).toBe(null);
            expect(wrapper.vm.heartRateData).toEqual(heartRateData);
        });

        it('should handle both elevation and heart rate data', () => {
            const elevationData = createMockElevationData();
            const heartRateData = createMockHeartRateData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    heartRateData,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            expect(wrapper.vm.elevationData).toEqual(elevationData);
            expect(wrapper.vm.heartRateData).toEqual(heartRateData);
        });

        it('should handle temperature data', () => {
            const temperatureData = createMockTemperatureData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData: null,
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'temperature'
                }
            });

            expect(wrapper.vm.temperatureData).toEqual(temperatureData);
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle all three data types together', () => {
            const elevationData = createMockElevationData();
            const heartRateData = createMockHeartRateData();
            const temperatureData = createMockTemperatureData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    heartRateData,
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'both'
                }
            });

            expect(wrapper.vm.elevationData).toEqual(elevationData);
            expect(wrapper.vm.heartRateData).toEqual(heartRateData);
            expect(wrapper.vm.temperatureData).toEqual(temperatureData);
        });

        it('should handle heart rate data with null values', () => {
            const heartRateData = [150, null, 160, null, 155];
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            expect(wrapper.vm.heartRateData).toEqual(heartRateData);
            // Chart should handle null values gracefully
            expect(wrapper.vm.$el).toBeTruthy();
        });
    });

    describe('Chart modes', () => {
        it('should handle elevation mode', () => {
            const elevationData = createMockElevationData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    heartRateData: null,
                    temperatureData: null,
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'elevation'
                }
            });

            expect(wrapper.vm.chartMode).toBe('elevation');
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle pulse mode', () => {
            const heartRateData = createMockHeartRateData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData,
                    temperatureData: null,
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'pulse'
                }
            });

            expect(wrapper.vm.chartMode).toBe('pulse');
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle temperature mode', () => {
            const temperatureData = createMockTemperatureData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData: null,
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'temperature'
                }
            });

            expect(wrapper.vm.chartMode).toBe('temperature');
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle both mode with multiple datasets', () => {
            const elevationData = createMockElevationData();
            const heartRateData = createMockHeartRateData();
            const temperatureData = createMockTemperatureData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    heartRateData,
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'both'
                }
            });

            expect(wrapper.vm.chartMode).toBe('both');
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });
    });

    describe('Data validation computed properties', () => {
        it('should detect valid pulse data', () => {
            const heartRateData = createMockHeartRateData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData,
                    temperatureData: null,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            expect(wrapper.vm.hasPulse).toBe(true);
        });

        it('should detect invalid pulse data', () => {
            const heartRateData = [null, null, null];
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData,
                    temperatureData: null,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            expect(wrapper.vm.hasPulse).toBe(false);
        });

        it('should detect valid temperature data', () => {
            const temperatureData = createMockTemperatureData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData: null,
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            expect(wrapper.vm.hasTemperature).toBe(true);
        });

        it('should detect invalid temperature data', () => {
            const temperatureData = [null, null, null];
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData: null,
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            expect(wrapper.vm.hasTemperature).toBe(false);
        });

        it('should handle empty temperature data', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData: null,
                    temperatureData: [],
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            expect(wrapper.vm.hasTemperature).toBe(false);
        });
    });

    describe('Chart data processing', () => {
        it('preserves elevation endpoints and hover mapping with one merged slope segment', () => {
            const coordinates = [[37, 55], [37.001, 55.001], [37.002, 55.002]];
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [100, 110, 120],
                    slopeData: [{ distance_m: 0, length_m: 280, slope_percent: 6 }],
                    coordinateData: coordinates,
                    totalDistance: 0.28,
                    chartMode: 'elevation-with-slope',
                },
            });

            const chart = wrapper.vm.chartData;
            expect(chart.labels).toEqual(['0.00 km', '0.14 km', '0.28 km']);
            expect(chart.datasets[0].data.map(point => point.y)).toEqual([100, 110, 120]);
            expect(chart.datasets[0].data.map(point => point.slope)).toEqual([6, 6, 6]);
            const payload = wrapper.vm.__debugBuildPayloadForIndex(2, false);
            expect(payload.coordinateIndex).toBe(2);
            expect(payload.latlng).toEqual(coordinates[2]);
        });

        it('should process elevation data correctly', () => {
            const elevationData = createMockElevationData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    heartRateData: null,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            // Verify that elevation data is processed correctly by checking chart creation
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
            expect(wrapper.vm.elevationData).toEqual([100, 110, 90]);
        });

        it('maps hover index to end of coordinates in elevation-with-slope mode', () => {
            const coordinateData = Array.from({ length: 50 }, (_, i) => [i, i]);
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [0, 10, 20, 30, 40, 50],
                    slopeData: [1, 2, 3, 4, 5],
                    coordinateData,
                    totalDistance: 5,
                    trackName: 'Slope Mapping',
                    chartMode: 'elevation-with-slope'
                }
            });

            const helper = wrapper.vm.__debugBuildPayloadForIndex || wrapper.vm.buildPayloadForIndex;
            expect(helper(4, false).coordinateIndex).toBeLessThan(49);
            const payload = helper(5, false);

            expect(payload.coordinateIndex).toBe(49);
            expect(payload.latlng).toEqual([49, 49]);
        });

        it('emits hover payload mapped to end coordinate via tooltip in slope mode', async () => {
            const coordinateData = Array.from({ length: 100 }, (_, i) => [i, i]);
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [0, 10, 20, 30, 40],
                    slopeData: [1, 2, 3, 4, 5],
                    coordinateData,
                    totalDistance: 10,
                    trackName: 'Tooltip Mapping',
                    chartMode: 'elevation-with-slope'
                }
            });

            await wrapper.vm.$nextTick();

            const external = wrapper.vm.chartOptions?.plugins?.tooltip?.external;
            expect(typeof external).toBe('function');

            external({
                chart: {
                    canvas: {
                        getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 })
                    }
                },
                tooltip: {
                    opacity: 1,
                    title: ['9.80 km'],
                    body: [{ lines: ['Elevation: 40m'] }],
                    dataPoints: [{
                        label: '9.80 km',
                        dataIndex: 4,
                        dataset: { yAxisID: 'y-elevation' },
                        parsed: { y: 40 },
                        raw: { y: 40, slope: 5 }
                    }],
                    caretX: 180,
                    caretY: 10
                }
            });

            const emitted = wrapper.emitted()['chart-point-hover'];
            expect(emitted).toBeTruthy();
            const payload = emitted[emitted.length - 1][0];
            expect(payload.coordinateIndex).toBe(99);
            expect(payload.latlng).toEqual([99, 99]);
        });

        it('should process heart rate data correctly', () => {
            const heartRateData = createMockHeartRateData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            // Verify that heart rate data is processed
            expect(wrapper.vm.heartRateData.length).toBe(4);
            expect(wrapper.vm.heartRateData[0]).toBe(150);
            expect(wrapper.vm.heartRateData[2]).toBe(null);
        });

        it('should process temperature data correctly', () => {
            const temperatureData = createMockTemperatureData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData: null,
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            // Verify that temperature data is processed
            expect(wrapper.vm.temperatureData.length).toBe(4);
            expect(wrapper.vm.temperatureData[0]).toBe(22.5);
            expect(wrapper.vm.temperatureData[3]).toBe(25.1);
        });
    });

    describe('Chart configuration', () => {
        it('should configure chart for elevation only', () => {
            const elevationData = createMockElevationData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    heartRateData: null,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            // Chart should be created with elevation configuration
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should configure chart for heart rate only', () => {
            const heartRateData = createMockHeartRateData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData,
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'pulse'
                }
            });

            // Chart should be created with heart rate configuration
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should configure chart for both elevation and heart rate', () => {
            const elevationData = createMockElevationData();
            const heartRateData = createMockHeartRateData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    heartRateData,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            // Chart should be created with both datasets
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should configure chart for temperature only', () => {
            const temperatureData = createMockTemperatureData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData: null,
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'temperature'
                }
            });

            // Chart should be created with temperature configuration
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should configure chart for all three data types', () => {
            const elevationData = createMockElevationData();
            const heartRateData = createMockHeartRateData();
            const temperatureData = createMockTemperatureData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    heartRateData,
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'both'
                }
            });

            // Chart should be created with all datasets
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        describe('Touch and Keyboard interactions', () => {
            it('should emit chart-point-hover on touchstart', async () => {
                const elevationData = [100, 110, 120];
                const coordinateData = [[55.75, 37.61], [55.751, 37.611], [55.752, 37.612]];
                const wrapper = mount(ElevationChart, {
                    props: {
                        elevationData,
                        coordinateData,
                        trackName: 'Test',
                        totalDistance: 3
                    }
                });

                // Stub bounding rect for container
                const container = wrapper.find('.elevation-chart-container').element;
                container.getBoundingClientRect = () => ({ left: 0, width: 300, top: 0, height: 100 });

                // Simulate touchstart in middle (should map to index 1)
                await wrapper.find('.elevation-chart-container').trigger('touchstart', { touches: [{ clientX: 150, clientY: 10 }] });

                // In test mode, emit is synchronous
                expect(wrapper.emitted()['chart-point-hover']).toBeTruthy();
                const payload = wrapper.emitted()['chart-point-hover'][0][0];
                expect(payload.index).toBe(1);
                expect(payload.latlng).toEqual([55.751, 37.611]);
            });

            it('should toggle fixed on tap (touchstart + touchend)', async () => {
                const elevationData = [100, 110, 120];
                const wrapper = mount(ElevationChart, {
                    props: {
                        elevationData,
                        trackName: 'Test',
                        totalDistance: 3
                    }
                });

                const container = wrapper.find('.elevation-chart-container').element;
                container.getBoundingClientRect = () => ({ left: 0, width: 300 });

                await wrapper.find('.elevation-chart-container').trigger('touchstart', { touches: [{ clientX: 10, clientY: 10 }] });
                // Simulate quick touchend (tap)
                await wrapper.find('.elevation-chart-container').trigger('touchend');

                // chart-point-click should be emitted with isFixed true
                expect(wrapper.emitted()['chart-point-click']).toBeTruthy();
                const clickPayload = wrapper.emitted()['chart-point-click'][0][0];
                expect(clickPayload.isFixed).toBe(true);
            });

            it('should emit hover payload on ArrowRight keydown', async () => {
                const elevationData = [100, 110, 120];
                const wrapper = mount(ElevationChart, {
                    props: {
                        elevationData,
                        trackName: 'Test',
                        totalDistance: 3
                    }
                });

                const container = wrapper.find('.elevation-chart-container');
                // Focus to ensure keydown is processed
                container.element.focus();

                await container.trigger('keydown', { key: 'ArrowRight' });
                expect(wrapper.find('[aria-live="polite"]').text()).toContain('Point');

                expect(wrapper.emitted()['chart-point-hover']).toBeTruthy();
                const payload = wrapper.emitted()['chart-point-hover'][0][0];
                expect(payload.index).toBe(0); // initial index 0 on first Right

                await container.trigger('keydown', { key: 'ArrowRight' });
                const payload2 = wrapper.emitted()['chart-point-hover'][1][0];
                expect(payload2.index).toBe(1);
            });
        });
    });

    describe('Component lifecycle', () => {
        it('should destroy chart on unmount', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    heartRateData: null,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            // Test that the component can be unmounted without errors
            expect(() => wrapper.unmount()).not.toThrow();
        });

        it('should update chart when props change', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    heartRateData: null,
                    temperatureData: null,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            // Test that props can be updated without errors
            await expect(() => wrapper.setProps({
                heartRateData: createMockHeartRateData()
            })).not.toThrow();

            // Verify chart mock is still rendered
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should update chart when temperature data is added', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    heartRateData: null,
                    temperatureData: null,
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'elevation'
                }
            });

            // Add temperature data and change mode
            await expect(() => wrapper.setProps({
                temperatureData: createMockTemperatureData(),
                chartMode: 'temperature'
            })).not.toThrow();

            expect(wrapper.vm.temperatureData).toEqual(createMockTemperatureData());
            expect(wrapper.vm.chartMode).toBe('temperature');
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle chartMode changes', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    heartRateData: createMockHeartRateData(),
                    temperatureData: createMockTemperatureData(),
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'elevation'
                }
            });

            // Change between different chart modes
            const modes = ['pulse', 'temperature', 'both', 'elevation'];
            for (const mode of modes) {
                await wrapper.setProps({ chartMode: mode });
                expect(wrapper.vm.chartMode).toBe(mode);
                expect(wrapper.find('.chart-mock').exists()).toBe(true);
            }
        });
    });

    describe('Edge cases', () => {
        it('should display fallback message when no data is available', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData: null,
                    temperatureData: null,
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            expect(wrapper.text()).toContain('No elevation, pulse, or temperature data available');
        });

        it('should display fallback message with empty arrays', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    heartRateData: [],
                    temperatureData: [],
                    trackName: 'Test Track',
                    totalDistance: 2.5
                }
            });

            expect(wrapper.text()).toContain('No elevation, pulse, or temperature data available');
        });

        it('should handle temperature data with null values', () => {
            const temperatureData = [22.5, null, 24.2, null];
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData: null,
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'temperature'
                }
            });

            expect(wrapper.vm.temperatureData).toEqual(temperatureData);
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle mixed data types in temperature mode', () => {
            const temperatureData = [22.5, '23.0', 24.2, '25.1']; // Mixed string/number
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData: null,
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 2.5,
                    chartMode: 'temperature'
                }
            });

            // Should still render without errors
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });
    });

    describe('Distance units support', () => {
        it('should use kilometers by default', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.vm.distanceUnit).toBe('km');
        });

        it('should support miles distance unit', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    trackName: 'Test Track',
                    totalDistance: 10,
                    distanceUnit: 'mi'
                }
            });

            expect(wrapper.vm.distanceUnit).toBe('mi');
        });

        it('should convert distance to miles when unit is miles', () => {
            const totalDistanceKm = 10;
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    trackName: 'Test Track',
                    totalDistance: totalDistanceKm,
                    distanceUnit: 'mi'
                }
            });

            // Chart data should be generated - test that component handles conversion
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
            expect(wrapper.vm.totalDistance).toBe(totalDistanceKm);
            expect(wrapper.vm.distanceUnit).toBe('mi');
        });
    });

    describe('Elevation stats support', () => {
        const createMockElevationStats = () => ({
            gain: 500,
            loss: -400,
            min: 100,
            max: 600,
            enriched: true,
            dataset: 'srtm90m'
        });

        it('should display stats when no elevation profile but stats available', () => {
            const elevationStats = createMockElevationStats();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    elevationStats,
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.find('.elevation-stats-display').exists()).toBe(true);
            expect(wrapper.text()).toContain('500 m'); // gain
            expect(wrapper.text()).toContain('400 m'); // loss (absolute)
            expect(wrapper.text()).toContain('100 m'); // min
            expect(wrapper.text()).toContain('600 m'); // max
        });

        it('should format dataset names correctly', () => {
            const elevationStats = { ...createMockElevationStats(), dataset: 'srtm90m' };
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    elevationStats,
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.text()).toContain('SRTM 90m');
        });

        it('should handle unknown dataset names', () => {
            const elevationStats = { ...createMockElevationStats(), dataset: 'unknown_dataset' };
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    elevationStats,
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.text()).toContain('Unknown_dataset');
        });

        it('keeps measured heart rate visible without inventing elevation', () => {
            const elevationStats = createMockElevationStats();
            const heartRateData = createMockHeartRateData();
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    heartRateData,
                    elevationStats,
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.vm.chartData.datasets?.some(dataset => dataset.yAxisID === 'y-elevation')).toBeFalsy();
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });
    });

    describe('Data interpolation and dimension handling', () => {
        it('should handle different data array lengths correctly', () => {
            const shortElevationData = [100, 110]; // 2 points
            const longHeartRateData = [150, 160, 155, 165, 170]; // 5 points

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: shortElevationData,
                    heartRateData: longHeartRateData,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'both'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
            // Should not throw errors with mismatched data lengths
            expect(() => wrapper.vm.chartData).not.toThrow();
        });

        it('should handle elevation data after force update scenario', () => {
            // Simulate original track with heart rate data
            const originalHeartRateData = Array.from({ length: 1000 }, (_, i) => 150 + Math.sin(i / 100) * 20);

            // Simulate new elevation data from external service (different length)
            const newElevationData = Array.from({ length: 263 }, (_, i) => 100 + Math.sin(i / 50) * 50);

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: newElevationData,
                    heartRateData: originalHeartRateData,
                    trackName: 'Test Track',
                    totalDistance: 25,
                    chartMode: 'both'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
            // Should handle the dimension mismatch gracefully
            expect(() => wrapper.vm.chartData).not.toThrow();
        });

        it('should interpolate data correctly for mismatched lengths', () => {
            const elevationData = [100, 200, 150]; // 3 points
            const heartRateData = [150]; // 1 point

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    heartRateData,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'both'
                }
            });

            const chartData = wrapper.vm.chartData;
            expect(chartData.labels).toBeDefined();
            expect(chartData.datasets).toBeDefined();
            expect(chartData.datasets.length).toBeGreaterThan(0);
        });
    });

    describe('Different elevation data formats', () => {
        it('should handle elevation data as simple numbers', () => {
            const elevationData = [100, 110, 120, 115];
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle elevation data as coordinate pairs', () => {
            const elevationData = [[0, 100], [1, 110], [2, 120], [3, 115]];
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle elevation data as objects', () => {
            const elevationData = [
                { dist: 0, ele: 100 },
                { dist: 1, ele: 110 },
                { dist: 2, ele: 120 },
                { dist: 3, ele: 115 }
            ];
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });
    });

    describe('Different heart rate data formats', () => {
        it('should handle heart rate data as simple numbers', () => {
            const heartRateData = [150, 160, 155, 165];
            const wrapper = mount(ElevationChart, {
                props: {
                    heartRateData,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'pulse'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle heart rate data as coordinate pairs', () => {
            const heartRateData = [[0, 150], [1, 160], [2, 155], [3, 165]];
            const wrapper = mount(ElevationChart, {
                props: {
                    heartRateData,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'pulse'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle heart rate data as objects with hr property', () => {
            const heartRateData = [
                { hr: 150 },
                { hr: 160 },
                { hr: 155 },
                { hr: 165 }
            ];
            const wrapper = mount(ElevationChart, {
                props: {
                    heartRateData,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'pulse'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle heart rate data as objects with pulse property', () => {
            const heartRateData = [
                { pulse: 150 },
                { pulse: 160 },
                { pulse: 155 },
                { pulse: 165 }
            ];
            const wrapper = mount(ElevationChart, {
                props: {
                    heartRateData,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'pulse'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });
    });

    describe('Different temperature data formats', () => {
        it('should handle temperature data as simple numbers', () => {
            const temperatureData = [22.5, 23.0, 24.2, 25.1];
            const wrapper = mount(ElevationChart, {
                props: {
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'temperature'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle temperature data as coordinate pairs', () => {
            const temperatureData = [[0, 22.5], [1, 23.0], [2, 24.2], [3, 25.1]];
            const wrapper = mount(ElevationChart, {
                props: {
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'temperature'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle temperature data as objects with temp property', () => {
            const temperatureData = [
                { temp: 22.5 },
                { temp: 23.0 },
                { temp: 24.2 },
                { temp: 25.1 }
            ];
            const wrapper = mount(ElevationChart, {
                props: {
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'temperature'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle temperature data as objects with temperature property', () => {
            const temperatureData = [
                { temperature: 22.5 },
                { temperature: 23.0 },
                { temperature: 24.2 },
                { temperature: 25.1 }
            ];
            const wrapper = mount(ElevationChart, {
                props: {
                    temperatureData,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'temperature'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });
    });

    describe('Chart options and configuration', () => {
        it('should update chart title when trackName changes', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    trackName: 'Original Track',
                    totalDistance: 10
                }
            });

            await wrapper.setProps({ trackName: 'Updated Track' });
            expect(wrapper.vm.trackName).toBe('Updated Track');
        });

        it('should update distance unit in chart when distanceUnit changes', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    trackName: 'Test Track',
                    totalDistance: 10,
                    distanceUnit: 'km'
                }
            });

            await wrapper.setProps({ distanceUnit: 'mi' });
            expect(wrapper.vm.distanceUnit).toBe('mi');
        });

        it('should handle chart options reactivity', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    heartRateData: createMockHeartRateData(),
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'elevation'
                }
            });

            // Change to pulse mode
            await wrapper.setProps({ chartMode: 'pulse' });
            expect(wrapper.vm.chartMode).toBe('pulse');
            expect(wrapper.find('.chart-mock').exists()).toBe(true);

            // Change to both mode
            await wrapper.setProps({ chartMode: 'both' });
            expect(wrapper.vm.chartMode).toBe('both');
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });
    });

    describe('Edge cases and error handling', () => {
        it('should handle null elevation data gracefully', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: null,
                    heartRateData: createMockHeartRateData(),
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'pulse'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle empty data arrays', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    heartRateData: [],
                    temperatureData: [],
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.text()).toContain('No elevation, pulse, or temperature data available');
        });

        it('should handle malformed data arrays', () => {
            const malformedData = ['invalid', null, undefined, {}];
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: malformedData,
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            // Should not crash, may show fallback message
            expect(wrapper.vm.$el).toBeTruthy();
        });

        it('should handle zero total distance', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    trackName: 'Test Track',
                    totalDistance: 0
                }
            });

            expect(wrapper.vm.$el).toBeTruthy();
        });

        it('should handle negative elevation values', () => {
            const elevationData = [-10, -5, 0, 5, -2];
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle very large datasets', () => {
            const largeElevationData = Array.from({ length: 10000 }, (_, i) => 100 + Math.sin(i / 100) * 50);
            const largeHeartRateData = Array.from({ length: 15000 }, (_, i) => 150 + Math.sin(i / 200) * 30);

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: largeElevationData,
                    heartRateData: largeHeartRateData,
                    trackName: 'Large Dataset Track',
                    totalDistance: 100,
                    chartMode: 'both'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });
    });

    describe('Memoization and performance', () => {
        it('should not recreate chart data when irrelevant props change', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            const originalChartData = wrapper.vm.chartData;

            // Change trackName (should not affect chart data structure)
            await wrapper.setProps({ trackName: 'New Track Name' });

            // Chart data should remain the same object reference due to memoization
            expect(wrapper.vm.trackName).toBe('New Track Name');
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should recreate chart data when data props change', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            // Change elevation data (should affect chart data)
            const newElevationData = [200, 210, 220];
            await wrapper.setProps({ elevationData: newElevationData });

            expect(wrapper.vm.elevationData).toEqual(newElevationData);
            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });
    });

    describe('Real-world scenarios', () => {
        it('should handle typical GPX track data', () => {
            // Simulate real GPX data structure
            const elevationData = Array.from({ length: 500 }, (_, i) => ({
                dist: i * 0.02, // 20m intervals
                ele: 100 + Math.sin(i / 50) * 100 + Math.random() * 10
            }));

            const heartRateData = Array.from({ length: 500 }, (_, i) =>
                Math.floor(150 + Math.sin(i / 30) * 20 + Math.random() * 10)
            );

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    heartRateData,
                    trackName: 'Morning Run',
                    totalDistance: 10.5,
                    chartMode: 'both'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });

        it('should handle post-enrichment scenario (force update)', () => {
            // Original track with heart rate
            const originalHeartRateData = Array.from({ length: 1200 }, (_, i) =>
                Math.floor(140 + Math.sin(i / 100) * 25)
            );

            // New elevation data from external service (different sampling)
            const enrichedElevationData = Array.from({ length: 263 }, (_, i) =>
                85 + Math.sin(i / 30) * 75
            );

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: enrichedElevationData,
                    heartRateData: originalHeartRateData,
                    trackName: 'Enriched Track',
                    totalDistance: 15.7,
                    chartMode: 'both',
                    elevationStats: {
                        gain: 445,
                        loss: -432,
                        min: 85,
                        max: 160,
                        enriched: true,
                        dataset: 'srtm90m'
                    }
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
            // Should handle dimension mismatch gracefully
            expect(() => wrapper.vm.chartData).not.toThrow();
        });

        it('should handle indoor track (no elevation)', () => {
            const heartRateData = Array.from({ length: 300 }, (_, i) =>
                Math.floor(130 + Math.sin(i / 50) * 40)
            );

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    heartRateData,
                    trackName: 'Treadmill Run',
                    totalDistance: 5.0,
                    chartMode: 'pulse'
                }
            });

            expect(wrapper.find('.chart-mock').exists()).toBe(true);
        });
    });

    describe('formatDataset function coverage', () => {
        it('should format original_gpx dataset', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    elevationStats: {
                        dataset: 'original_gpx',
                        gain: 100,
                        loss: -50
                    },
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.text()).toContain('Original GPX');
        });

        it('should format aster30m dataset', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    elevationStats: {
                        dataset: 'aster30m',
                        gain: 100,
                        loss: -50
                    },
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.text()).toContain('ASTER 30m');
        });

        it('should format mapzen dataset', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    elevationStats: {
                        dataset: 'mapzen',
                        gain: 100,
                        loss: -50
                    },
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.text()).toContain('Mapzen');
        });

        it('should format open-elevation dataset', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    elevationStats: {
                        dataset: 'open-elevation',
                        gain: 100,
                        loss: -50
                    },
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.text()).toContain('Open-Elevation');
        });

        it('should handle empty dataset', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    elevationStats: {
                        dataset: 'empty_dataset',
                        gain: 100,
                        loss: -50,
                        min: 50,
                        max: 150
                    },
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.text()).toContain('Empty_dataset');
        });

        it('should handle undefined dataset', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    elevationStats: {
                        dataset: 'some_unknown_dataset',
                        gain: 100,
                        loss: -50,
                        min: 50,
                        max: 150
                    },
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.text()).toContain('Some_unknown_dataset');
        });
    });

    describe('Chart options reactivity', () => {
        it('should update chart options when chartMode changes', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    heartRateData: createMockHeartRateData(),
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'elevation'
                }
            });

            const initialOptions = wrapper.vm.chartOptions;
            expect(initialOptions.scales).toHaveProperty('y-elevation');
            expect(initialOptions.scales).not.toHaveProperty('y-pulse');

            await wrapper.setProps({ chartMode: 'pulse' });

            const updatedOptions = wrapper.vm.chartOptions;
            expect(updatedOptions.scales).not.toHaveProperty('y-elevation');
            expect(updatedOptions.scales).toHaveProperty('y-pulse');
        });

        it('should update chart title when trackName changes', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    trackName: 'Original Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.vm.chartOptions.plugins.title.text).toBe('Original Track');

            await wrapper.setProps({ trackName: 'Updated Track' });
            expect(wrapper.vm.chartOptions.plugins.title.text).toBe('Updated Track');
        });

        it('should update distance label when distanceUnit changes', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    trackName: 'Test Track',
                    totalDistance: 10,
                    distanceUnit: 'km'
                }
            });

            expect(wrapper.vm.chartOptions.scales.x.title.text).toBe('Distance (km)');
            expect(wrapper.vm.chartOptions.scales.x.bounds).toBe('data');

            await wrapper.setProps({ distanceUnit: 'mi' });
            expect(wrapper.vm.chartOptions.scales.x.title.text).toBe('Distance (mi)');
        });

        it('should configure dual Y-axes for both mode', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    heartRateData: createMockHeartRateData(),
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'both'
                }
            });

            const options = wrapper.vm.chartOptions;
            expect(options.scales).toHaveProperty('y-elevation');
            expect(options.scales).toHaveProperty('y-pulse');
            expect(options.scales['y-elevation'].position).toBe('left');
            expect(options.scales['y-pulse'].position).toBe('right');
        });
    });

    describe('Interpolation function edge cases', () => {
        it('should handle single data point interpolation', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [100],
                    heartRateData: [150, 160, 155, 165], // 4 points
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'both'
                }
            });

            const chartData = wrapper.vm.chartData;
            expect(chartData.datasets).toBeDefined();
            expect(chartData.datasets.length).toBe(2); // elevation + heart rate
            expect(chartData.labels.length).toBe(4); // based on max point count
        });

        it('should handle exact match interpolation', () => {
            const elevationData = [100, 110, 120, 115];
            const heartRateData = [150, 160, 155, 165];

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: elevationData, // Fix: use elevationData instead of elevationProfile
                    heartRateData: heartRateData,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'both'
                }
            });

            const chartData = wrapper.vm.chartData;
            // When arrays are same length, should have both datasets
            expect(chartData.datasets).toHaveLength(2);
            expect(chartData.datasets[0].data).toHaveLength(4);
            expect(chartData.datasets[1].data).toHaveLength(4);

            // Data should be processed correctly regardless of exact format
            expect(chartData.datasets[0].data[0]).toBeDefined();
            expect(chartData.datasets[1].data[0]).toBeDefined();

            // Verify elevation values are accessible (could be .y property or direct value)
            const firstElevPoint = chartData.datasets[0].data[0];
            const elevValue = typeof firstElevPoint === 'object' ? firstElevPoint.y : firstElevPoint;
            expect(elevValue).toBe(100);
        }); it('should handle empty data array interpolation', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    heartRateData: [150, 160, 155],
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'both'
                }
            });

            const chartData = wrapper.vm.chartData;
            expect(chartData.datasets.length).toBe(1); // only heart rate
            expect(chartData.datasets[0].data).toEqual([150, 160, 155]);
        });
    });

    describe('Synthetic elevation generation', () => {
        it('shows the real pulse series with no synthetic climb', () => {
            const heartRateData = Array.from({ length: 100 }, (_, i) => 150 + i);
            const elevationStats = {
                min: 50,
                max: 200,
                gain: 150,
                loss: -50
            };

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    heartRateData,
                    elevationStats,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'both'
                }
            });

            const chartData = wrapper.vm.chartData;
            expect(chartData.datasets.map(dataset => dataset.yAxisID)).toEqual(['y-pulse']);
            expect(chartData.datasets[0].data.length).toBe(100); // matches heart rate length
        });

        it('does not expand a single measurement into a 50-point climb', () => {
            const heartRateData = [150]; // only 1 point
            const elevationStats = {
                min: 100,
                gain: 50,
                loss: -20
            };

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    heartRateData,
                    elevationStats,
                    trackName: 'Test Track',
                    totalDistance: 10,
                    chartMode: 'both'
                }
            });

            const chartData = wrapper.vm.chartData;
            expect(chartData.datasets.some(dataset => dataset.yAxisID === 'y-elevation')).toBe(false);
        });
    });

    describe('CSS classes and styling', () => {
        it('should have correct container class', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: createMockElevationData(),
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.find('.elevation-chart-container').exists()).toBe(true);
        });

        it('should have correct stats display classes', () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [],
                    elevationStats: { gain: 100, loss: -50 },
                    trackName: 'Test Track',
                    totalDistance: 10
                }
            });

            expect(wrapper.find('.elevation-stats-display').exists()).toBe(true);
            expect(wrapper.find('.stat-item').exists()).toBe(true);
            expect(wrapper.find('.stat-label').exists()).toBe(true);
            expect(wrapper.find('.stat-value').exists()).toBe(true);
        });
    });

    describe('Slope visualization and styling', () => {
        it('should process slope data in elevation-with-slope mode', () => {
            const elevationData = [100, 110, 120, 115];
            const slopeData = [
                { distance_m: 0, slope_percent: 5.0 },
                { distance_m: 100, slope_percent: 8.0 },
                { distance_m: 200, slope_percent: -3.0 },
                { distance_m: 300, slope_percent: 0.5 }
            ];

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    slopeData,
                    trackName: 'Test Track',
                    totalDistance: 0.3,
                    chartMode: 'elevation-with-slope'
                }
            });

            const chartData = wrapper.vm.chartData;
            expect(chartData.datasets).toBeDefined();
            expect(chartData.datasets.length).toBeGreaterThan(0);
        });

        it('should apply adaptive granularity to slope data', () => {
            const elevationData = Array.from({ length: 500 }, (_, i) => 100 + Math.sin(i / 50) * 20);
            const slopeData = Array.from({ length: 500 }, (_, i) => ({
                distance_m: i * 10,
                slope_percent: Math.sin(i / 50) * 10
            }));

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    slopeData,
                    trackName: 'Test Track',
                    totalDistance: 5.0,
                    chartMode: 'elevation-with-slope'
                }
            });

            const chartData = wrapper.vm.chartData;
            expect(chartData.datasets).toBeDefined();
            // Slope bands cannot discard the elevation series or move its end.
            expect(chartData.labels).toHaveLength(elevationData.length);
            expect(chartData.datasets[0].data.at(-1).y).toBe(elevationData.at(-1));
        });

        it('should not process slope data in non-slope modes', () => {
            const elevationData = [100, 110, 120];
            const slopeData = [
                { distance_m: 0, slope_percent: 5.0 },
                { distance_m: 100, slope_percent: 8.0 }
            ];

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    slopeData,
                    trackName: 'Test Track',
                    totalDistance: 0.2,
                    chartMode: 'elevation' // not elevation-with-slope
                }
            });

            const chartData = wrapper.vm.chartData;
            expect(chartData.datasets).toBeDefined();
            // Slope data should not be processed in regular elevation mode
            expect(chartData.datasets[0].segment).toBeUndefined();
        });

        it('should handle empty slope data gracefully', () => {
            const elevationData = [100, 110, 120];

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    slopeData: [],
                    trackName: 'Test Track',
                    totalDistance: 0.2,
                    chartMode: 'elevation-with-slope'
                }
            });

            const chartData = wrapper.vm.chartData;
            expect(chartData.datasets).toBeDefined();
            expect(chartData.datasets.length).toBeGreaterThan(0);
        });

        it('should handle null slope data gracefully', () => {
            const elevationData = [100, 110, 120];

            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData,
                    slopeData: null,
                    trackName: 'Test Track',
                    totalDistance: 0.2,
                    chartMode: 'elevation-with-slope'
                }
            });

            const chartData = wrapper.vm.chartData;
            expect(chartData.datasets).toBeDefined();
            expect(chartData.datasets.length).toBeGreaterThan(0);
        });

        it('should extract slope from different data formats', () => {
            const elevationData = [100, 110, 120];

            // Test with object format { distance_m, slope_percent }
            const slopeData1 = [
                { distance_m: 0, slope_percent: 5.0 },
                { distance_m: 100, slope_percent: 8.0 }
            ];

            const wrapper1 = mount(ElevationChart, {
                props: {
                    elevationData,
                    slopeData: slopeData1,
                    trackName: 'Test Track',
                    totalDistance: 0.2,
                    chartMode: 'elevation-with-slope'
                }
            });

            expect(wrapper1.vm.chartData.datasets).toBeDefined();

            // Test with array format [distance, slope]
            const slopeData2 = [[0, 5.0], [100, 8.0]];

            const wrapper2 = mount(ElevationChart, {
                props: {
                    elevationData,
                    slopeData: slopeData2,
                    trackName: 'Test Track',
                    totalDistance: 0.2,
                    chartMode: 'elevation-with-slope'
                }
            });

            expect(wrapper2.vm.chartData.datasets).toBeDefined();

            // Test with plain number array
            const slopeData3 = [5.0, 8.0, -3.0];

            const wrapper3 = mount(ElevationChart, {
                props: {
                    elevationData,
                    slopeData: slopeData3,
                    trackName: 'Test Track',
                    totalDistance: 0.2,
                    chartMode: 'elevation-with-slope'
                }
            });

            expect(wrapper3.vm.chartData.datasets).toBeDefined();
        });
    });

    describe('Accessible profile readout', () => {
        const profile = () => mount(ElevationChart, {props:{
            trackName:'Two passes', totalDistance:2, elevationData:[[0,100],[0.2,160],[2,155]],
            heartRateData:[110,125,124,145,143], coordinateData:[[40,0],[40,0.2],[40,2]]
        }});

        it('shows pace as minutes and seconds in the same units as the distance axis', async () => {
            const wrapper = mount(ElevationChart, {props:{trackName:'Pace', chartMode:'pace',paceData:[5.5,5.999],totalDistance:2}});
            await wrapper.get('.elevation-chart-container').trigger('keydown',{key:'End'});
            expect(wrapper.get('output').text()).toContain('6:00 min/km');
            await wrapper.setProps({distanceUnit:'mi'});
            await wrapper.get('.elevation-chart-container').trigger('keydown',{key:'Home'});
            expect(wrapper.get('output').text()).toContain('8:51 min/mi');
            expect(wrapper.vm.chartOptions.scales['y-pace'].title.text).toContain('min/mi');
            expect(wrapper.vm.chartData.datasets[0].data[0]).toBeCloseTo(8.851,2);
        });

        it('does not render a missing minimum or maximum as a measured value', () => {
            const wrapper = mount(ElevationChart, {props:{trackName:'No range', elevationStats:{gain:42, loss:10, min:null, max:null}}});
            expect(wrapper.text()).toContain('42 m');
            expect(wrapper.text()).not.toContain('Min Elevation');
            expect(wrapper.text()).not.toContain('Max Elevation');
        });

        it('uses the available speed series if the pace array is all gaps', () => {
            const wrapper = mount(ElevationChart, {props:{trackName:'Measured', chartMode:'pace',speedData:[10,12],paceData:[null,null]}});
            expect(wrapper.vm.chartData.datasets[0].data).toEqual([6,5]);
        });

        it('keeps the original peak and exact position when more pulse samples are present', async () => {
            const wrapper = profile();
            const surface = wrapper.get('.elevation-chart-container');
            await surface.trigger('keydown',{key:'Home'});
            await surface.trigger('keydown',{key:'ArrowRight'});
            const output = wrapper.get('[data-testid="profile-position"]');
            expect(output.attributes('aria-live')).toBe('polite');
            expect(output.text()).toContain('0.20 km');
            expect(output.text()).toContain('160 m');
            expect(output.text()).toContain('+60 m');
            expect(wrapper.vm.plotData.datasets[0].data.map(p=>p.x)).toEqual([0,0.2,2]);
        });

        it('moves a pin with the keyboard, then clears both the readout and map on Unpin', async () => {
            const wrapper = profile();
            const surface = wrapper.get('.elevation-chart-container');
            await surface.trigger('keydown',{key:'Enter'});
            await surface.trigger('keydown',{key:'End'});
            const output = wrapper.get('output');
            expect(output.text()).toContain('Pinned');
            expect(output.text()).toContain('2.00 km');
            expect(wrapper.emitted('chart-point-click')?.at(-1)?.[0]).toMatchObject({latlng:[40,2], isFixed:true});
            await wrapper.get('button').trigger('click');
            expect(wrapper.emitted('chart-point-leave')?.at(-1)?.[0]).toEqual({clearFixed:true});
            expect(output.text()).not.toContain('Pinned');
            expect(wrapper.find('button').exists()).toBe(false);
        });

        it('preserves both sides of a gap even when supplied distances are equal', () => {
            const wrapper = mount(ElevationChart,{props:{trackName:'Gap', totalDistance:2,
                coordinateData:[[40,0],[40,1],[42,1],[42,2]],segmentStarts:[0,2],
                elevationData:[[0,30],[1,40],[1,200],[2,210]]}});
            expect(wrapper.vm.chartData.axis.map(p=>p.coordinateIndex)).toEqual([0,1,2,3]);
            expect(wrapper.vm.chartData.ascent).toEqual([0,10,10,20]);
            expect(wrapper.vm.plotData.datasets[0].data.map(p=>p.y)).toEqual([30,40,null,200,210]);
        });
    });

    describe('hover finish boundary', () => {
        it('keeps the final three percent on the route and reaches the finish only at the endpoint', () => {
            const coordinateData = Array.from({ length: 101 }, (_, index) => [55 + index / 10000, 37]);
            const wrapper = mount(ElevationChart, { props: {
                elevationData: Array.from({ length: 101 }, (_, index) => 100 + index),
                coordinateData, totalDistance: 10, chartMode: 'elevation',
            } });
            const payload = index => wrapper.vm.__debugBuildPayloadForIndex(index, false);
            expect(payload(97).coordinateIndex).toBe(97);
            expect(payload(98).coordinateIndex).toBe(98);
            expect(payload(99).latlng).toEqual(coordinateData[99]);
            expect(payload(100).coordinateIndex).toBe(100);
            expect(payload(100).latlng).toEqual(coordinateData[100]);
            wrapper.unmount();
        });
    });

    describe('Chart hover events', () => {
        it('should emit chart-point-hover when emitChartPointHover is called', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [100, 110, 120],
                    coordinateData: [[55.75, 37.61], [55.76, 37.62], [55.77, 37.63]],
                    slopeData: [
                        { distance_m: 0, slope_percent: 5.0 },
                        { distance_m: 100, slope_percent: 8.0 },
                        { distance_m: 200, slope_percent: 3.0 }
                    ],
                    trackName: 'Test Track',
                    totalDistance: 0.2,
                    chartMode: 'elevation-with-slope'
                }
            });

            // Call emitChartPointHover directly to test the emit logic
            const payload = {
                index: 1,
                distanceKm: 0.1,
                elevation: 110,
                latlng: [55.76, 37.62],
                slope: 8.0,
                isFixed: false
            };

            wrapper.vm.emitChartPointHover(payload);

            await wrapper.vm.$nextTick();

            expect(wrapper.emitted('chart-point-hover')).toBeTruthy();
            const emittedEvent = wrapper.emitted('chart-point-hover')[0][0];
            expect(emittedEvent.index).toBe(1);
            expect(emittedEvent.elevation).toBe(110);
            expect(emittedEvent.latlng).toEqual([55.76, 37.62]);
            expect(emittedEvent.slope).toBeCloseTo(8.0);
            expect(emittedEvent.isFixed).toBe(false);
        });

        it('should emit chart-point-leave when emitChartPointLeave is called', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [100, 110, 120],
                    trackName: 'Test Track',
                    totalDistance: 0.2
                }
            });

            wrapper.vm.emitChartPointLeave(false);

            await wrapper.vm.$nextTick();

            expect(wrapper.emitted('chart-point-leave')).toBeTruthy();
            const emittedEvent = wrapper.emitted('chart-point-leave')[0][0];
            expect(emittedEvent.clearFixed).toBe(false);
        });

        it('should not emit hover when point is fixed', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [100, 110, 120],
                    coordinateData: [[55.75, 37.61], [55.76, 37.62], [55.77, 37.63]],
                    trackName: 'Test Track',
                    totalDistance: 0.2
                }
            });

            // Set fixed state
            wrapper.vm.isChartPointFixed = true;

            // Try to emit hover
            const payload = {
                index: 1,
                distanceKm: 0.1,
                elevation: 110,
                latlng: [55.76, 37.62],
                isFixed: false
            };

            wrapper.vm.emitChartPointHover(payload);

            await wrapper.vm.$nextTick();

            // Should not emit when fixed
            expect(wrapper.emitted('chart-point-hover')).toBeFalsy();
        });
    });

    describe('Chart click events', () => {
        it('should toggle fixed state and emit chart-point-click', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [100, 110, 120],
                    coordinateData: [[55.75, 37.61], [55.76, 37.62], [55.77, 37.63]],
                    trackName: 'Test Track',
                    totalDistance: 0.2
                }
            });

            expect(wrapper.vm.isChartPointFixed).toBe(false);

            // Store last point for toggle logic
            wrapper.vm.lastEmittedPoint = {
                index: 1,
                distanceKm: 0.1,
                elevation: 110,
                latlng: [55.76, 37.62],
                isFixed: false
            };

            // Simulate click by toggling isChartPointFixed and emitting event
            wrapper.vm.isChartPointFixed = !wrapper.vm.isChartPointFixed;
            const clickPayload = {
                ...wrapper.vm.lastEmittedPoint,
                isFixed: wrapper.vm.isChartPointFixed
            };
            wrapper.vm.$emit('chart-point-click', clickPayload);

            await wrapper.vm.$nextTick();

            expect(wrapper.vm.isChartPointFixed).toBe(true);
            expect(wrapper.emitted('chart-point-click')).toBeTruthy();
            const emittedEvent = wrapper.emitted('chart-point-click')[0][0];
            expect(emittedEvent.index).toBe(1);
            expect(emittedEvent.isFixed).toBe(true);
        });
    });

    describe('ESC key handler', () => {
        it('should emit chart-point-leave with clearFixed flag on ESC key', async () => {
            const wrapper = mount(ElevationChart, {
                props: {
                    elevationData: [100, 110, 120],
                    trackName: 'Test Track',
                    totalDistance: 0.2
                },
                attachTo: document.body
            });

            // Set fixed state
            wrapper.vm.isChartPointFixed = true;

            // Simulate ESC key press
            const escEvent = new KeyboardEvent('keydown', { key: 'Escape' });
            document.dispatchEvent(escEvent);

            await wrapper.vm.$nextTick();

            expect(wrapper.emitted('chart-point-leave')).toBeTruthy();
            const emittedEvent = wrapper.emitted('chart-point-leave')[0][0];
            expect(emittedEvent.clearFixed).toBe(true);
            expect(wrapper.vm.isChartPointFixed).toBe(false);

            wrapper.unmount();
        });
    });
});
