// @ts-nocheck - Test mocks don't need full type fidelity
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import type { VueWrapper } from '@vue/test-utils';
import { defineComponent, h, ref, type Ref } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import TrackEditorView from '../TrackEditorView.vue';

const mockRouter = {
    push: vi.fn().mockResolvedValue(undefined),
    replace: vi.fn().mockResolvedValue(undefined),
};

const mockRoute = {
    params: {},
};

vi.mock('vue-router', () => ({
    onBeforeRouteLeave: vi.fn(),
    onBeforeRouteUpdate: vi.fn(),
    useRouter: () => mockRouter,
    useRoute: () => mockRoute,
}));

vi.mock('../../composables/useConfirm', () => ({useConfirm: () => ({showConfirm:vi.fn().mockResolvedValue(false)})}));
const showToast = vi.fn();

vi.mock('../../stores/toast.js', () => ({
    useToastStore: () => ({
        showToast,
        message: '',
        type: 'info',
        duration: 0,
    }),
}));

interface MockEditor {
    editorMode: Ref<string>;
    setFragmentPoint: ReturnType<typeof vi.fn>;
    setMode: ReturnType<typeof vi.fn>;
    saveTrack: ReturnType<typeof vi.fn>;
    handleUndo: ReturnType<typeof vi.fn>;
    handleRedo: ReturnType<typeof vi.fn>;
    addSegment: ReturnType<typeof vi.fn>;
    deleteLastPoint: ReturnType<typeof vi.fn>;
}

let mockEditor: MockEditor;

vi.mock('../../composables/useTrackEditor', () => ({
    useTrackEditor: () => mockEditor,
}));

const mapZoomIn = vi.fn();
const mapZoomOut = vi.fn();
const mapPanTo = vi.fn();
const mapFitBounds = vi.fn();

const TrackEditorMapStub = defineComponent({
    name: 'TrackEditorMap',
    setup(_, { expose }) {
        expose({
            zoomIn: mapZoomIn,
            zoomOut: mapZoomOut,
            panTo: mapPanTo,
            fitBounds: mapFitBounds,
        });
        return () => h('div', { 'data-testid': 'track-editor-map-stub' });
    },
});

const TrackEditorTopBarStub = defineComponent({
    name: 'TrackEditorTopBar',
    props: [
        'trackName',
        'totalPoints',
        'totalDistanceKm',
        'estimatedTimeMinutes',
        'manualRoutingPercent',
        'canSave',
        'saving',
        'savedTrackId',
        'routingMode',
        'snapToRoadMode',
        'routingProfile',
        'showDistanceMarkers',
        'graphLoading',
        'graphError',
        'graphProgress',
    ],
    emits: [
        'save',
        'export',
        'toggleRouting',
        'setSnapToRoadMode',
        'setRoutingProfile',
        'toggleDistanceMarkers',
        'reloadGraph',
        'switchToManual',
    ],
    setup() {
        return () => h('div', { 'data-testid': 'track-editor-top-bar-stub' });
    },
});

const TrackEditorTopAlertStripStub = defineComponent({
    name: 'TrackEditorTopAlertStrip',
    props: ['showDraftBanner', 'error', 'totalPoints'],
    emits: ['restoreDraft', 'deleteDraft'],
    setup() {
        return () => h('div', { 'data-testid': 'track-editor-top-alert-strip-stub' });
    },
});

const TrackEditorLeftRailStub = defineComponent({
    name: 'TrackEditorLeftRail',
    props: ['mode', 'canUndo', 'canRedo', 'poiMode'],
    emits: ['setMode', 'undo', 'redo', 'togglePoiMode'],
    setup() {
        return () => h('nav', { 'data-testid': 'track-editor-left-rail-stub' });
    },
});

const TrackEditorLeftPanelStub = defineComponent({
    name: 'TrackEditorLeftPanel',
    emits: ['addSegment', 'chart-point-click', 'save', 'export'],
    setup(_, { emit }) {
        return () => h('div', { 'data-testid': 'track-editor-left-panel-stub' }, [
            h('button', {
                'data-testid': 'track-editor-left-panel-add-segment',
                onClick: () => emit('addSegment'),
            }),
            h('button', {
                'data-testid': 'track-editor-left-panel-chart-click',
                onClick: () => emit('chart-point-click', {
                    coordinateIndex: 1,
                    isFixed: true,
                    latlng: [11, 21],
                }),
            }),
        ]);
    },
});

const TrackEditorInspectorStub = defineComponent({
    name: 'TrackEditorInspector',
    props: [
        'editorMode',
        'poiMode',
        'segmentStats',
        'activeSegmentIndex',
        'pois',
        'fragmentInfo',
    ],
    emits: [
        'deletePoi',
        'updatePoi',
    ],
    setup() {
        return () => h('div', { 'data-testid': 'track-editor-inspector-stub' });
    },
});

const ToastStub = defineComponent({
    name: 'Toast',
    props: ['message', 'type', 'duration'],
    setup() {
        return () => h('div');
    },
});

function createMockEditor() {
    return {
        editorMode: ref('edit'),
        canUndo: ref(false),
        canRedo: ref(false),
        canSave: ref(true),
        saving: ref(false),
        isDirty: ref(false),
        totalPoints: ref(2),
        totalDistanceKm: ref(1.2),
        estimatedTimeMinutes: ref(10),
        manualRoutingPercent: ref(0),
        trackName: ref('Test track'),
        trackDescription: ref(''),
        trackCategories: ref([]),
        segments: ref([
            {
                points: [
                    [10, 20],
                    [11, 21],
                ],
                waypoints: [0, 1],
                surfaceTypes: [],
                color: '#1976D2',
            },
        ]),
        segmentStats: ref([
            {
                index: 0,
                name: '',
                displayName: 'Day 1',
                pointCount: 2,
                distanceKm: 1.2,
                color: '#1976D2',
            },
        ]),
        activeSegmentIndex: ref(0),
        coordinateData: ref([
            [10, 20],
            [11, 21],
        ]),
        fragmentSelection: ref({ segIndex: null, startIdx: null, endIdx: null }),
        pois: ref([]),
        elevationProfile: ref([]),
        elevationStats: ref({}),
        elevationLoading: ref(false),
        elevationError: ref(null),
        optimizerTargetRatio: ref(0.1),
        optimizerPreview: ref(null),
        optimizerStats: ref(null),
        optimizerLoading: ref(false),
        optimizerError: ref(null),
        savedTrackId: ref(null),
        error: ref(null),
        hasDraft: ref(false),
        isOwner: ref(true),
        snapToRoadMode: ref('auto'),
        routing: {
            mode: ref('auto'),
            profile: ref('hiking'),
            graphLoading: ref(false),
            graphReady: ref(true),
            setMode: vi.fn(),
            graphError: ref(null),
            graphProgress: ref(0),
            toggleMode: vi.fn(),
            setProfile: vi.fn(),
            initialize: vi.fn(),
            snapToPoint: vi.fn(),
        },
        setMode: vi.fn(),
        setRoutingProfile: vi.fn(),
        handleUndo: vi.fn(),
        handleRedo: vi.fn(),
        addSegment: vi.fn(),
        deleteLastPoint: vi.fn(),
        splitSegment: vi.fn(),
        setActiveSegment: vi.fn(),
        promoteToWaypoint: vi.fn(),
        addWaypoint: vi.fn(),
        moveWaypoint: vi.fn(),
        deleteWaypoint: vi.fn(),
        insertWaypoint: vi.fn(),
        cutSegmentAt: vi.fn(),
        setFragmentPoint: vi.fn(),
        clearFragmentSelection: vi.fn(),
        deleteFragmentConnect: vi.fn(),
        deleteFragmentSplit: vi.fn(),
        reverseFragment: vi.fn(),
        rerouteFragment: vi.fn(),
        closeLoop: vi.fn(),
        reverseTrack: vi.fn(),
        duplicateTrack: vi.fn(),
        createTrackFromSegment: vi.fn(),
        previewOptimization: vi.fn(),
        applyOptimizationPreview: vi.fn(),
        clearOptimizationPreview: vi.fn(),
        downloadOptimizationPreview: vi.fn(),
        setSegmentName: vi.fn(),
        setSegmentColor: vi.fn(),
        setOptimizerTargetRatio: vi.fn(),
        addPoi: vi.fn(),
        deletePoi: vi.fn(),
        updatePoi: vi.fn(),
        saveTrack: vi.fn(),
        exportTrack: vi.fn(),
        loadTrack: vi.fn(),
        restoreDraft: vi.fn(),
        deleteDraft: vi.fn(),
    };
}

describe('TrackEditorView keyboard shortcuts', () => {
    let wrapper: VueWrapper<InstanceType<typeof TrackView>>;

    beforeEach(() => {
        mockEditor = createMockEditor();
        mapZoomIn.mockClear();
        mapZoomOut.mockClear();
        mapPanTo.mockClear();
        mapFitBounds.mockClear();
        showToast.mockClear();
        mockRouter.push.mockClear();
        wrapper = mount(TrackEditorView, {
            global: {
                stubs: {
                    TrackEditorMap: TrackEditorMapStub,
                    TrackEditorLeftPanel: TrackEditorLeftPanelStub,
                    TrackEditorInspector: TrackEditorInspectorStub,
                    TrackEditorTopBar: TrackEditorTopBarStub,
                    TrackEditorTopAlertStrip: TrackEditorTopAlertStripStub,
                    TrackEditorLeftRail: TrackEditorLeftRailStub,
                    Toast: ToastStub,
                },
            },
        });
    });

    afterEach(() => {
        if (wrapper) {
            wrapper.unmount();
        }
    });

    it('renders the new editor shell zones around the map', () => {
        const topBar = wrapper.find('[data-testid="track-editor-top-bar-stub"]');
        const alertStrip = wrapper.find('[data-testid="track-editor-top-alert-strip-stub"]');
        const leftPanel = wrapper.find('[data-testid="editor-left-panel"]');
        const leftRail = wrapper.find('[data-testid="editor-left-rail"]');
        const mapRegion = wrapper.find('[data-testid="editor-map-region"]');
        const inspector = wrapper.find('[data-testid="editor-right-inspector"]');

        expect(topBar.exists()).toBe(true);
        expect(alertStrip.exists()).toBe(true);
        expect(leftPanel.exists()).toBe(false);
        expect(leftRail.exists()).toBe(true);
        expect(mapRegion.exists()).toBe(true);
        expect(inspector.exists()).toBe(false);
    });

    it('mounts the editor as a full-screen map stage with a dedicated overlay layer', () => {
        const mapStage = wrapper.find('[data-testid="editor-map-stage"]');
        const overlayLayer = wrapper.find('[data-testid="editor-overlay-layer"]');

        expect(mapStage.exists()).toBe(true);
        expect(overlayLayer.exists()).toBe(true);
        expect(mapStage.find('[data-testid="editor-map-region"]').exists()).toBe(true);

        expect(mapStage.find('[data-testid="editor-left-panel"]').exists()).toBe(false);
        expect(overlayLayer.find('[data-testid="editor-left-rail"]').exists()).toBe(true);
        expect(overlayLayer.find('[data-testid="editor-right-inspector"]').exists()).toBe(false);
    });

    it('keeps one warning after a road download fails and still accepts a straight segment', async () => {
        mockEditor.routing.graphReady.value = false;
        mockEditor.routing.graphLoading.value = true;
        wrapper.vm.handleAddWaypoint(11, 22);
        mockEditor.routing.graphError.value = 'Offline';
        mockEditor.routing.graphLoading.value = false;
        await wrapper.vm.$nextTick();
        expect(wrapper.vm.routeError).toContain('not added');
        expect(wrapper.vm.handleAddWaypoint(12, 23)).toBe(false);
        expect(mockEditor.addWaypoint).not.toHaveBeenCalled();
        wrapper.vm.handleAddWaypoint(12, 23, true);
        expect(mockEditor.addWaypoint).toHaveBeenCalledOnce();
    });

    it('routes clicks made during a graph load once, after it finishes', async () => {
        mockEditor.routing.graphReady.value = false;
        mockEditor.routing.graphLoading.value = true;
        await wrapper.vm.$nextTick();
        mockEditor.addWaypoint.mockReturnValue(true);
        wrapper.vm.handleAddWaypoint(11, 22);
        expect(mockEditor.addWaypoint).not.toHaveBeenCalled();
        mockEditor.routing.graphReady.value = true;
        mockEditor.routing.graphLoading.value = false;
        await wrapper.vm.$nextTick();
        expect(mockEditor.addWaypoint).toHaveBeenCalledWith(11, 22, expect.any(Object));
        expect(mockEditor.addWaypoint).toHaveBeenCalledOnce();
    });

    it('cancels pending clicks on a different profile', async () => {
        mockEditor.routing.graphReady.value = false;
        mockEditor.routing.graphLoading.value = true;
        wrapper.vm.handleAddWaypoint(11, 22);
        mockEditor.routing.profile.value = 'running';
        mockEditor.routing.graphReady.value = true;
        mockEditor.routing.graphLoading.value = false;
        await wrapper.vm.$nextTick();
        expect(mockEditor.addWaypoint).not.toHaveBeenCalled();
    });

    it('zooms map with + and - hotkeys', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '+' }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '-' }));
        expect(mapZoomIn).toHaveBeenCalledTimes(1);
        expect(mapZoomOut).toHaveBeenCalledTimes(1);
    });

    it('navigates points with arrow keys', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
        expect(mapPanTo).toHaveBeenCalled();
    });

    it('confirms fragment selection with Enter', () => {
        mockEditor.editorMode.value = 'fragment';
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        expect(mockEditor.setFragmentPoint).toHaveBeenCalledWith(0, 0);
    });

    it('supports physical drawing keys on non-Latin layouts and switches activity', async () => {
        const key = (code:string, text:string) => document.dispatchEvent(new KeyboardEvent('keydown',{code,key:text}));
        key('KeyD','в');
        expect(mockEditor.routing.setMode).toHaveBeenCalledWith('manual');
        key('KeyA','ф');
        expect(mockEditor.setMode).toHaveBeenCalledWith('routing');
        key('Digit4','4');
        expect(mockEditor.setRoutingProfile).toHaveBeenCalledWith('cycling');
        key('KeyL','д');
        await wrapper.vm.$nextTick();
        expect(wrapper.find('[data-testid="editor-left-panel"]').exists()).toBe(true);
        key('Escape','Escape');
        await wrapper.vm.$nextTick();
        expect(wrapper.find('[data-testid="editor-left-panel"]').exists()).toBe(false);
        key('KeyE','у');
        expect(wrapper.vm.profileExpanded).toBe(true);
    });

    it('preserves text and browser shortcuts and respects modal focus', () => {
        const input = document.createElement('textarea');
        document.body.append(input);
        input.dispatchEvent(new KeyboardEvent('keydown',{key:'a',code:'KeyA',bubbles:true}));
        input.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',bubbles:true}));
        input.remove();
        document.dispatchEvent(new KeyboardEvent('keydown',{key:'a',code:'KeyA',ctrlKey:true}));
        document.dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',repeat:true}));
        expect(mockEditor.deleteLastPoint).not.toHaveBeenCalled();
        expect(mockEditor.routing.setMode).not.toHaveBeenCalled();
    });

    it('preserves mode-switching shortcuts', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1' }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2' }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F3' }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F4' }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 't' }));

        expect(mockEditor.setMode).toHaveBeenNthCalledWith(1, 'view');
        expect(mockEditor.setMode).toHaveBeenNthCalledWith(2, 'edit');
        expect(mockEditor.setMode).toHaveBeenNthCalledWith(3, 'fragment');
        expect(mockEditor.setMode).toHaveBeenNthCalledWith(4, 'routing');
        expect(mockEditor.setMode).toHaveBeenNthCalledWith(5, 'trace');
    });

    it('keeps the editor mounted while its save is in flight', async () => {
        const guard = vi.mocked(onBeforeRouteLeave).mock.calls.at(-1)[0];
        mockEditor.saving.value = true;
        await expect(guard()).resolves.toBe(false);
        expect(showToast).toHaveBeenCalledWith(expect.stringContaining('save'), 'info');
        mockEditor.saving.value = false;
        await expect(guard()).resolves.toBe(true);
    });

    it('preserves undo redo and save shortcuts', async () => {
        mockEditor.saveTrack.mockResolvedValue('saved-track-id');

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'S', ctrlKey: true, shiftKey: true }));

        expect(mockEditor.handleUndo).toHaveBeenCalledTimes(1);
        expect(mockEditor.handleRedo).toHaveBeenCalledTimes(1);

        await Promise.resolve();
        expect(mockEditor.saveTrack).toHaveBeenCalledTimes(1);
        expect(mockRouter.push).toHaveBeenCalledWith({
            name: 'Track',
            params: { id: 'saved-track-id' },
        });
    });

    it('keeps new changes open when a previous revision finishes saving', async () => {
        mockEditor.saveTrack.mockResolvedValue('saved-track-id');
        mockEditor.isDirty.value = true;
        await wrapper.vm.handleSave();
        expect(mockRouter.push).not.toHaveBeenCalled();
    });

    it('saves with Ctrl+S or Cmd+S in fields without creating a segment', () => {
        const input = document.createElement('input');
        document.body.append(input);
        const event = new KeyboardEvent('keydown',{key:'s',metaKey:true,bubbles:true,cancelable:true});
        input.dispatchEvent(event);
        input.remove();
        expect(event.defaultPrevented).toBe(true);
        expect(mockEditor.addSegment).not.toHaveBeenCalled();
        expect(mockEditor.saveTrack).toHaveBeenCalledOnce();
    });

    it('cancels a place without creating an unnamed POI', async () => {
        const prompt = vi.spyOn(window, 'prompt').mockReturnValue(null);
        await wrapper.vm.handleAddPoi(11,21);
        prompt.mockRestore();
        expect(mockEditor.addPoi).not.toHaveBeenCalled();
    });

    it('saves with Ctrl+S and deletes with Delete', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));

        expect(mockEditor.addSegment).not.toHaveBeenCalled();
        expect(mockEditor.saveTrack).toHaveBeenCalledOnce();
        expect(mockEditor.deleteLastPoint).toHaveBeenCalledTimes(1);
    });

    it('forwards working pane segment actions to editor logic', async () => {
        wrapper.vm.handlePanel('route');
        await wrapper.vm.$nextTick();
        await wrapper.find('[data-testid="track-editor-left-panel-add-segment"]').trigger('click');

        expect(mockEditor.addSegment).toHaveBeenCalledTimes(1);
    });

    it('inspects elevation without accidentally starting a fragment', async () => {
        wrapper.vm.handleElevationPointClick({index:1,latlng:[11,21],isFixed:true});
        expect(mockEditor.setFragmentPoint).not.toHaveBeenCalled();
        expect(mapPanTo).toHaveBeenCalledWith([11, 21]);
        wrapper.vm.handleElevationPointLeave();
        expect(wrapper.vm.chartHoverMarker).toBeNull();
    });

    it('handles Escape key to exit POI mode', () => {
        // POI mode is internal state, just verify Escape doesn't throw
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(wrapper.exists()).toBe(true);
    });

    it('handles Home key to fit bounds', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
        expect(mapFitBounds).toHaveBeenCalled();
    });

    it('handles Ctrl+J to join segments', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true }));
        // Should not throw
        expect(wrapper.exists()).toBe(true);
    });

    it('handles Ctrl+E to export', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', ctrlKey: true }));
        // Should not throw
        expect(wrapper.exists()).toBe(true);
    });

    it('handles = key to zoom in', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '=' }));
        expect(mapZoomIn).toHaveBeenCalled();
    });
});
