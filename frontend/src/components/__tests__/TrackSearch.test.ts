import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { nextTick } from 'vue';
import TrackSearch from '../TrackSearch.vue';

describe('TrackSearch modal isolation', () => {
    it('makes background inert only while open and restores it on unmount', async () => {
        const background = document.createElement('button');
        const container = document.createElement('div');
        document.body.append(background, container);
        const wrapper = mount(TrackSearch, { attachTo: container, global: { plugins: [createPinia()] } });
        try {
            await wrapper.setProps({ isVisible: true });
            await nextTick();
            expect(background.hasAttribute('inert')).toBe(true);
            expect(wrapper.get('[role="dialog"]').element.closest('[inert]')).toBeNull();
            await wrapper.setProps({ isVisible: false });
            expect(background.hasAttribute('inert')).toBe(false);
            await wrapper.setProps({ isVisible: true });
            await nextTick();
            wrapper.unmount();
            expect(background.hasAttribute('inert')).toBe(false);
        } finally {
            wrapper.unmount();
            background.remove();
            container.remove();
        }
    });
});


vi.mock('../../http-instance', () => ({ http: vi.fn() }));
import { http } from '../../http-instance';

const mockHttp = vi.mocked(http);
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });

async function openSearch() {
    const wrapper = mount(TrackSearch, { global: { plugins: [createPinia()] } });
    await wrapper.setProps({ isVisible: true });
    return wrapper;
}

describe('TrackSearch recovery and query identity', () => {
    it('distinguishes a failed search from empty success and retries the Cyrillic query', async () => {
        vi.useFakeTimers();
        mockHttp.mockResolvedValueOnce(new Response('{}', { status: 503 }));
        mockHttp.mockResolvedValueOnce(new Response(JSON.stringify([{id:'forest',name:'Лесной маршрут'}])));
        mockHttp.mockResolvedValueOnce(new Response('[]'));
        const wrapper = await openSearch();
        try {
            await wrapper.get('input').setValue('Лес');
            await vi.advanceTimersByTimeAsync(300);
            await flushPromises();
            expect(wrapper.text()).toContain('Could not search tracks');
            expect(wrapper.text()).not.toContain('No tracks match');
            await wrapper.get('button[aria-label="Retry search"]').trigger('click');
            await flushPromises();
            expect(wrapper.text()).toContain('Лесной маршрут');
            expect(mockHttp.mock.calls[1][0]).toContain(encodeURIComponent('Лес'));
            await wrapper.get('input').setValue('Пусто');
            await vi.advanceTimersByTimeAsync(300);
            await flushPromises();
            expect(wrapper.text()).toContain('No tracks match "Пусто"');
            expect(wrapper.text()).not.toContain('Could not search tracks');
        } finally { wrapper.unmount(); }
    });

    it('distinguishes missing distance from a short or zero-length route', async () => {
        vi.useFakeTimers();
        const results = [undefined, 0, 0.15, 8.5].map((length_km, id) => ({ id: String(id), name: 'Forest', length_km }));
        mockHttp.mockResolvedValueOnce(new Response(JSON.stringify(results)));
        const wrapper = await openSearch();
        try {
            await wrapper.get('input').setValue('Forest');
            await vi.advanceTimersByTimeAsync(300);
            await flushPromises();
            const lengths = wrapper.findAll('.track-length').map(el => el.text());
            expect(lengths).toEqual(['0 m', '150 m', '8.5 km']);
        } finally { wrapper.unmount(); }
    });

    it('ignores a previous response after the query changes or is cleared', async () => {
        vi.useFakeTimers();
        let resolveOld!: (response: Response) => void;
        mockHttp.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
        mockHttp.mockResolvedValueOnce(new Response(JSON.stringify([{id:'new',name:'Новый маршрут'}])));
        const wrapper = await openSearch();
        try {
            await wrapper.get('input').setValue('Лес');
            await vi.advanceTimersByTimeAsync(300);
            await wrapper.get('input').setValue('Новый');
            await vi.advanceTimersByTimeAsync(300);
            await flushPromises();
            resolveOld(new Response(JSON.stringify([{id:'old',name:'Устаревший лес'}])));
            await flushPromises();
            expect(wrapper.text()).toContain('Новый маршрут');
            expect(wrapper.text()).not.toContain('Устаревший лес');
            expect(wrapper.get('input').element.value).toBe('Новый');
            await wrapper.get('[aria-label="Clear search query"]').trigger('click');
            expect(wrapper.get('input').element.value).toBe('');
            await wrapper.get('button[aria-keyshortcuts="Escape"]').trigger('click');
            expect(wrapper.emitted('close')).toHaveLength(1);
        } finally { wrapper.unmount(); }
    });
});

it('leaves navigation and selection to the input method while composing a query', async () => {
    vi.useFakeTimers();
    mockHttp.mockResolvedValueOnce(Response.json([{id:'one'}, {id:'two'}]));
    const wrapper = await openSearch();
    try {
        const input = wrapper.get('input');
        await input.setValue('ridge');
        await vi.advanceTimersByTimeAsync(300);
        await flushPromises();
        for (const key of ['ArrowDown','Enter','Escape']) {
            const event = new KeyboardEvent('keydown', { key, bubbles:true, cancelable:true, isComposing:true });
            input.element.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(false);
        }
        expect(wrapper.emitted('track-selected')).toBeUndefined();
        expect(wrapper.emitted('close')).toBeUndefined();
        await input.trigger('keydown', {key:'Enter'});
        expect(wrapper.emitted('track-selected')?.[0]).toEqual([{id:'one'}]);
    } finally { wrapper.unmount(); }
});
