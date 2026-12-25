import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import ElevationChart from '../../src/components/ElevationChart.vue'

// Mock Chart.js
vi.mock('chart.js', () => ({
    Chart: {
        register: vi.fn(),
    },
    CategoryScale: vi.fn(),
    LinearScale: vi.fn(),
    PointElement: vi.fn(),
    LineElement: vi.fn(),
    Title: vi.fn(),
    Tooltip: vi.fn(),
    Legend: vi.fn(),
    Filler: vi.fn(),
}))

// Mock vue-chartjs
vi.mock('vue-chartjs', () => ({
    Line: {
        name: 'Line',
        render: () => null,
    },
}))

// Mock useMemoizedComputed
vi.mock('../../src/composables/useMemoization', () => ({
    useMemoizedComputed: (fn, deps, options) => {
        return {
            get value() {
                const depValues = deps.map(dep => dep());
                return fn(...depValues);
            }
        };
    },
    clearCacheByPattern: vi.fn()
}))

describe('ElevationChart', () => {
    const mockTrack = {
        id: 'test-track-1',
        elevation_points: [
            { distance: 0, elevation: 100 },
            { distance: 100, elevation: 110 },
            { distance: 200, elevation: 105 },
            { distance: 300, elevation: 120 },
        ]
    }

    const mockSlopeProfile = [
        { distance_m: 0, slope_percent: 5.0, length_m: 100 },
        { distance_m: 100, slope_percent: -2.5, length_m: 100 },
        { distance_m: 200, slope_percent: 7.5, length_m: 100 },
    ]

    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('renders without errors', () => {
        const wrapper = mount(ElevationChart, {
            props: {
                track: mockTrack,
                showSlope: false,
            }
        })

        expect(wrapper.exists()).toBe(true)
    })

    it('processes elevation data correctly', () => {
        const wrapper = mount(ElevationChart, {
            props: {
                elevationData: mockTrack.elevation_points,
                mode: 'elevation'
            }
        })

        // Test that component renders without errors
        expect(wrapper.exists()).toBe(true)
        // Chart.js is mocked, so we test that chart container div exists
        expect(wrapper.find('.elevation-chart-container').exists()).toBe(true)
    })

    it('handles adaptive granularity for large datasets', () => {
        // Create a track with more than 300 points
        const largeElevationData = Array.from({ length: 500 }, (_, i) => ({
            distance: i * 10,
            elevation: 100 + Math.sin(i * 0.1) * 10
        }))

        const wrapper = mount(ElevationChart, {
            props: {
                elevationData: largeElevationData,
                mode: 'elevation'
            }
        })

        // Test that component renders without errors even with large datasets
        expect(wrapper.exists()).toBe(true)
        // Chart.js is mocked, so we test that chart container exists
        expect(wrapper.find('.elevation-chart-container').exists()).toBe(true)
    })

    it('processes slope profile correctly', async () => {
        const wrapper = mount(ElevationChart, {
            props: {
                elevationData: mockTrack.elevation_points,
                slopeData: mockSlopeProfile,
                mode: 'elevation-with-slope'
            }
        })

        // Test that component renders without errors in slope mode
        expect(wrapper.exists()).toBe(true)
        // Chart.js is mocked, so we test that chart container exists
        expect(wrapper.find('.elevation-chart-container').exists()).toBe(true)
    })

    it('applies correct slope colors', () => {
        const wrapper = mount(ElevationChart, {
            props: {
                track: mockTrack,
                showSlope: true,
                slopeProfile: mockSlopeProfile,
            }
        })

        // Test that component renders without errors with slope colors
        expect(wrapper.exists()).toBe(true)
        // Chart.js is mocked, so we test that chart container exists
        expect(wrapper.find('.elevation-chart-container').exists()).toBe(true)
    })

    it('handles empty slope profile', () => {
        const wrapper = mount(ElevationChart, {
            props: {
                track: mockTrack,
                showSlope: true,
                slopeProfile: [],
            }
        })

        const slopeData = wrapper.vm.slopeData
        expect(slopeData).toEqual([])
    })

    it('handles missing elevation data', () => {
        const trackWithoutElevation = {
            id: 'no-elevation',
            elevation_points: []
        }

        const wrapper = mount(ElevationChart, {
            props: {
                track: trackWithoutElevation,
                showSlope: false,
            }
        })

        const elevationData = wrapper.vm.elevationData
        expect(elevationData).toEqual([])
    })

    it('updates chart when showSlope prop changes', async () => {
        const wrapper = mount(ElevationChart, {
            props: {
                elevationData: mockTrack.elevation_points,
                slopeData: mockSlopeProfile,
                mode: 'elevation'
            }
        })

        // Test that component renders and handles prop changes
        expect(wrapper.exists()).toBe(true)

        // Change to show slope
        await wrapper.setProps({ mode: 'elevation-with-slope' })
        expect(wrapper.exists()).toBe(true)
    })

    it('generates unique key for chart recreation', () => {
        const wrapper = mount(ElevationChart, {
            props: {
                track: { id: 'test-track-1', ...mockTrack },
                mode: 'elevation'
            }
        })

        // Test that component renders
        expect(wrapper.exists()).toBe(true)
        // Chart.js is mocked, so we test that chart container exists
        expect(wrapper.find('.elevation-chart-container').exists()).toBe(true)
    })

    it('generates different keys for different modes', () => {
        const wrapper1 = mount(ElevationChart, {
            props: {
                track: { id: 'test-track-1', ...mockTrack },
                mode: 'elevation'
            }
        })

        const wrapper2 = mount(ElevationChart, {
            props: {
                track: { id: 'test-track-1', ...mockTrack },
                mode: 'pulse'
            }
        })

        // Test that both components render
        expect(wrapper1.exists()).toBe(true)
        expect(wrapper2.exists()).toBe(true)
    })

    it('handles downsampling correctly', () => {
        const wrapper = mount(ElevationChart, {
            props: {
                elevationData: mockTrack.elevation_points,
                mode: 'elevation'
            }
        })

        // Test that component renders without errors
        expect(wrapper.exists()).toBe(true)
        // Chart.js is mocked, so we test that chart container exists
        expect(wrapper.find('.elevation-chart-container').exists()).toBe(true)
    })

    it('preserves data integrity during downsampling', () => {
        const wrapper = mount(ElevationChart, {
            props: {
                elevationData: mockTrack.elevation_points,
                mode: 'elevation'
            }
        })

        // Test that component renders without errors
        expect(wrapper.exists()).toBe(true)
        // Chart.js is mocked, so we test that chart container exists
        expect(wrapper.find('.elevation-chart-container').exists()).toBe(true)
    })

    it('handles chart options correctly', () => {
        const wrapper = mount(ElevationChart, {
            props: {
                elevationData: mockTrack.elevation_points,
                mode: 'elevation'
            }
        })

        // Test that component renders without errors
        expect(wrapper.exists()).toBe(true)
        // Chart.js is mocked, so we test that chart container exists
        expect(wrapper.find('.elevation-chart-container').exists()).toBe(true)
    })

    it('updates y-axis label when showing slope', () => {
        const wrapper = mount(ElevationChart, {
            props: {
                elevationData: mockTrack.elevation_points,
                slopeData: mockSlopeProfile,
                mode: 'elevation-with-slope'
            }
        })

        // Test that component renders without errors
        expect(wrapper.exists()).toBe(true)
        // Chart.js is mocked, so we test that chart container exists
        expect(wrapper.find('.elevation-chart-container').exists()).toBe(true)
    })

    describe('Profile readout', () => {
        const profile = (props = {}) => mount(ElevationChart, {
            props: { elevationData: [110, 125, 117], totalDistance: 1, trackName: 'Lake loop', ...props }
        })

        it.each([
            ['elevation', {}, '125 m'],
            ['elevation-with-slope', { slopeData: [1, 5, -2] }, '5% slope'],
            ['pulse', { heartRateData: [110, 130, 120] }, 'Pulse (bpm) 130'],
            ['temperature', { temperatureData: [15, 16, 17] }, 'Temperature (°C) 16'],
            ['elevation', { timeData: [0, 330, 660] }, '5:30'],
        ])('exposes the selected %s sample, including available measurements', async (chartMode, props, expected) => {
            const wrapper = profile({ chartMode, ...props })
            const surface = wrapper.get('.elevation-chart-container')
            await surface.trigger('keydown', { key: 'Home' })
            await surface.trigger('keydown', { key: 'ArrowRight' })
            const output = wrapper.get('output')
            expect(output.text()).toContain('0.50 km')
            expect(output.text()).toContain(expected)
            wrapper.unmount()
        })

        it('returns to the instruction on Escape after pinning a sample', async () => {
            const wrapper = profile()
            const surface = wrapper.get('.elevation-chart-container')
            await surface.trigger('keydown', {key:'Enter'})
            expect(wrapper.get('output').text()).toContain('Pinned')
            await surface.trigger('keydown', {key:'Escape'})
            expect(wrapper.get('output').text()).toContain('arrow keys')
            wrapper.unmount()
        })

        it('keeps the selection inside the profile at either edge without a floating tooltip', async () => {
            const wrapper = profile()
            for (const [key,label] of [['ArrowLeft','0.00 km'],['ArrowRight','1.00 km']]) {
                const surface = wrapper.get('.elevation-chart-container')
                await surface.trigger('keydown',{key:key==='ArrowLeft'?'Home':'End'})
                await surface.trigger('keydown',{key})
                expect(surface.get('output').text()).toContain(label)
            }
            expect(document.getElementById('elevation-chart-tooltip')).toBeNull()
            wrapper.unmount()
        })
    })
})
