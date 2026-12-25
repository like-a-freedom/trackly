import { describe, it, expect, vi } from 'vitest';
import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import TrackEditorProfile from '../TrackEditorProfile.vue';
import { buildProfileCoordinates, nearestProfileCoordinate } from '../trackEditorProfile';

const points = [
    { distance: 0, elevation: 100 },
    { distance: 1, elevation: 160 },
    { distance: 2, elevation: 120 },
];
const coordinates: [number, number][] = [
    [0, 0],
    [0, 0.001],
    [0, 0.018],
];
const create = (props = {}) =>
    mount(TrackEditorProfile, {
        props: {
            expanded: true,
            elevationProfile: points,
            coordinateData: coordinates,
            totalDistanceKm: 2,
            ...props,
        },
        global: { stubs: { ElevationChart: true } },
    });

describe('TrackEditorProfile', () => {
    it('keeps expansion controlled and hides the chart while collapsed', async () => {
        const w = create({ expanded: false });
        expect(w.find('[role="slider"]').exists()).toBe(false);
        await w.get('[data-testid="editor-profile-toggle"]').trigger('click');
        expect(w.emitted('update:expanded')).toEqual([[true]]);
        expect(w.get('[data-testid="editor-profile-toggle"]').attributes('aria-expanded')).toBe('false');
    });
    it('does not invent ascent, duration or unavailable elevation', () => {
        const w = create({ elevationProfile: [], coordinateData: [], totalDistanceKm: 0 });
        expect(w.text()).toContain('Add two route points');
        expect(w.text()).not.toContain('0 m');
        expect(w.text()).not.toContain('0 min');
        expect(w.find('[role="slider"]').exists()).toBe(false);
    });
    it('distinguishes loading, error and unavailable height without drawing stale data', async () => {
        const w = create({ elevationLoading: true });
        expect(w.text()).toContain('Updating elevation');
        expect(w.find('[role="slider"]').exists()).toBe(false);
        await w.setProps({ elevationLoading: false, elevationError: 'Height unavailable' });
        expect(w.get('[role="alert"]').text()).toContain('Height unavailable');
        await w.setProps({ elevationError: null, elevationProfile: [{ distance: 0, elevation: null }] });
        expect(w.text()).toContain('Elevation is not available');
    });
    it('supports keyboard selection, pinning and clearing with exact coordinate payloads', async () => {
        const w = create();
        const slider = w.get('[role="slider"]');
        await slider.trigger('keydown', { key: 'End' });
        expect(w.emitted('chart-point-hover')?.at(-1)?.[0]).toMatchObject({
            distanceKm: 2,
            elevation: 120,
            latlng: coordinates[2],
            isFixed: false,
        });
        await slider.trigger('keydown', { key: 'Enter' });
        expect(w.emitted('chart-point-click')?.at(-1)?.[0]).toMatchObject({ isFixed: true });
        expect(w.find('[data-testid="profile-unpin"]').exists()).toBe(true);
        await slider.trigger('keydown', { key: 'ArrowLeft' });
        expect(w.emitted('chart-point-hover')?.at(-1)?.[0]).toMatchObject({ distanceKm: 1, isFixed: true });
        await slider.trigger('keydown', { key: 'Escape' });
        expect(w.emitted('chart-point-leave')).toHaveLength(1);
        expect(w.find('[data-testid="profile-unpin"]').exists()).toBe(false);
    });
    it('selects by horizontal distance and pins on pointer activation', async () => {
        const w = create();
        const slider = w.get('[role="slider"]');
        vi.spyOn(slider.element, 'getBoundingClientRect').mockReturnValue({
            left: 0,
            width: 100,
            top: 0,
            height: 100,
            right: 100,
            bottom: 100,
            x: 0,
            y: 0,
            toJSON: () => ({}),
        });
        slider.element.dispatchEvent(new MouseEvent('pointermove', { clientX: 50, bubbles: true }));
        await nextTick();
        expect(w.emitted('chart-point-hover')?.at(-1)?.[0]).toMatchObject({ distanceKm: 1, coordinateIndex: 1 });
        slider.element.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, bubbles: true }));
        await nextTick();
        slider.element.dispatchEvent(new MouseEvent('pointerup', { clientX: 100, bubbles: true }));
        await nextTick();
        expect(w.emitted('chart-point-click')?.at(-1)?.[0]).toMatchObject({ distanceKm: 2, isFixed: true });
        await slider.trigger('pointerleave');
        expect(w.emitted('chart-point-leave')).toBeUndefined();
    });
    it('clears a pinned map marker when geometry/profile changes or the profile collapses', async () => {
        const w = create();
        await w.get('[role="slider"]').trigger('keydown', { key: 'Enter' });
        await w.setProps({
            elevationProfile: [
                { distance: 0, elevation: 90 },
                { distance: 2, elevation: 95 },
            ],
        });
        expect(w.emitted('chart-point-leave')).toHaveLength(1);
        await w.get('[role="slider"]').trigger('keydown', { key: 'Enter' });
        await w.setProps({ expanded: false });
        expect(w.emitted('chart-point-leave')).toHaveLength(2);
    });
    it('shows real estimates and ascent including a genuine zero ascent', () => {
        const w = create({ estimatedTimeMinutes: 137, elevationStats: { gain: 0 } });
        expect(w.text()).toContain('2 h 17 min');
        expect(w.text()).toContain('+0 m');
    });
    it('renders the numeric preview API response at the real sampled geometry distances', async () => {
        const w = create({ elevationProfile: [100, 160, 120] });
        const slider = w.get('[role="slider"]');
        await slider.trigger('keydown', { key: 'Home' });
        await slider.trigger('keydown', { key: 'ArrowRight' });
        const value = w.emitted('chart-point-hover')?.at(-1)?.[0] as {
            distanceKm: number;
            elevation: number;
            latlng: number[];
        };
        expect(value.distanceKm).toBeCloseTo(2 / 18, 5);
        expect(value.elevation).toBe(160);
        expect(value.latlng).toEqual(coordinates[1]);
    });
    it('accepts explicit imported dist/ele pairs without replacing their distances', async () => {
        const w = create({
            elevationProfile: [
                { dist: 0, ele: 100 },
                { dist: 0.3, ele: 150 },
                { dist: 2, ele: 120 },
            ],
        });
        await w.get('[role="slider"]').trigger('keydown', { key: 'ArrowRight' });
        expect(w.emitted('chart-point-hover')?.at(-1)?.[0]).toMatchObject({ distanceKm: 0.3, elevation: 150 });
    });
    it('preserves missing elevation gaps rather than drawing a fabricated bridge', () => {
        const w = create({
            elevationProfile: [
                { distance: 0, elevation: 10 },
                { distance: 1, elevation: null },
                { distance: 2, elevation: 20 },
            ],
        });
        const path = w.get('[data-testid="profile-line"]').attributes('d')!;
        expect(path.match(/M/g)).toHaveLength(2);
        expect(path).not.toContain('L');
    });
    it('clears hover on leave and does not pin a cancelled pointer gesture', async () => {
        const w = create();
        const slider = w.get('[role="slider"]');
        await slider.trigger('keydown', { key: 'Home' });
        await slider.trigger('pointerleave');
        expect(w.emitted('chart-point-leave')).toHaveLength(1);
        await slider.trigger('pointercancel');
        expect(w.emitted('chart-point-click')).toBeUndefined();
    });
    it('releases the map marker when unmounted', async () => {
        // @vue/test-utils 2.6 no longer records emits fired during unmount in
        // wrapper.emitted(), so observe the parent handler prop instead.
        const onChartPointLeave = vi.fn();
        const w = create({ onChartPointLeave });
        await w.get('[role="slider"]').trigger('keydown', { key: 'Enter' });
        w.unmount();
        expect(onChartPointLeave).toHaveBeenCalledTimes(1);
    });
    it('keeps flat profiles finite and exposes original recording only when measurements exist', () => {
        const w = create({
            elevationProfile: [
                { distance: 0, elevation: 0 },
                { distance: 2, elevation: 0 },
            ],
            recordedSeries: { distance: 2, coordinates, speed: [1, 2] },
        });
        expect(w.get('[data-testid="profile-line"]').attributes('d')).not.toMatch(/NaN|Infinity/);
        expect(w.text()).toContain('Original GPS recording');
    });
});

describe('profile coordinate mapping', () => {
    it('uses travelled distance instead of array index and excludes inter-segment jumps', () => {
        const mapped = buildProfileCoordinates(
            [
                [0, 0],
                [0, 0.001],
                [40, 40],
                [40, 40.001],
            ],
            [0, 2],
        );
        expect(mapped.at(-1)?.distanceKm).toBeLessThan(0.3);
        expect(nearestProfileCoordinate(mapped, 1, 1)?.index).toBe(3);
        expect(nearestProfileCoordinate(buildProfileCoordinates(coordinates), 0.2, 2)?.index).toBe(1);
    });
});
