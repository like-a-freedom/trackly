import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import TrackEditorInspectorSegments from '../editor/TrackEditorInspectorSegments.vue';

describe('TrackEditorInspectorSegments', () => {
    it('distinguishes the geometry count from editable anchors and labels actions without hover', () => {
        const wrapper = mount(TrackEditorInspectorSegments, {
            props: {
                segmentStats: [
                    { index: 0, name: 'Ridge', displayName: 'Ridge', pointCount: 7, distanceKm: 3.15, color: '#1976d2' },
                    { index: 1, name: '', displayName: 'Day 2', pointCount: 1, distanceKm: 0, color: '#d32f2f' },
                ],
            },
        });
        const rows = wrapper.findAll('[data-testid="segment-item"]');
        expect(rows[0].text()).toContain('7 geometry points');
        expect(rows[1].text()).toContain('1 geometry point ·');
        expect(rows[0].get('button[aria-pressed]').get('.sr-only').text()).toContain('Ridge');
        expect(wrapper.find('h3').exists()).toBe(false);
        expect(wrapper.get('[data-testid="add-segment-btn"]').text()).toBe('New segment');
        expect(rows[0].get('[data-testid="join-segment-btn"]').text()).toBe('Merge with next');
        expect(rows[0].get('[data-testid="new-track-from-segment-btn"]').text()).toBe('New track');
        expect(rows[1].get('[aria-label="Reverse segment"]').attributes('disabled')).toBeDefined();
        expect(rows[1].get('[data-testid="new-track-from-segment-btn"]').attributes('disabled')).toBeDefined();
        expect(rows[1].text()).toContain('Add 1 more point');
    });

    it('renders segment list and emits primary segment actions', async () => {
        const wrapper = mount(TrackEditorInspectorSegments, {
            props: {
                segmentStats: [
                    {
                        index: 0,
                        name: 'Day 1',
                        displayName: 'Day 1',
                        pointCount: 12,
                        distanceKm: 3.5,
                        color: '#1976D2',
                    },
                    {
                        index: 1,
                        name: 'Day 2',
                        displayName: 'Day 2',
                        pointCount: 9,
                        distanceKm: 2.25,
                        color: '#D32F2F',
                    },
                ],
                activeSegmentIndex: 1,
                highlightedSegmentIndex: 0,
            },
        });

        expect(wrapper.findAll('[data-testid="segment-item"]')).toHaveLength(2);
        expect(wrapper.findAll('[data-testid="segment-item"]')[0].classes()).toContain('highlighted');
        expect(wrapper.findAll('[data-testid="segment-item"]')[1].classes()).toContain('active');

        await wrapper.find('[data-testid="add-segment-btn"]').trigger('click');
        await wrapper.findAll('[data-testid="segment-item"]')[0].trigger('click');
        await wrapper.findAll('.segment-name-input')[0].setValue('Updated day');
        await wrapper.findAll('.segment-color-input')[0].setValue('#ffffff');
        await wrapper.find('[data-testid="join-segment-btn"]').trigger('click');
        await wrapper.findAll('[data-testid="new-track-from-segment-btn"]')[0].trigger('click');

        expect(wrapper.emitted('addSegment')).toHaveLength(1);
        expect(wrapper.emitted('setActiveSegment')).toEqual([[0]]);
        expect(wrapper.emitted('updateSegmentName')).toEqual([[0, 'Updated day']]);
        expect(wrapper.emitted('updateSegmentColor')).toEqual([[0, '#ffffff']]);
        expect(wrapper.emitted('joinSegments')).toEqual([[0, 1]]);
        expect(wrapper.emitted('newTrackFromSegment')).toEqual([[0]]);
    });
});
