// @ts-nocheck - Complex types
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import TrackEditorInspectorOverview from '../editor/TrackEditorInspectorOverview.vue';

describe('TrackEditorInspectorOverview', () => {
    it('explains an oversized UTF-8 name beside its field and clears after correction', async () => {
        const wrapper = mount(TrackEditorInspectorOverview, { props: { trackName: 'я'.repeat(129) } });
        const input = wrapper.get('[data-testid="track-name-input"]');
        expect(input.attributes('aria-invalid')).toBe('true');
        expect(wrapper.text()).not.toContain('129 / 255');
        expect(wrapper.get('#track-name-error').text()).toContain('Shorten');
        expect(input.attributes('aria-describedby')).toBe('track-name-error');
        await wrapper.setProps({ trackName: 'я'.repeat(128) });
        expect(wrapper.find('#track-name-error').exists()).toBe(false);
        expect(input.attributes('aria-invalid')).toBeUndefined();
        await wrapper.setProps({ trackName: 'a'.repeat(255) });
        expect(wrapper.find('#track-name-error').exists()).toBe(false);
    });
    it('renders context banners and metadata controls and emits updates', async () => {
        const wrapper = mount(TrackEditorInspectorOverview, {
            props: {
                showDraftBanner: true,
                error: 'Something went wrong',
                totalPoints: 1,
                trackName: 'Morning walk',
                trackDescription: 'Easy route',
                trackCategories: ['hiking'],
            },
        });

        expect(wrapper.find('[data-testid="draft-banner"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="error-banner"]').text()).toContain('Something went wrong');
        expect(wrapper.find('[data-testid="editor-tips"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="track-name-input"]').element.value).toBe('Morning walk');
        expect(wrapper.find('[data-testid="track-desc-input"]').element.value).toBe('Easy route');
        expect(wrapper.find('[data-testid="category-input-hiking"]').element.checked).toBe(true);

        await wrapper.find('[data-testid="track-name-input"]').setValue('Updated track');
        await wrapper.find('[data-testid="track-desc-input"]').setValue('Updated description');
        await wrapper.find('[data-testid="category-input-cycling"]').setValue(true);
        await wrapper.find('[data-testid="overview-restore-draft"]').trigger('click');
        await wrapper.find('[data-testid="overview-delete-draft"]').trigger('click');

        expect(wrapper.emitted('update:trackName')).toEqual([['Updated track']]);
        expect(wrapper.emitted('update:trackDescription')).toEqual([['Updated description']]);
        expect(wrapper.emitted('update:trackCategories')).toEqual([[['hiking', 'cycling']]]);
        expect(wrapper.emitted('restoreDraft')).toHaveLength(1);
        expect(wrapper.emitted('deleteDraft')).toHaveLength(1);
    });
});
