// @ts-nocheck - Test mocks don't need full type fidelity
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import TrackEditorTopBar from '../editor/TrackEditorTopBar.vue';

describe('TrackEditorTopBar', () => {
    it('shows only the track load failure until the track is available', async () => {
        const wrapper = mount(TrackEditorTopBar, {
            props: { loadFailed: true, routingMode: 'auto', graphError: 'Offline' },
            global: { stubs: { RouterLink: true } },
        });
        expect(wrapper.find('[data-testid="top-bar-status"]').exists()).toBe(false);
        await wrapper.setProps({ loadFailed: false });
        expect(wrapper.get('[role="alert"]').text()).toContain('Road routing unavailable');
    });

    it('announces save progress and the current revision without requiring focus on Save', async () => {
        const wrapper = mount(TrackEditorTopBar, {
            props: { savedTrackId: 'saved', isDirty: true, canSave: true },
            global: { stubs: { RouterLink: true } },
        });
        expect(wrapper.get('[role="status"]').text()).toBe('Unsaved changes');
        await wrapper.setProps({ saving: true });
        expect(wrapper.get('[role="status"]').text()).toBe('Saving…');
        expect(wrapper.get('[data-testid="top-bar-save"]').attributes('disabled')).toBeDefined();
        await wrapper.setProps({ saving: false, isDirty: false });
        expect(wrapper.get('[role="status"]').text()).toBe('Saved');
        wrapper.unmount();
    });
    it('blocks both the toolbar and routing controls until editor loading finishes', async () => {
        const wrapper = mount(TrackEditorTopBar, {
            props: { inert: true, routingMode: 'auto', graphError: 'Offline' },
            global: { stubs: { RouterLink: true } },
        });
        expect(wrapper.findAll('[inert]')).toHaveLength(2);
        await wrapper.setProps({ inert: false });
        expect(wrapper.findAll('[inert]')).toHaveLength(0);
        wrapper.unmount();
    });

    it.each([{ savedTrackId:null, isDirty:false },{ savedTrackId:'saved', isDirty:true }])('explains unavailable exports without offering a stale download', async state => {
        const wrapper = mount(TrackEditorTopBar, {props:{...state,totalPoints:3},global:{stubs:{RouterLink:true}}});
        await wrapper.get('[data-testid="top-bar-overflow-toggle"]').trigger('click');
        expect(wrapper.find('[data-testid="top-bar-export-gpx"]').exists()).toBe(false);
        expect(wrapper.text()).toContain('Save to export');
    });

    it('keeps editing, history, save and export accessible', async () => {
        const wrapper = mount(TrackEditorTopBar, {
            global: { stubs: { teleport: true, RouterLink: true } },
            props: {
                trackName: 'Morning Ride',
                totalPoints: 24,
                totalDistanceKm: 12.34,
                estimatedTimeMinutes: 78,
                manualRoutingPercent: 15,
                canSave: true,
                saving: false,
                savedTrackId: 'track-123',
            },
        });

        expect(wrapper.find('[data-testid="top-bar-track-name"]').text()).toContain('Morning Ride');
        await wrapper.get('[data-testid="top-bar-track-name"]').trigger('click');
        expect(wrapper.emitted('editDetails')).toHaveLength(1);
        expect(wrapper.get('[data-testid="left-rail-undo"]').attributes('disabled')).toBeDefined();
        expect(wrapper.find('[data-testid="top-bar-save"]').attributes('disabled')).toBeUndefined();
        expect(wrapper.find('[data-testid="top-bar-saved-badge"]').exists()).toBe(true);

        const overflowToggle = wrapper.find('[data-testid="top-bar-overflow-toggle"]');
        expect(overflowToggle.attributes('aria-expanded')).toBe('false');

        await overflowToggle.trigger('click');

        expect(wrapper.find('[data-testid="top-bar-overflow-menu"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="top-bar-export-gpx"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="top-bar-snap-mode"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="top-bar-export-geojson"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="top-bar-distance-markers"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="top-bar-export-kml"]').exists()).toBe(true);

        await wrapper.find('[data-testid="top-bar-distance-markers"]').setValue(true);
        await wrapper.find('[data-testid="top-bar-export-kml"]').trigger('click');
        await wrapper.find('[data-testid="top-bar-save"]').trigger('click');

        expect(wrapper.emitted('toggleDistanceMarkers')).toHaveLength(1);
        expect(wrapper.emitted('export')).toEqual([['kml']]);
        expect(wrapper.emitted('save')).toHaveLength(1);
    });

    it('shows retry controls when graph error exists and auto routing is enabled', async () => {
        const wrapper = mount(TrackEditorTopBar, {
            global: { stubs: { teleport: true, RouterLink: true } },
            props: {
                routingMode: 'auto',
                graphError: 'Failed to load graph',
                totalPoints: 2,
            },
        });

        expect(wrapper.find('[data-testid="top-bar-status"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="top-bar-reload-graph"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="top-bar-switch-to-manual"]').exists()).toBe(true);

        await wrapper.find('[data-testid="top-bar-reload-graph"]').trigger('click');
        await wrapper.find('[data-testid="top-bar-switch-to-manual"]').trigger('click');

        expect(wrapper.emitted('reloadGraph')).toHaveLength(1);
        expect(wrapper.emitted('switchToManual')).toHaveLength(1);
    });
    it('does not show routing error status for an empty manual track', () => {
        const wrapper = mount(TrackEditorTopBar, {
            global: { stubs: { teleport: true, RouterLink: true } },
            props: {
                trackName: '',
                totalPoints: 0,
                totalDistanceKm: 0,
                estimatedTimeMinutes: 0,
                routingMode: 'manual',
                graphError: 'Route unavailable',
            },
        });

        expect(wrapper.text()).not.toContain('Route unavailable');
        expect(wrapper.find('.top-bar-status').exists()).toBe(false);
    });
});
