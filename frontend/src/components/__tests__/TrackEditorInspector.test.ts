// @ts-nocheck - Test mocks don't need full type fidelity
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import TrackEditorInspector from '../editor/TrackEditorInspector.vue';

import TrackEditorActionsCard from '../editor/TrackEditorActionsCard.vue';
import TrackEditorProfile from '../editor/TrackEditorProfile.vue';

describe('TrackEditorInspector', () => {
    it.each([0,1,2])('offers only applicable route actions and measurements with %i points', count => {
        const tools = mount(TrackEditorActionsCard, { props: { totalPoints: count } });
        const profile = mount(TrackEditorProfile, { props: {
            expanded: false, coordinateData: [[51,30],[51,31]].slice(0,count),
            totalDistanceKm: count === 2 ? 70 : 0,
        } });
        for (const id of ['duplicate-track-btn','reverse-track-btn','loop-btn']) {
            expect(tools.find('[data-testid="'+id+'"]').exists()).toBe(count === 2);
        }
        expect(profile.find('[data-testid="editor-profile-toggle"]').exists()).toBe(count === 2);
        expect(profile.find('dl').exists()).toBe(count === 2);
        expect(profile.find('[role="slider"]').exists()).toBe(false);
        if (count < 2) expect(profile.text()).toContain(count ? 'Add one more' : 'Add two route points');
    });

    it('omits Duplicate for unsaved changes while keeping local tools available', () => {
        const tools = mount(TrackEditorActionsCard, {props:{totalPoints:5,canDuplicate:false}});
        expect(tools.find('[data-testid="duplicate-track-btn"]').exists()).toBe(false);
        expect(tools.find('[data-testid="reverse-track-btn"]').exists()).toBe(true);
    });

    it('stays context-driven and keeps poi tools reachable', async () => {
        const wrapper = mount(TrackEditorInspector, {
            props: {
                editorMode: 'fragment',
                poiMode: true,
                segmentStats: [
                    {
                        displayName: 'Day 1',
                        pointCount: 12,
                        distanceKm: 4.2,
                    },
                ],
                activeSegmentIndex: 0,
                fragmentInfo: {
                    segIndex: 0,
                    points: 3,
                    complete: true,
                },
                pois: [
                    {
                        name: 'Spring',
                        description: 'Fresh water',
                    },
                ],
            },
        });

        expect(wrapper.find('[data-testid="track-editor-inspector"]').exists()).toBe(true);
        expect(wrapper.text()).toContain('Fragment selection');
        expect(wrapper.text()).toContain('POI mode is active');
        expect(wrapper.text()).toContain('Day 1');
        expect(wrapper.find('[data-testid="poi-section"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="track-name-input"]').exists()).toBe(false);
        expect(wrapper.find('[data-testid="track-summary"]').exists()).toBe(false);

        await wrapper.find('[data-testid="poi-delete-btn"]').trigger('click');
        expect(wrapper.emitted('deletePoi')).toEqual([[0]]);
    });

    it('drops duplicate quick-help copy when the track is still empty', () => {
        const wrapper = mount(TrackEditorInspector, {
            props: {
                editorMode: 'edit',
                totalPoints: 0,
                segmentStats: [],
                pois: [],
            },
        });

        expect(wrapper.text()).not.toContain('Quick help');
        expect(wrapper.text()).not.toContain('Click the map to place points and use the bottom deck');
    });
});
