import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import TrackCategoryPicker from '../TrackCategoryPicker.vue';

describe('Track categories', () => {
    it('preserves custom values while toggling supported categories', async () => {
        const wrapper = mount(TrackCategoryPicker, { props: { modelValue: ['Мой маршрут'] } });
        await wrapper.get('input[value="walking"]').setValue(true);
        expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([['Мой маршрут', 'walking']]);
    });
    it('offers only the fixed categories without custom creation controls', () => {
        const wrapper = mount(TrackCategoryPicker, { props: { modelValue: [] } });
        expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(6);
        expect(wrapper.find('input[type="text"]').exists()).toBe(false);
        expect(wrapper.find('[data-testid="add-category"]').exists()).toBe(false);
    });
    it('allows removing the last supported category', async () => {
        const wrapper = mount(TrackCategoryPicker, { props: { modelValue: ['walking'] } });
        await wrapper.get('input[value="walking"]').setValue(false);
        expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([[]]);
    });
});

it('uses the shared chip treatment for selection and read-only tags', () => {
    const picker = mount(TrackCategoryPicker, {props:{modelValue:['hiking']}});
    expect(picker.findAll('.track-tag-option')).toHaveLength(6);
    const view = mount(TrackCategoryPicker, {props:{modelValue:['hiking'],readonly:true}});
    expect(view.get('.track-tag').text()).toBe('Hiking');
    expect(view.find('input').exists()).toBe(false);
});

it('keeps existing non-selectable categories visible with consistent names while editing', () => {
    const view = mount(TrackCategoryPicker, {props:{modelValue:['mtb','My route','walking'],readonly:true}});
    expect(view.findAll('.track-tag').map(tag => tag.text())).toEqual(['MTB','My route','Walking']);
    const edit = mount(TrackCategoryPicker, {props:{modelValue:['mtb','My route','walking']}});
    expect(edit.text()).toContain('Kept on this track: MTB, My route');
    expect(edit.findAll('input[type="checkbox"]')).toHaveLength(6);
});
