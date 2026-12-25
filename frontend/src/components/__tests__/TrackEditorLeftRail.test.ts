import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import TrackEditorLeftRail from '../editor/TrackEditorLeftRail.vue';

describe('Editor tools', () => {
    it('lets the user switch routing, activity and secondary tools without leaving the map', async () => {
        const wrapper = mount(TrackEditorLeftRail, {props:{mode:'edit', routingMode:'auto', routingProfile:'hiking'}});
        const tool = wrapper.get('select[aria-label="Drawing tool"]');
        expect((tool.element as HTMLSelectElement).value).toBe('routing');
        await tool.setValue('straight');
        await tool.setValue('trace');
        await tool.setValue('fragment');
        await wrapper.get('[data-testid="top-bar-routing-profile"]').setValue('cycling');
        await wrapper.get('[data-testid="left-rail-poi-toggle"]').trigger('click');
        await wrapper.get('[data-testid="route-points"]').trigger('click');
        expect(wrapper.emitted('setTool')).toEqual([['straight'],['trace'],['fragment']]);
        expect(wrapper.emitted('setRoutingProfile')).toEqual([['cycling']]);
        expect(wrapper.emitted('togglePoiMode')).toHaveLength(1);
        expect(wrapper.emitted('openPanel')).toEqual([['route']]);
    });
});
