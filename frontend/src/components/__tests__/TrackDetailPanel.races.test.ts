import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { h, KeepAlive, nextTick, ref } from 'vue';
import { events } from '../../events';
import TrackDetailPanel from '../TrackDetailPanel.vue';

const state = vi.hoisted(() => ({ http: vi.fn(), confirm: vi.fn(), categories: vi.fn() }));
vi.mock('../../http-instance', () => ({ http: state.http }));
vi.mock('../../composables/useConfirm', () => ({ useConfirm: () => ({ showConfirm: state.confirm }) }));
vi.mock('../../composables/useTracks', () => ({ useTracks: () => ({ updateTrackCategories: state.categories }) }));
vi.mock('../../composables/useElevationEnrichment', () => ({
    useElevationEnrichment: () => ({
        enrichingElevation: ref(false),
        isPollingForElevation: ref(false),
        stopElevationPolling: vi.fn(),
    }),
}));
vi.mock('vue-router', () => ({
    useRoute: () => ({ path: '/track/A' }),
    useRouter: () => ({ push: vi.fn() }),
    onBeforeRouteLeave: vi.fn(),
    onBeforeRouteUpdate: vi.fn(),
}));
vi.mock('../ElevationChart.vue', () => ({ default: { template: '<div />' } }));
const detail = (id = 'A') => ({ id, name: id, description: id, length_km: 1, is_owner: true, categories: ['bike'] });
function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}
let wrapper: VueWrapper;
function create(stubs = {}) {
    wrapper = mount(TrackDetailPanel, {
        props: { track: detail(), isOwner: true, sessionId: 'session' },
        global: {
            stubs: {
                Multiselect: true,
                ElevationPanel: true,
                StatisticsPanel: true,
                TrackInfoPanel: true,
                CategoriesPanel: true,
                ...stubs,
            },
        },
    });
    return wrapper.vm as unknown as {
        startEditName: () => void;
        saveName: () => Promise<void>;
        saveDescription: () => Promise<void>;
        confirmDelete: () => Promise<void>;
        handleClose: () => void;
        exportTrack: () => Promise<void>;
        handleCategoriesUpdated: (values: string[]) => Promise<void>;
        editedName: string;
        editedDescription: string;
        savingName: boolean;
    };
}
beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
});
afterEach(() => {
    wrapper?.unmount();
    vi.clearAllTimers();
    vi.useRealTimers();
});

describe('track panel asynchronous actions', () => {
    it('warns on reload only while an inline edit is unsaved', async () => {
        create();
        const leave = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
        await wrapper.get('[aria-label="Edit description"]').trigger('click');
        const field = wrapper.get('textarea');
        expect(leave()).toBe(true);
        await field.setValue('Changed directions');
        expect(leave()).toBe(false);
        await field.trigger('keydown', { key: 'Escape' });
        expect(leave()).toBe(true);
    });

    it('explains an oversized description without sending or losing the text', async () => {
        create();
        await wrapper.get('[aria-label="Edit description"]').trigger('click');
        const text = 'я'.repeat(25001);
        const field = wrapper.get('textarea');
        await field.setValue(text);
        await field.trigger('keydown', { key: 'Enter', metaKey: true });
        expect(wrapper.text()).toContain('Shorten it by 1 character.');
        expect(state.http).not.toHaveBeenCalled();
        expect(field.element.value).toBe(text);
    });

    it('waits for the name request before emitting success and keeps API errors visible', async () => {
        const request = deferred<Response>();
        state.http.mockReturnValue(request.promise);
        const vm = create();
        vm.startEditName();
        vm.editedName = 'Saved A';
        const saving = vm.saveName();
        await flushPromises();
        expect(wrapper.emitted('name-updated')).toBeUndefined();
        expect(vm.savingName).toBe(true);
        await vi.advanceTimersByTimeAsync(500);
        request.resolve(new Response(null, { status: 403 }));
        await saving;
        await flushPromises();
        expect(wrapper.emitted('name-updated')).toBeUndefined();
        expect(wrapper.text()).toContain('not allowed');
    });
    it.each(['name', 'description'] as const)(
        'locks %s input and Escape while persistence is pending',
        async (field) => {
            const request = deferred<Response>();
            state.http.mockReturnValue(request.promise);
            create();
            await wrapper
                .get(`button[aria-label="${field === 'name' ? 'Edit track name' : 'Edit description'}"]`)
                .trigger('click');
            const selector =
                field === 'name' ? 'input[aria-label="Track name"]' : 'textarea[aria-label="Track description"]';
            const input = wrapper.get(selector);
            await input.setValue('Saved value');
            await input.trigger('keydown', field === 'name' ? { key: 'Enter' } : { key: 'Enter', ctrlKey: true });
            expect(input.attributes('readonly')).toBeDefined();
            await input.trigger('keydown', { key: 'Escape' });
            expect(wrapper.find(selector).exists()).toBe(true);
            request.resolve(new Response(null, { status: 403 }));
            await flushPromises();
            expect(input.attributes('readonly')).toBeUndefined();
            expect((input.element as HTMLInputElement).value).toBe('Saved value');
            await input.trigger('keydown', { key: 'Escape' });
            expect(wrapper.find(selector).exists()).toBe(false);
        },
    );
    it.each(['name', 'description'] as const)(
        'does not apply an old %s completion to the next track',
        async (field) => {
            const request = deferred<Response>();
            state.http.mockReturnValue(request.promise);
            const vm = create();
            if (field === 'name') vm.editedName = 'Saved A';
            else vm.editedDescription = 'Saved A';
            const saving = field === 'name' ? vm.saveName() : vm.saveDescription();
            await vi.advanceTimersByTimeAsync(500);
            const next = detail('B');
            await wrapper.setProps({ track: next });
            request.resolve(new Response(null, { status: 200 }));
            await saving;
            await flushPromises();
            expect(wrapper.emitted(field + '-updated')).toBeUndefined();
            expect(next[field]).toBe('B');
        },
    );
    it('does not apply old category persistence to the next track', async () => {
        const request = deferred<void>();
        state.categories.mockReturnValue(request.promise);
        const vm = create();
        const refresh = vi.fn();
        const off = events.on('track-categories-updated', refresh);
        const saving = vm.handleCategoriesUpdated(['run']);
        await wrapper.setProps({ track: detail('B') });
        request.resolve();
        await saving;
        expect(wrapper.emitted('categories-updated')).toBeUndefined();
        off();
        expect(refresh).toHaveBeenCalledWith({ trackId: 'A' });
    });
    it('resets save controls after leaving and returning to a cached panel', async () => {
        const request = deferred<Response>();
        state.http.mockReturnValue(request.promise);
        const shown = ref(true);
        wrapper = mount(
            {
                setup: () => () =>
                    h(KeepAlive, null, {
                        default: () =>
                            shown.value
                                ? h(TrackDetailPanel, { track: detail(), isOwner: true })
                                : h('div', 'Other screen'),
                    }),
            },
            {
                global: {
                    stubs: {
                        Multiselect: true,
                        ElevationPanel: true,
                        StatisticsPanel: true,
                        TrackInfoPanel: true,
                        CategoriesPanel: true,
                    },
                },
            },
        );
        const vm = wrapper.findComponent(TrackDetailPanel).vm as unknown as {
            editedName: string;
            saveName: () => Promise<void>;
            savingName: boolean;
        };
        vm.editedName = 'Saved A';
        const saving = vm.saveName();
        await nextTick();
        shown.value = false;
        await nextTick();
        shown.value = true;
        await nextTick();
        expect(vm.savingName).toBe(true);
        request.resolve(new Response(null, { status: 200 }));
        await saving;
        expect(vm.savingName).toBe(false);
    });
    it('applies a completed save to its own cached panel while another screen is active', async () => {
        const request = deferred<Response>();
        state.http.mockReturnValue(request.promise);
        const shown = ref(true);
        const original = detail();
        wrapper = mount(
            {
                setup: () => () =>
                    h(KeepAlive, null, {
                        default: () =>
                            shown.value
                                ? h(TrackDetailPanel, { track: original, isOwner: true })
                                : h('div', 'Other screen'),
                    }),
            },
            {
                global: {
                    stubs: {
                        Multiselect: true,
                        ElevationPanel: true,
                        StatisticsPanel: true,
                        TrackInfoPanel: true,
                        CategoriesPanel: true,
                    },
                },
            },
        );
        const vm = wrapper.findComponent(TrackDetailPanel).vm as unknown as {
            startEditName: () => void;
            editedName: string;
            saveName: () => Promise<void>;
        };
        vm.startEditName();
        vm.editedName = 'Saved A';
        const saving = vm.saveName();
        shown.value = false;
        await nextTick();
        request.resolve(new Response(null, { status: 200 }));
        await saving;
        shown.value = true;
        await nextTick();
        expect(wrapper.get('.track-title-text').text()).toBe('Saved A');
    });
    it('does not delete another track if navigation occurs while confirmation is open', async () => {
        const confirmation = deferred<boolean>();
        state.confirm.mockReturnValue(confirmation.promise);
        state.http.mockResolvedValue(new Response(null, { status: 204 }));
        const vm = create();
        const deleting = vm.confirmDelete();
        await wrapper.setProps({ track: detail('B') });
        confirmation.resolve(true);
        await deleting;
        expect(state.http).not.toHaveBeenCalled();
        expect(wrapper.emitted('close')).toBeUndefined();
    });
    it('does not close the next track when the previous close animation finishes', async () => {
        const vm = create();
        vm.handleClose();
        await wrapper.setProps({ track: detail('B') });
        await vi.advanceTimersByTimeAsync(350);
        expect(wrapper.emitted('close')).toBeUndefined();
    });
    it('keeps unsaved category choices when the same track is refreshed', async () => {
        create({ CategoriesPanel: false });
        await wrapper.get('button[aria-label="Edit categories"]').trigger('click');
        await wrapper.get('input[value="walking"]').setValue(true);
        await wrapper.setProps({ track: { ...detail(), description: 'Updated' } });
        expect((wrapper.get('input[value="walking"]').element as HTMLInputElement).checked).toBe(true);
        expect(wrapper.get('[data-testid="save-categories"]').attributes('disabled')).toBeUndefined();
    });

    it('resets the category editor when the track identity changes during a save', async () => {
        const request = deferred<void>();
        state.categories.mockReturnValue(request.promise);
        create({ CategoriesPanel: false });
        await wrapper.get('button[aria-label="Edit categories"]').trigger('click');
        await wrapper.get('input[value="walking"]').setValue(true);
        await wrapper.get('[data-testid="save-categories"]').trigger('click');
        await wrapper.setProps({ track: { ...detail('B'), categories: ['running'] } });
        expect(wrapper.find('button[aria-label="Edit categories"]').exists()).toBe(true);
        request.resolve();
        await flushPromises();
        expect(wrapper.findAll('.track-tag').map((tag) => tag.text())).toEqual(['Running']);
    });
    it('does not label the original exported track with the next track name', async () => {
        const request = deferred<Response>();
        state.http.mockReturnValue(request.promise);
        const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:download');
        const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        const createElement = vi.spyOn(document, 'createElement');
        try {
            const vm = create();
            const exporting = vm.exportTrack();
            await wrapper.setProps({ track: detail('B') });
            request.resolve(new Response('<gpx/>', { status: 200 }));
            await exporting;
            const anchors = createElement.mock.results
                .map((result) => result.value as HTMLAnchorElement)
                .filter((element) => element?.tagName === 'A');
            expect(anchors.at(-1)?.download).toBe('A.gpx');
        } finally {
            createUrl.mockRestore();
            revokeUrl.mockRestore();
            createElement.mockRestore();
        }
    });
});
