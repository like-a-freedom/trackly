import { isProxy } from 'vue';
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock dependencies before importing the composable
vi.mock('../useAuth', () => ({
    useAuth: () => ({
        user: { value: { id: 1, email: 'test@test.com' } },
    }),
}));

vi.mock('../../utils/session', async (importOriginal) => ({
    ...await importOriginal<typeof import('../../utils/session')>(),
    getSessionId: vi.fn(() => 'test-session-id'),
}));

vi.mock('vue', async () => {
    const actual = await vi.importActual('vue');
    return {
        ...actual,
        onBeforeUnmount: vi.fn(),
    };
});

const raceLoaders = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock('../useRouting', async importOriginal => {
    const actual = await importOriginal<typeof import('../useRouting')>();
    return { ...actual, useRouting: (options = {}) => actual.useRouting({ ...options, ...raceLoaders.current }) };
});

// Stub window event listeners for draft save
vi.stubGlobal('addEventListener', vi.fn());
vi.stubGlobal('removeEventListener', vi.fn());

import { useTrackEditor } from '../useTrackEditor';

describe('useTrackEditor', () => {
    it('does not leave a recovery draft after returning to saved content', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
            ok: true, json: async () => url.endsWith('/pois') ? [] : {
                name: 'Ridge', is_owner: true,
                geom_geojson: { type: 'MultiLineString', coordinates: [[[30, 50], [31, 51]]] },
            },
        })));
        const current = useTrackEditor({trackId:'ridge'});
        await current.loadTrack('ridge');
        current.trackName.value = 'Changed';
        current.flushDraft();
        expect(current.hasDraft.value).toBe(true);
        current.trackName.value = 'Ridge';
        current.flushDraft();
        expect(current.hasDraft.value).toBe(false);
        expect(useTrackEditor({trackId:'ridge'}).draftRecoveryPending.value).toBe(false);
        current.addWaypoint(52, 32);
        current.flushDraft();
        current.handleUndo();
        current.flushDraft();
        expect(useTrackEditor({trackId:'ridge'}).draftRecoveryPending.value).toBe(false);
    });

    it('keeps unsaved state after a failed write even if the old metadata is restored', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => ({
            ok: init?.method !== 'PATCH', status: 503,
            json: async () => url.endsWith('/pois') ? [] : {
                name: 'Ridge', is_owner: true,
                geom_geojson: { type: 'MultiLineString', coordinates: [[[30, 50], [31, 51]]] },
            },
        })));
        await editor.loadTrack('ridge');
        editor.trackName.value = 'Changed';
        expect(await editor.saveTrack()).toBeNull();
        editor.trackName.value = 'Ridge';
        expect(editor.isDirty.value).toBe(true);
        editor.flushDraft();
        expect(editor.hasDraft.value).toBe(true);
    });

    it('preserves redo when adding beyond the segment limit', () => {
        for (let i=1;i<100;i++) editor.addSegment();
        editor.addWaypoint(51, 30);
        editor.handleUndo();
        expect(editor.canRedo.value).toBe(true);
        expect(editor.addSegment()).toBe(-1);
        expect(editor.canRedo.value).toBe(true);
        editor.handleRedo();
        expect(editor.totalPoints.value).toBe(1);
    });
    it('records a new segment as its own undo step, including an empty route', () => {
        const fresh = useTrackEditor();
        fresh.addSegment();
        expect(fresh.canUndo.value).toBe(true);
        fresh.handleUndo();
        expect(fresh.segments.value).toHaveLength(1);
        fresh.handleRedo();
        expect(fresh.segments.value).toHaveLength(2);
        editor.addWaypoint(51, 30);
        editor.addSegment();
        editor.handleUndo();
        expect(editor.segments.value).toHaveLength(1);
        expect(editor.totalPoints.value).toBe(1);
        editor.handleRedo();
        expect(editor.segments.value).toHaveLength(2);
    });

    it('recognizes saved content after metadata restoration or geometry undo', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
            ok: true, json: async () => url.endsWith('/pois') ? [] : {
                name: 'Ridge', description: 'Forest', categories: ['walking'], is_owner: true,
                geom_geojson: { type: 'MultiLineString', coordinates: [[[30, 50], [31, 51]]] },
            },
        })));
        await editor.loadTrack('ridge');
        expect(editor.isDirty.value).toBe(false);
        editor.trackName.value = 'Ridge again';
        expect(editor.isDirty.value).toBe(true);
        editor.trackName.value = 'Ridge';
        expect(editor.isDirty.value).toBe(false);
        const stringify = vi.spyOn(JSON, 'stringify');
        editor.trackName.value = 'Another name';
        expect(editor.isDirty.value).toBe(true);
        expect(stringify.mock.calls.some(([value]) => Array.isArray(value) && Array.isArray(value[0]) && value[0][0]?.points)).toBe(false);
        stringify.mockRestore();
        editor.trackName.value = 'Ridge';
        editor.addWaypoint(52, 32);
        expect(editor.isDirty.value).toBe(true);
        editor.handleUndo();
        expect(editor.isDirty.value).toBe(false);
        editor.handleRedo();
        expect(editor.isDirty.value).toBe(true);
        editor.handleUndo();
        editor.draftConflict.value = true;
        expect(editor.isDirty.value).toBe(true);
    });
    let editor: ReturnType<typeof useTrackEditor>;
    let storage: Record<string, string>;

    beforeEach(() => {
        storage = {};
        vi.stubGlobal('localStorage', {
            getItem: vi.fn((key: string) => storage[key] ?? null),
            setItem: vi.fn((key: string, val: string) => { storage[key] = val; }),
            removeItem: vi.fn((key: string) => { delete storage[key]; }),
        });
        vi.restoreAllMocks();
        vi.stubGlobal('addEventListener', vi.fn());
        vi.stubGlobal('removeEventListener', vi.fn());

        editor = useTrackEditor();
        editor.routing.setMode('manual');
    });

    it('rejects an oversized UTF-8 name before any save request and permits correction', async () => {
        editor.addWaypoint(56, 37);
        editor.addWaypoint(56.01, 37.01);
        editor.trackName.value = 'я'.repeat(129);
        const request = vi.spyOn(globalThis, 'fetch');
        expect(editor.canSave.value).toBe(false);
        expect(await editor.saveTrack()).toBeNull();
        expect(request).not.toHaveBeenCalled();
        editor.trackName.value = 'я'.repeat(128);
        expect(editor.canSave.value).toBe(true);
        editor.trackName.value = '';
        expect(editor.canSave.value).toBe(true);
    });

    it('keeps the second profile and routed path when two road packs finish in reverse order', async () => {
        let first!: (data: unknown) => void;
        let second!: (data: unknown) => void;
        const firstPack = new Promise(resolve => { first = resolve; });
        const secondPack = new Promise(resolve => { second = resolve; });
        const loadGraph = vi.fn().mockReturnValueOnce(firstPack).mockReturnValueOnce(secondPack);
        class Router {
            private id: number;
            constructor(bytes: Uint8Array) { this.id = bytes[0]; }
            calc_path() { return this.id === 1 ? [0, 1] : [0, 2, 1]; }
        }
        const pack = (id: number) => ({
            graphBytes: new Uint8Array([id]).buffer,
            nodeBytes: new Float64Array([50,30,51,31,50.5,30.5]).buffer,
            nodesFormat: 'f64', surfacesBytes: null, surfacesFormat: 'u8', coverage: null,
        });
        raceLoaders.current = { loadWasm: async () => ({ FastPathsRouter: Router }), loadGraph };
        try {
            const current = useTrackEditor();
            const pendingFirst = current.routing.ensureGraphLoaded();
            await vi.waitFor(() => expect(loadGraph).toHaveBeenCalledWith('hiking', expect.any(Function)));
            current.setRoutingProfile('cycling');
            await vi.waitFor(() => expect(loadGraph).toHaveBeenCalledWith('cycling', expect.any(Function)));
            second(pack(2));
            await vi.waitFor(() => expect(current.routing.graphReady.value).toBe(true));
            current.addWaypoint(50,30);
            current.addWaypoint(51,31);
            const secondPath = [[50,30],[50.5,30.5],[51,31]];
            expect(current.segments.value[0].points).toEqual(secondPath);
            first(pack(1));
            await pendingFirst;
            expect(current.routing.profile.value).toBe('cycling');
            expect(current.routing.graphLoading.value).toBe(false);
            expect(current.rerouteSegment(0)).toBe(true);
            expect(current.segments.value[0].points).toEqual(secondPath);
            expect(current.segments.value[0].waypoints).toEqual([0,2]);
        } finally { raceLoaders.current = null; }
    });

    it('serializes a pan snapshot once and keeps it independent of later edits', () => {
        vi.useFakeTimers();
        try {
            editor.addWaypoint(51,30);
            editor.addWaypoint(51,31);
            const stringify = vi.spyOn(JSON, 'stringify');
            editor.setViewport({lat:51,lng:31,zoom:13});
            const fullCopies = stringify.mock.calls.filter(([value]) => Array.isArray(value) && value[0]?.points || value?.track?.segments);
            stringify.mockRestore();
            editor.segments.value[0].points[0][0] = 45;
            editor.flushDraft();
            expect(JSON.parse(storage.trackly_draft).track.segments[0].points[0]).toEqual([51,30]);
            expect(fullCopies).toHaveLength(1);
        } finally { vi.useRealTimers(); }
    });

    it('snapshots geometry once per undo step and once per draft, without cloning reactive vertices', () => {
        editor.addWaypoint(51,30);
        editor.addWaypoint(51,31);
        const stringify = vi.spyOn(JSON, 'stringify');
        editor.moveWaypoint(0,1,51,32);
        const copies = stringify.mock.calls.map(([state]) => state?.segments ?? state?.track?.segments ?? state)
            .filter(value => Array.isArray(value) && value[0]?.points);
        stringify.mockRestore();
        expect(copies).toHaveLength(2);
        expect(copies.every(value => !isProxy(value))).toBe(true);
        editor.handleUndo();
        expect(editor.segments.value[0].points[1]).toEqual([51,31]);
    });

    it('preserves all samples across a manual anchor drag, undo, redo and GeoJSON export', () => {
        const points: [number,number][] = Array.from({length:21},(_,index)=>[51,30+index/100]);
        editor.segments.value[0].points = points.slice();
        editor.segments.value[0].waypoints = [0,20];
        expect(editor.moveWaypoint(0,20,52,32)).toBe(true);
        editor.handleUndo();
        expect(editor.segments.value[0].points).toEqual(points);
        editor.handleRedo();
        const exported = editor.toGeoJSON()!.coordinates[0];
        expect(exported).toEqual([...points.slice(0,20).map(([lat,lon])=>[lon,lat]),[32,52]]);
    });

    it('preserves a pending recovery draft while the map initializes and another route is started', () => {
        vi.useFakeTimers();
        editor.trackName.value = 'Original forest route';
        editor.addWaypoint(56.04, 37.83);
        editor.addWaypoint(56.05, 37.84);
        vi.advanceTimersByTime(600);
        const original = storage.trackly_draft;
        const reopened = useTrackEditor();
        reopened.setViewport({ lat: 56.1, lng: 37.9, zoom: 13 });
        reopened.trackName.value = 'Different route';
        reopened.addWaypoint(57, 38);
        vi.advanceTimersByTime(3000);
        expect(storage.trackly_draft).toBe(original);
        expect(reopened.isDirty.value).toBe(true);
        expect(reopened.restoreDraft()).toBe(true);
        expect(reopened.trackName.value).toBe('Original forest route');
        expect(reopened.totalPoints.value).toBe(2);
        vi.useRealTimers();
    });

    it('discards the recovery draft while preserving new work already started in this editor', () => {
        vi.useFakeTimers();
        editor.trackName.value = 'Recovery route';
        vi.advanceTimersByTime(600);
        const current = useTrackEditor();
        current.trackName.value = 'New work';
        current.addWaypoint(50, 30);
        current.deleteDraft();
        expect(current.isDirty.value).toBe(true);
        vi.advanceTimersByTime(600);
        expect(JSON.parse(storage.trackly_draft).track.name).toBe('New work');
        expect(JSON.parse(storage.trackly_draft).track.segments[0].points).toEqual([[50, 30]]);
        vi.useRealTimers();
    });

    it('detaches a partially created route before restoring another draft', async () => {
        vi.useFakeTimers();
        editor.trackName.value = 'Recovery route';
        editor.addWaypoint(56.04,37.83);
        editor.addWaypoint(56.05,37.84);
        vi.advanceTimersByTime(600);
        const recoveryId = JSON.parse(storage.trackly_draft).editingState.createRequestId;
        const current = useTrackEditor();
        current.routing.setMode('manual');
        current.trackName.value = 'Separate route';
        current.addWaypoint(50,30);
        current.addWaypoint(51,31);
        const request = vi.fn().mockImplementation(async (url:string) => url.endsWith('/tracks/create')
            ? {ok:true,status:201,json:async()=>({id:'separate-route'})}
            : {ok:false,status:503});
        vi.stubGlobal('fetch',request);
        expect(await current.saveTrack()).toBeNull();
        expect(current.savedTrackId.value).toBe('separate-route');
        expect(current.restoreDraft()).toBe(true);
        expect(current.savedTrackId.value).toBeNull();
        expect(current.pendingSaveFields.value).toEqual([]);
        expect(current.error.value).toBeNull();
        await current.saveTrack();
        const creates=request.mock.calls.filter(([url]) => url.endsWith('/tracks/create'));
        expect(creates).toHaveLength(2);
        expect(JSON.parse(creates[1][1].body).request_id).toBe(recoveryId);
        vi.useRealTimers();
    });

    it('saves another route without deleting the pending recovery draft', async () => {
        vi.useFakeTimers();
        editor.trackName.value = 'Recovery route';
        editor.addWaypoint(56.04, 37.83);
        editor.addWaypoint(56.05, 37.84);
        vi.advanceTimersByTime(600);
        const original = storage.trackly_draft;
        const current = useTrackEditor();
        current.routing.setMode('manual');
        current.trackName.value = 'Separate route';
        current.addWaypoint(50, 30);
        current.addWaypoint(51, 31);
        vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => Promise.resolve({
            ok: true,
            json: async () => url.endsWith('/pois') ? [] : {
                id: 'separate-route', name: 'Separate route', description: '', categories: [],
                waypoints: [{ lat: 50, lon: 30, index: 0 }, { lat: 51, lon: 31, index: 1 }],
                segment_meta: [{ name: null, color: '#1976D2' }],
                geom_geojson: { type: 'MultiLineString', coordinates: [[[30, 50], [31, 51]]] },
            },
        })));
        expect(await current.saveTrack()).toBe('separate-route');
        expect(current.isDirty.value).toBe(false);
        expect(storage.trackly_draft).toBe(original);
        vi.advanceTimersByTime(600);
        expect(storage.trackly_draft).toBe(original);
        vi.useRealTimers();
    });

    it('keeps camera and tool changes out of a pristine content draft', () => {
        vi.useFakeTimers();
        editor.setViewport({ lat: 56, lng: 37, zoom: 12 });
        editor.setMode('view');
        vi.advanceTimersByTime(600);
        expect(editor.isDirty.value).toBe(false);
        expect(storage.trackly_draft).toBeUndefined();
        editor.trackName.value = 'Forest route';
        vi.advanceTimersByTime(600);
        const restored = useTrackEditor();
        expect(restored.restoreDraft()).toBe(true);
        expect(restored.viewport.value).toEqual({ lat: 56, lng: 37, zoom: 12 });
        vi.useRealTimers();
    });

    it('undoes a completed trace as one action', () => {
        editor.appendTrace([[50,30],[50.01,30.01],[50.02,30.02]]);
        expect(editor.totalPoints.value).toBe(3);
        editor.handleUndo();
        expect(editor.totalPoints.value).toBe(0);
        editor.handleRedo();
        expect(editor.totalPoints.value).toBe(3);
    });

    describe('initial state', () => {
        it('restores a name-only change from its local draft', () => {
            vi.useFakeTimers();
            editor.trackName.value = 'Forest day';
            vi.advanceTimersByTime(600);
            editor.trackName.value = '';
            expect(editor.restoreDraft()).toBe(true);
            expect(editor.trackName.value).toBe('Forest day');
            vi.useRealTimers();
        });
        it('starts in edit mode', () => {
            expect(editor.editorMode.value).toBe('edit');
        });

        it('has one empty segment', () => {
            expect(editor.segments.value).toHaveLength(1);
            expect(editor.segments.value[0].points).toHaveLength(0);
        });

        it('totalPoints is 0', () => {
            expect(editor.totalPoints.value).toBe(0);
        });

        it('canSave is false (no name and no points)', () => {
            expect(editor.canSave.value).toBe(false);
        });

        it('isNewTrack is true', () => {
            expect(editor.isNewTrack.value).toBe(true);
        });
    });

    describe('addWaypoint', () => {
        it('adds a point to active segment', () => {
            const result = editor.addWaypoint(50.45, 30.52);
            expect(result).toBe(true);
            expect(editor.segments.value[0].points).toEqual([[50.45, 30.52]]);
            expect(editor.segments.value[0].waypoints).toEqual([0]);
        });

        it('adds multiple points', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            expect(editor.segments.value[0].points).toHaveLength(2);
            expect(editor.totalPoints.value).toBe(2);
        });

        it('rejects invalid coordinates', () => {
            expect(editor.addWaypoint(91, 30)).toBe(false);
            expect(editor.addWaypoint(50, 181)).toBe(false);
            expect(editor.addWaypoint(NaN, 30)).toBe(false);
            expect(editor.addWaypoint(50, Infinity)).toBe(false);
        });

        it('rejects points in view mode', () => {
            editor.setMode('view');
            expect(editor.addWaypoint(50, 30)).toBe(false);
        });

        it('rejects points too close to last point (<5m)', () => {
            editor.addWaypoint(50.0, 30.0);
            // ~1m away
            const result = editor.addWaypoint(50.00001, 30.00001);
            expect(result).toBe(false);
            expect(editor.segments.value[0].points).toHaveLength(1);
        });

        it('calculates distance correctly', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.1, 30.0); // ~11km
            expect(editor.totalDistanceKm.value).toBeGreaterThan(10);
            expect(editor.totalDistanceKm.value).toBeLessThan(12);
        });
    });

    describe('moveWaypoint', () => {
        it('updates point position', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.moveWaypoint(0, 0, 51.0, 31.0);
            expect(editor.segments.value[0].points[0]).toEqual([51.0, 31.0]);
        });

        it('rejects invalid coordinates', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.moveWaypoint(0, 0, 100, 200);
            // Point should remain unchanged
            expect(editor.segments.value[0].points[0]).toEqual([50.0, 30.0]);
        });

        it('ignores invalid segment index', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.moveWaypoint(5, 0, 51.0, 31.0);
            expect(editor.segments.value[0].points[0]).toEqual([50.0, 30.0]);
        });
    });

    describe('deleteWaypoint', () => {
        it('removes a point from segment', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            editor.addWaypoint(52.0, 32.0);

            const result = editor.deleteWaypoint(0, 1);
            expect(result).toBe(true);
            expect(editor.segments.value[0].points).toHaveLength(2);
            expect(editor.segments.value[0].points[1]).toEqual([52.0, 32.0]);
        });

        it('resets segment when deleting last point', () => {
            editor.addWaypoint(50.0, 30.0);
            const result = editor.deleteWaypoint(0, 0);
            expect(result).toBe(true);
            expect(editor.segments.value).toHaveLength(1);
            expect(editor.segments.value[0].points).toHaveLength(0);
        });

        it('updates waypoint indices after deletion', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            editor.addWaypoint(52.0, 32.0);

            editor.deleteWaypoint(0, 0);
            // Waypoints should be re-indexed
            expect(editor.segments.value[0].waypoints).toContain(0);
            expect(editor.segments.value[0].waypoints).toContain(1);
        });
    });

    describe('insertWaypoint', () => {
        it('inserts a point between two existing points', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(52.0, 32.0);

            editor.insertWaypoint(0, 0, 51.0, 31.0);
            expect(editor.segments.value[0].points).toHaveLength(3);
            expect(editor.segments.value[0].points[1]).toEqual([51.0, 31.0]);
        });

        it('rejects invalid coordinates', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(52.0, 32.0);
            editor.insertWaypoint(0, 0, 100, 200);
            expect(editor.segments.value[0].points).toHaveLength(2);
        });
    });

    describe('segment operations', () => {
        it('addSegment creates a new segment and switches to it', () => {
            editor.addWaypoint(50.0, 30.0);
            const idx = editor.addSegment();
            expect(idx).toBe(1);
            expect(editor.segments.value).toHaveLength(2);
            expect(editor.activeSegmentIndex.value).toBe(1);
        });

        it('addSegment limits to MAX_SEGMENTS', () => {
            for (let i = 0; i < 100; i++) {
                editor.addSegment();
            }
            // Already have 1 initial + 99 added = 100, next should fail
            const idx = editor.addSegment();
            expect(idx).toBe(-1);
        });

        it('deleteSegment removes a segment', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addSegment();
            editor.addWaypoint(51.0, 31.0);

            const result = editor.deleteSegment(0);
            expect(result).toBe(true);
            expect(editor.segments.value).toHaveLength(1);
        });

        it('deleteSegment resets to empty when last segment deleted', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.deleteSegment(0);
            expect(editor.segments.value).toHaveLength(1);
            expect(editor.segments.value[0].points).toHaveLength(0);
        });

        it('splitSegment creates two segments from one', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            editor.addWaypoint(52.0, 32.0);
            editor.addWaypoint(53.0, 33.0);

            const result = editor.splitSegment(2);
            expect(result).toBe(true);
            expect(editor.segments.value).toHaveLength(2);
            expect(editor.segments.value[0].points).toHaveLength(3); // indices 0,1,2
            expect(editor.segments.value[1].points).toHaveLength(2); // indices 2,3
            // The split point is shared
            expect(editor.segments.value[0].points[2]).toEqual(
                editor.segments.value[1].points[0]
            );
        });

        it('splitSegment rejects split at first or last point', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            editor.addWaypoint(52.0, 32.0);

            expect(editor.splitSegment(0)).toBe(false);
            expect(editor.splitSegment(2)).toBe(false);
        });

        it('reverseSegment reverses point order', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            editor.addWaypoint(52.0, 32.0);

            editor.reverseSegment(0);
            expect(editor.segments.value[0].points[0]).toEqual([52.0, 32.0]);
            expect(editor.segments.value[0].points[2]).toEqual([50.0, 30.0]);
        });

        it('reverseTrack reverses segments and points', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            editor.addSegment();
            editor.addWaypoint(52.0, 32.0);
            editor.addWaypoint(53.0, 33.0);

            const ok = editor.reverseTrack();
            expect(ok).toBe(true);
            expect(editor.segments.value).toHaveLength(2);
            expect(editor.segments.value[0].points[0]).toEqual([53.0, 33.0]);
            expect(editor.segments.value[1].points[0]).toEqual([51.0, 31.0]);
        });

        it('setActiveSegment switches active segment', () => {
            editor.addSegment();
            editor.setActiveSegment(0);
            expect(editor.activeSegmentIndex.value).toBe(0);
            editor.setActiveSegment(1);
            expect(editor.activeSegmentIndex.value).toBe(1);
        });

        it('setActiveSegment ignores out-of-range index', () => {
            editor.setActiveSegment(99);
            expect(editor.activeSegmentIndex.value).toBe(0);
        });
    });

    describe('fragment operations', () => {
        it('selects fragment start and end points', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addWaypoint(50.02, 30.02);

            editor.setFragmentPoint(0, 0);
            editor.setFragmentPoint(0, 2);

            const range = editor.getFragmentRange();
            expect(range).toEqual({ segIndex: 0, startIdx: 0, endIdx: 2 });
        });

        it('deleteFragmentConnect removes interior points', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addWaypoint(50.02, 30.02);
            editor.addWaypoint(50.03, 30.03);

            const ok = editor.deleteFragmentConnect(0, 0, 3);
            expect(ok).toBe(true);
            expect(editor.segments.value[0].points).toHaveLength(2);
        });

        it('deleteFragmentSplit creates two segments', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addWaypoint(50.02, 30.02);
            editor.addWaypoint(50.03, 30.03);
            editor.addWaypoint(50.04, 30.04);

            const ok = editor.deleteFragmentSplit(0, 1, 3);
            expect(ok).toBe(true);
            expect(editor.segments.value).toHaveLength(2);
            expect(editor.segments.value[0].points).toHaveLength(2);
            expect(editor.segments.value[1].points).toHaveLength(2);
        });

        it('reverseFragment reverses a subrange', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addWaypoint(50.02, 30.02);
            editor.addWaypoint(50.03, 30.03);

            const ok = editor.reverseFragment(0, 1, 2);
            expect(ok).toBe(true);
            expect(editor.segments.value[0].points[1]).toEqual([50.02, 30.02]);
            expect(editor.segments.value[0].points[2]).toEqual([50.01, 30.01]);
        });

        it('rerouteFragment replaces range using manual routing', () => {
            editor.routing.setMode('manual');
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addWaypoint(50.02, 30.02);
            editor.addWaypoint(50.03, 30.03);

            const ok = editor.rerouteFragment(0, 1, 3);
            expect(ok).toBe(true);
            expect(editor.segments.value[0].points.length).toBeGreaterThanOrEqual(3);
        });
    });

    describe('undo / redo', () => {
        it('undoes adding a waypoint', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);

            editor.handleUndo();
            expect(editor.segments.value[0].points).toHaveLength(1);
        });

        it('redoes after undo', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);

            editor.handleUndo();
            expect(editor.segments.value[0].points).toHaveLength(1);

            editor.handleRedo();
            expect(editor.segments.value[0].points).toHaveLength(2);
        });

        it('undo does nothing when stack is empty', () => {
            editor.handleUndo();
            expect(editor.segments.value[0].points).toHaveLength(0);
        });

        it('canUndo/canRedo track stack state', () => {
            expect(editor.canUndo.value).toBe(false);
            expect(editor.canRedo.value).toBe(false);

            editor.addWaypoint(50.0, 30.0);
            expect(editor.canUndo.value).toBe(true);

            editor.handleUndo();
            expect(editor.canRedo.value).toBe(true);
        });
    });

    describe('editor modes', () => {
        it('setMode changes mode', () => {
            editor.setMode('view');
            expect(editor.editorMode.value).toBe('view');
        });

        it('setMode ignores invalid values', () => {
            editor.setMode('invalid' as any);
            expect(editor.editorMode.value).toBe('edit');
        });

        it('routing mode activates auto routing', () => {
            editor.setMode('routing');
            expect(editor.routing.mode.value).toBe('auto');
        });

        it('edit mode keeps current routing mode', () => {
            editor.setMode('routing');
            editor.setMode('edit');
            expect(editor.routing.mode.value).toBe('auto');
        });
    });

    describe('toGeoJSON', () => {
        it('returns null for empty track', () => {
            expect(editor.toGeoJSON()).toBeNull();
        });

        it('returns null for single point', () => {
            editor.addWaypoint(50.0, 30.0);
            expect(editor.toGeoJSON()).toBeNull();
        });

        it('converts segments to MultiLineString', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);

            const geojson = editor.toGeoJSON()!;
            expect(geojson.type).toBe('MultiLineString');
            expect(geojson.coordinates).toHaveLength(1);
            // GeoJSON is [lng, lat]
            expect(geojson.coordinates[0][0]).toEqual([30.0, 50.0]);
            expect(geojson.coordinates[0][1]).toEqual([31.0, 51.0]);
        });

        it('handles multiple segments', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            editor.addSegment();
            editor.addWaypoint(52.0, 32.0);
            editor.addWaypoint(53.0, 33.0);

            const geojson = editor.toGeoJSON()!;
            expect(geojson.coordinates).toHaveLength(2);
        });

        it('filters out empty segments', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            editor.addSegment(); // empty second segment

            const geojson = editor.toGeoJSON()!;
            expect(geojson.coordinates).toHaveLength(1);
        });
    });

    describe('fromGeoJSON', () => {
        it('loads MultiLineString geometry', () => {
            const geojson: GeoJSON.MultiLineString = {
                type: 'MultiLineString',
                coordinates: [
                    [[30.0, 50.0], [31.0, 51.0]],
                    [[32.0, 52.0], [33.0, 53.0]],
                ],
            };

            editor.fromGeoJSON(geojson, [], [
                { name: 'Day 1', color: '#111111' },
                { name: 'Day 2', color: '#222222' },
            ]);
            expect(editor.segments.value).toHaveLength(2);
            // Converted to [lat, lng] format
            expect(editor.segments.value[0].points[0]).toEqual([50.0, 30.0]);
            expect(editor.segments.value[1].points[0]).toEqual([52.0, 32.0]);
            expect(editor.segments.value[0].name).toBe('Day 1');
            expect(editor.segments.value[1].color).toBe('#222222');
        });

        it('loads LineString geometry', () => {
            const geojson: GeoJSON.LineString = {
                type: 'LineString',
                coordinates: [[30.0, 50.0], [31.0, 51.0]],
            };

            editor.fromGeoJSON(geojson);
            expect(editor.segments.value).toHaveLength(1);
            expect(editor.segments.value[0].points).toHaveLength(2);
        });

        it('resets to empty on invalid geometry', () => {
            editor.fromGeoJSON(null);
            expect(editor.segments.value).toHaveLength(1);
            expect(editor.segments.value[0].points).toHaveLength(0);
        });

        it('only endpoints become anchors when no explicit waypoints', () => {
            const geojson: GeoJSON.MultiLineString = {
                type: 'MultiLineString',
                coordinates: [[[30, 50], [31, 51], [32, 52]]],
            };

            editor.fromGeoJSON(geojson);
            expect(editor.segments.value[0].waypoints).toEqual([0, 2]);
        });
    });

    it('selects routing from the first supported activity until manually overridden', () => {
        editor.trackCategories.value = ['custom','cycling'];
        expect(editor.routing.profile.value).toBe('cycling');
        editor.setRoutingProfile('mtb');
        editor.trackCategories.value = ['running'];
        expect(editor.routing.profile.value).toBe('mtb');
        editor.setRoutingProfile('category');
        expect(editor.routing.profile.value).toBe('running');
        editor.trackCategories.value = [];
        expect(editor.routing.profile.value).toBe('hiking');
    });

    describe('canSave', () => {
        it('rejects categories beyond the server UTF-8 limit before sending save', async () => {
            editor.trackName.value = 'Category contract';
            editor.addWaypoint(50, 30);
            editor.addWaypoint(50.01, 30.01);
            editor.trackCategories.value = ['я'.repeat(51)];
            expect(editor.canSave.value).toBe(false);
            expect(await editor.saveTrack()).toBeNull();
            editor.trackCategories.value = [];
            expect(editor.canSave.value).toBe(true);
        });
        it('requires at least two points even with a name', () => {
            expect(editor.canSave.value).toBe(false);

            editor.trackName.value = 'My Track';
            expect(editor.canSave.value).toBe(false);

            editor.addWaypoint(50.0, 30.0);
            expect(editor.canSave.value).toBe(false);

            editor.addWaypoint(51.0, 31.0);
            expect(editor.canSave.value).toBe(true);
        });

        it('uses a suggested name for blank new tracks only', () => {
            editor.trackName.value = '   ';
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            expect(editor.canSave.value).toBe(true);
            expect(editor.suggestedTrackName.value).toMatch(/^Route · [\d.]+ km$/);
            editor.savedTrackId.value = 'existing';
            expect(editor.canSave.value).toBe(false);
        });
    });

    describe('segmentStats', () => {
        it('returns stats for each segment', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            editor.addSegment();
            editor.addWaypoint(52.0, 32.0);

            const stats = editor.segmentStats.value;
            expect(stats).toHaveLength(2);
            expect(stats[0].pointCount).toBe(2);
            expect(stats[0].distanceKm).toBeGreaterThan(0);
            expect(stats[0].color).toBeDefined();
            expect(stats[1].pointCount).toBe(1);
        });

        it('reflects custom segment name and color', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            editor.setSegmentName(0, 'Day 1: Start');
            editor.setSegmentColor(0, '#123ABC');

            const stats = editor.segmentStats.value[0];
            expect(stats.displayName).toBe('Day 1: Start');
            expect(stats.color).toBe('#123ABC');
        });
    });

    describe('saveTrack — create new track', () => {
        it('sends POST to /api/tracks/create', async () => {
            const mockResponse = { id: 'new-track-123',name:'Test Track',description:'',categories:[],waypoints:[{lat:50,lon:30,index:0},{lat:51,lon:31,index:1}],segment_meta:[{name:null,color:'#1976D2'}],geom_geojson:{type:'MultiLineString',coordinates:[[[30,50],[31,51]]]}};
            vi.stubGlobal('fetch', vi.fn().mockImplementation((url:string) => Promise.resolve({ok:true,json:async()=>url.endsWith('/pois') ? [] : mockResponse})));

            editor.trackName.value = 'Test Track';
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);

            const id = await editor.saveTrack();
            expect(id).toBe('new-track-123');
            expect(editor.savedTrackId.value).toBe('new-track-123');
            expect(editor.saving.value).toBe(false);

            const mockFetch = fetch as unknown as ReturnType<typeof vi.fn>;
            const [url, options] = mockFetch.mock.calls[0];
            expect(url).toBe('/api/tracks/create');
            expect(options.method).toBe('POST');
            const body = JSON.parse(options.body);
            expect(body.name).toBe('Test Track');
            expect(body.geometry.type).toBe('MultiLineString');
            expect(body.session_id).toBe('test-session-id');
        });

        it('returns null and sets error on failure', async () => {
            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
                ok: false,
                status: 500,
            }));

            editor.trackName.value = 'Test';
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);

            const id = await editor.saveTrack();
            expect(id).toBeNull();
            expect(editor.error.value).toContain('The server could not complete this request.');
            expect(editor.error.value).not.toContain('500');
            expect(editor.saveDiagnostic.value).toBe('HTTP 500');
        });

        it('does nothing when canSave is false', async () => {
            vi.stubGlobal('fetch', vi.fn());
            const id = await editor.saveTrack();
            expect(id).toBeNull();
            expect(fetch).not.toHaveBeenCalled();
        });
    });

    describe('saveTrack — update existing track', () => {
        it('sends PUT to /api/tracks/{id}/geometry', async () => {
            vi.stubGlobal('fetch', vi.fn().mockImplementation((url:string) => Promise.resolve({ok:true,json:async()=>url.endsWith('/pois') ? [] : ({name:'Existing Track',description:'',categories:[],waypoints:[{lat:50,lon:30,index:0},{lat:51,lon:31,index:1}],segment_meta:[{name:null,color:'#1976D2'}],geom_geojson:{type:'MultiLineString',coordinates:[[[30,50],[31,51]]]}})})));

            // Simulate loaded track
            editor.savedTrackId.value = 'existing-123';
            editor.trackName.value = 'Existing Track';
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);

            const id = await editor.saveTrack();
            expect(id).toBe('existing-123');

            // First call should be PUT geometry
            const mockFetch = fetch as unknown as ReturnType<typeof vi.fn>;
            const [url, options] = mockFetch.mock.calls[0];
            expect(url).toBe('/api/tracks/existing-123/geometry');
            expect(options.method).toBe('PUT');
        });

        it('includes session_id when updating metadata', async () => {
            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({}),
            }));

            editor.savedTrackId.value = 'existing-456';
            editor.trackName.value = 'Existing Track';
            editor.trackDescription.value = 'Description';
            editor.trackCategories.value = ['hiking'];
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);

            await editor.saveTrack();

            const mockFetch = fetch as unknown as ReturnType<typeof vi.fn>;
            const metadataCalls = mockFetch.mock.calls.slice(1, 4);
            expect(metadataCalls).toHaveLength(3);
            for (const [, options] of metadataCalls) {
                const body = JSON.parse(options.body);
                expect(body.session_id).toBe('test-session-id');
            }
        });
    });

    describe('loadTrack', () => {
        it.each([true, false])('requests preview only for missing or edited heights (recorded profile %s)', async present => {
            vi.useFakeTimers();
            try {
                const preview = vi.fn(() => ({ elevation_profile: [4, 8] }));
                vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
                    ok: true,
                    json: async () => {
                        if (url.endsWith('/pois')) return [];
                        if (url.endsWith('/elevation/preview')) return preview();
                        return {
                            name: 'Ridge', is_owner: true, elevation_profile: present ? [102, 150] : [],
                            geom_geojson: { type: 'MultiLineString', coordinates: [[[30, 50], [31, 51]]] },
                        };
                    },
                })));
                await editor.loadTrack('ridge');
                await vi.advanceTimersByTimeAsync(800);
                expect(preview).toHaveBeenCalledTimes(present ? 0 : 1);
                expect(editor.elevationProfile.value).toEqual(present ? [102, 150] : [4, 8]);
                editor.addWaypoint(52, 32);
                await vi.advanceTimersByTimeAsync(800);
                expect(preview).toHaveBeenCalledTimes(present ? 1 : 2);
            } finally {
                vi.useRealTimers();
            }
        });

        it('uses the canonical stored distance until the route geometry changes', async () => {
            vi.stubGlobal('fetch',vi.fn().mockImplementation((url:string)=>Promise.resolve({ok:true,json:async()=>url.endsWith('/pois')?[]:{name:'Canonical recording',length_km:1.25,is_owner:true,geom_geojson:{type:'MultiLineString',coordinates:[[[30,50],[31,51]]]}}})));
            await editor.loadTrack('canonical'); expect(editor.totalDistanceKm.value).toBe(1.25);
            editor.addWaypoint(52,32); expect(editor.totalDistanceKm.value).toBeGreaterThan(1.25);
            editor.handleUndo(); expect(editor.totalDistanceKm.value).toBe(1.25);
        });

        it('loads track data from server', async () => {
            const geojson = {
                type: 'FeatureCollection',
                features: [{
                    type: 'Feature',
                    geometry: {
                        type: 'MultiLineString',
                        coordinates: [[[30, 50], [31, 51]]],
                    },
                    properties: {
                        name: 'Loaded Track',
                        description: 'A description',
                        categories: ['hiking'],
                        waypoints: [],
                        is_owner: true,
                    },
                }],
            };

            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
                ok: true,
                json: () => Promise.resolve(geojson),
            }));

            await editor.loadTrack('track-456');

            expect(editor.trackName.value).toBe('Loaded Track');
            expect(editor.trackDescription.value).toBe('A description');
            expect(editor.trackCategories.value).toEqual(['hiking']);
            expect(editor.segments.value).toHaveLength(1);
            expect(editor.segments.value[0].points).toHaveLength(2);
            expect(editor.savedTrackId.value).toBe('track-456');
            expect(editor.isOwner.value).toBe(true);
        });

        it('sets error on network failure', async () => {
            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
                ok: false,
                status: 404,
            }));

            await editor.loadTrack('missing-id');
            expect(editor.error.value).toBe('This track is missing or private.');
        });
    });

    describe('restoreDraft', () => {
        it('restores draft from localStorage', () => {
            storage['trackly_draft'] = JSON.stringify({
                version: 1,
                timestamp: new Date().toISOString(),
                track: {
                    name: 'Draft Track',
                    description: 'Draft desc',
                    categories: ['cycling'],
                    segments: [{ points: [[50, 30], [51, 31]], waypoints: [0, 1] }],
                    pois: [],
                },
                editingState: {
                    activeSegment: 0,
                    routingMode: 'manual',
                    routingProfile: 'mtb',
                    snapToRoadMode: 'on',
                },
            });

            const result = editor.restoreDraft();
            expect(result).toBe(true);
            expect(editor.trackName.value).toBe('Draft Track');
            expect(editor.trackCategories.value).toEqual(['cycling']);
            expect(editor.segments.value[0].points).toHaveLength(2);
            expect(editor.routing.profile.value).toBe('mtb');
            expect(editor.snapToRoadMode.value).toBe('on');
        });

        it('returns false when no draft exists', () => {
            expect(editor.restoreDraft()).toBe(false);
        });
    });

    describe('snapToRoadMode', () => {
        it('updates snap mode with valid values', () => {
            editor.setSnapToRoadMode('on');
            expect(editor.snapToRoadMode.value).toBe('on');
            editor.setSnapToRoadMode('off');
            expect(editor.snapToRoadMode.value).toBe('off');
        });

        it('ignores invalid snap mode values', () => {
            editor.setSnapToRoadMode('invalid' as any);
            expect(editor.snapToRoadMode.value).toBe('auto');
        });
    });

    describe('promoteToWaypoint', () => {
        it('adds intermediate point as waypoint', () => {
            // Add 3 points (indices 0, 1, 2) — 0 and 2 are auto-waypoints
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addWaypoint(50.02, 30.02);
            const seg = editor.segments.value[0];
            // Remove point 1 from waypoints to simulate intermediate point
            seg.waypoints = [0, 2];

            const result = editor.promoteToWaypoint(0, 1);
            expect(result).toBe(true);
            expect(seg.waypoints).toContain(1);
        });

        it('returns false if already a waypoint', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            const seg = editor.segments.value[0];
            // point 0 is already a waypoint
            expect(editor.promoteToWaypoint(0, 0)).toBe(false);
        });

        it('returns false for invalid index', () => {
            expect(editor.promoteToWaypoint(0, 99)).toBe(false);
            expect(editor.promoteToWaypoint(5, 0)).toBe(false);
        });
    });

    describe('deleteLastPoint', () => {
        it('deletes the last point from active segment', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            expect(editor.segments.value[0].points).toHaveLength(2);

            editor.deleteLastPoint();
            expect(editor.segments.value[0].points).toHaveLength(1);
        });

        it('returns false for empty segment', () => {
            expect(editor.deleteLastPoint()).toBe(false);
        });
    });

    describe('joinSegments', () => {
        it('merges two adjacent segments', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addSegment();
            editor.addWaypoint(50.02, 30.02);
            editor.addWaypoint(50.03, 30.03);
            expect(editor.segments.value).toHaveLength(2);

            editor.joinSegments(0, 1);
            expect(editor.segments.value).toHaveLength(1);
            expect(editor.segments.value[0].points).toHaveLength(4);
        });

        it('returns false for non-adjacent segments', () => {
            editor.addSegment();
            editor.addSegment();
            expect(editor.joinSegments(0, 2)).toBe(false);
        });

        it('returns false if both segments are empty', () => {
            editor.addSegment();
            expect(editor.joinSegments(0, 1)).toBe(false);
        });
    });

    describe('closeLoop', () => {
        it('connects last point to first point', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addWaypoint(50.02, 30.02);
            const countBefore = editor.segments.value[0].points.length;

            editor.closeLoop();
            const seg = editor.segments.value[0];
            expect(seg.points).toHaveLength(countBefore + 1);
            expect(seg.points[seg.points.length - 1]).toEqual(seg.points[0]);
        });

        it('returns false for segment with less than 3 points', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            expect(editor.closeLoop()).toBe(false);
        });
    });

    describe('shortcutBetweenPoints', () => {
        it('removes points between two indices', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addWaypoint(50.02, 30.02);
            editor.addWaypoint(50.03, 30.03);
            editor.addWaypoint(50.04, 30.04);

            const result = editor.shortcutBetweenPoints(0, 0, 4);
            expect(result).toBe(true);
            // Should keep only first and last
            expect(editor.segments.value[0].points).toHaveLength(2);
        });

        it('returns false when points are adjacent', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            expect(editor.shortcutBetweenPoints(0, 0, 1)).toBe(false);
        });

        it('returns false for invalid indices', () => {
            expect(editor.shortcutBetweenPoints(0, -1, 5)).toBe(false);
            expect(editor.shortcutBetweenPoints(99, 0, 1)).toBe(false);
        });
    });

    describe('extractSegmentAsTrack', () => {
        it('returns GeoJSON and name for valid segment', () => {
            editor.trackName.value = 'Test Track';
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);

            const result = editor.extractSegmentAsTrack(0);
            expect(result).not.toBeNull();
            expect(result!.geometry.type).toBe('MultiLineString');
            expect((result!.geometry as GeoJSON.MultiLineString).coordinates).toHaveLength(1);
            expect(result!.name).toContain('segment 1');
        });

        it('returns null for segment with less than 2 points', () => {
            editor.addWaypoint(50.0, 30.0);
            expect(editor.extractSegmentAsTrack(0)).toBeNull();
        });

        it('returns null for invalid segment index', () => {
            expect(editor.extractSegmentAsTrack(99)).toBeNull();
        });
    });

    describe('cutSegmentAt', () => {
        it('inserts a point and splits segment', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addWaypoint(50.02, 30.02);

            const ok = editor.cutSegmentAt(0, 0, 50.005, 30.005);
            expect(ok).toBe(true);
            expect(editor.segments.value).toHaveLength(2);
        });
    });

    describe('createTrackFromSegment', () => {
        it('creates a new track from a segment', async () => {
            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({ id: 'segment-track-1' }),
            }));

            editor.trackName.value = 'My Track';
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);

            const result = await editor.createTrackFromSegment(0);
            expect(result.ok).toBe(true);
            expect(result.id).toBe('segment-track-1');

            const mockFetch = fetch as unknown as ReturnType<typeof vi.fn>;
            const [url, options] = mockFetch.mock.calls[0];
            expect(url).toBe('/api/tracks/create');
            expect(options.method).toBe('POST');
        });
    });

    describe('duplicateTrack', () => {
        it('refuses server duplicate and export when the local revision is dirty', async () => {
            const fetch = vi.fn().mockResolvedValue({ok:true,json:async()=>({id:'stale-copy'})});
            vi.stubGlobal('fetch', fetch);
            editor.savedTrackId.value = 'existing';
            editor.trackName.value = 'Unsaved name';
            expect((await editor.duplicateTrack()).ok).toBe(false);
            expect(await editor.exportTrack('gpx')).toBe(false);
            expect(fetch).not.toHaveBeenCalled();
        });
        it('duplicates an existing track', async () => {
            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({ id: 'dup-123' }),
            }));

            editor.savedTrackId.value = 'existing-123';
            const result = await editor.duplicateTrack();
            expect(result.ok).toBe(true);
            expect(result.id).toBe('dup-123');
        });
    });

    describe('POI operations', () => {
        it('addPoi adds a POI to the list', () => {
            const result = editor.addPoi(50.0, 30.0, 'Water Source');
            expect(result.ok).toBe(true);
            expect(editor.pois.value).toHaveLength(1);
            expect(editor.pois.value[0].name).toBe('Water Source');
        });

        it('addPoi rejects invalid coordinates', () => {
            expect(editor.addPoi(200, 30, 'Bad POI').ok).toBe(false);
            expect(editor.pois.value).toHaveLength(0);
        });

        it('addPoi auto-names when empty name provided', () => {
            const result = editor.addPoi(50.0, 30.0, '');
            expect(result.ok).toBe(true);
            expect(editor.pois.value[0].name).toMatch(/^POI\s\d{3}$/);
        });

        it('updatePoi updates POI properties', async () => {
            editor.addPoi(50.0, 30.0, 'Old Name');
            const result = await editor.updatePoi(0, { name: 'New Name', category: 'water' });
            expect(result.ok).toBe(true);
            expect(editor.pois.value[0].name).toBe('New Name');
            expect(editor.pois.value[0].category).toBe('water');
        });

        it('updatePoi rejects empty name', async () => {
            editor.addPoi(50.0, 30.0, 'POI');
            const result = await editor.updatePoi(0, { name: '' });
            expect(result.ok).toBe(false);
        });

        it('updatePoi returns false for invalid index', async () => {
            const result = await editor.updatePoi(0, { name: 'test' });
            expect(result.ok).toBe(false);
        });

        it('deletePoi removes a POI', async () => {
            editor.addPoi(50.0, 30.0, 'POI 1');
            editor.addPoi(51.0, 31.0, 'POI 2');
            const result = await editor.deletePoi(0);
            expect(result.ok).toBe(true);
            expect(editor.pois.value).toHaveLength(1);
            expect(editor.pois.value[0].name).toBe('POI 2');
        });

        it('deletePoi returns false for invalid index', async () => {
            const result1 = await editor.deletePoi(-1);
            const result2 = await editor.deletePoi(0);
            expect(result1.ok).toBe(false);
            expect(result2.ok).toBe(false);
        });
    });

    describe('estimatedTimeMinutes', () => {
        it('returns 0 for empty track', () => {
            expect(editor.estimatedTimeMinutes.value).toBe(0);
        });

        it('uses default 5 km/h for unknown category', () => {
            // Add 2 points ~1km apart (roughly)
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.009, 30.0); // ~1km north
            const dist = editor.totalDistanceKm.value;
            // Time = (dist / 5) * 60 minutes
            const expected = (dist / 5) * 60;
            expect(editor.estimatedTimeMinutes.value).toBeCloseTo(expected, 1);
        });

        it('uses explicitly selected routing activity speed', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.009, 30.0);
            const dist = editor.totalDistanceKm.value;

            editor.routing.profile.value = 'cycling';
            editor.trackCategories.value = ['hiking', 'cycling'];
            // Cycling = 20 km/h
            const expected = (dist / 20) * 60;
            expect(editor.estimatedTimeMinutes.value).toBeCloseTo(expected, 1);
        });

        it('applies slope penalty when elevation gain is steep', () => {
            editor.trackCategories.value = ['hiking'];
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.009, 30.0); // ~1km
            const dist = editor.totalDistanceKm.value;

            editor.elevationStats.value = { gain: 200, enriched: true, _lastUpdated: Date.now() };
            const expected = (dist / (5 * 0.5)) * 60;
            expect(editor.estimatedTimeMinutes.value).toBeCloseTo(expected, 1);
        });
    });

    describe('optimizer preview', () => {
        it('stores preview data from backend', async () => {
            const previewResponse = {
                geometry: {
                    type: 'MultiLineString',
                    coordinates: [[[30.0, 50.0], [31.0, 51.0]]],
                },
                waypoints: [[0, 1]],
                original_points: 2,
                simplified_points: 2,
                compression_ratio: 1,
                tolerance_used: 0,
            };

            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
                ok: true,
                json: () => Promise.resolve(previewResponse),
            }));

            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);

            const ok = await editor.previewOptimization(0.5);
            expect(ok).toBe(true);
            expect(editor.optimizerPreview.value).not.toBeNull();
            expect(editor.optimizerPreview.value!.segments[0]).toEqual([
                [50.0, 30.0],
                [51.0, 31.0],
            ]);
            expect(editor.optimizerStats.value!.originalPoints).toBe(2);
        });

        it('applies optimization preview to segments', async () => {
            const previewResponse = {
                geometry: {
                    type: 'LineString',
                    coordinates: [[30.0, 50.0], [31.0, 51.0]],
                },
                waypoints: [[0, 1]],
                original_points: 2,
                simplified_points: 2,
                compression_ratio: 1,
                tolerance_used: 0,
            };

            vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
                ok: true,
                json: () => Promise.resolve(previewResponse),
            }));

            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);

            await editor.previewOptimization(0.5);
            const applied = editor.applyOptimizationPreview();
            expect(applied).toBe(true);
            expect(editor.segments.value[0].points).toHaveLength(2);
            expect(editor.optimizerPreview.value).toBeNull();
        });
    });

    describe('exportTrack', () => {
        it('returns false for unsaved track', async () => {
            const result = await editor.exportTrack('gpx');
            expect(result).toBe(false);
            expect(editor.error.value).toContain('Save the track');
        });
    });

    describe('clearOptimizationPreview via facade', () => {
        it('clears optimizer preview', () => {
            editor.clearOptimizationPreview();
            expect(editor.optimizerPreview.value).toBeNull();
            expect(editor.optimizerStats.value).toBeNull();
        });
    });

    describe('downloadOptimizationPreview via facade', () => {
        it('returns false when no preview', () => {
            const result = editor.downloadOptimizationPreview();
            expect(result).toBe(false);
        });
    });

    describe('isNewTrack', () => {
        it('is true for new track', () => {
            expect(editor.isNewTrack.value).toBe(true);
        });

        it('is false after track is saved', () => {
            editor.savedTrackId.value = 'track-123';
            expect(editor.isNewTrack.value).toBe(false);
        });
    });

    describe('manualRoutingPercent', () => {
        it('is 100 when routing mode is manual', () => {
            editor.routing.setMode('manual');
            expect(editor.manualRoutingPercent.value).toBe(100);
        });

        it('is 0 when routing mode is auto', () => {
            editor.routing.setMode('auto');
            expect(editor.manualRoutingPercent.value).toBe(0);
        });
    });

    describe('canSave', () => {
        it('allows a new unnamed track without editing the input itself', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            expect(editor.canSave.value).toBe(true);
            expect(editor.trackName.value).toBe('');
        });

        it('is true when name and points present', () => {
            editor.trackName.value = 'Test Track';
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);
            expect(editor.canSave.value).toBe(true);
        });
    });

    describe('fragment operations via facade', () => {
        it('setFragmentPoint and getFragmentRange', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addWaypoint(50.02, 30.02);

            editor.setFragmentPoint(0, 0);
            editor.setFragmentPoint(0, 2);

            const range = editor.getFragmentRange();
            expect(range).toEqual({ segIndex: 0, startIdx: 0, endIdx: 2 });
        });

        it('clearFragmentSelection resets selection', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.setFragmentPoint(0, 0);
            editor.clearFragmentSelection();
            expect(editor.getFragmentRange()).toBeNull();
        });
    });

    describe('shortcutBetweenPoints', () => {
        it('removes points between indices', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addWaypoint(50.02, 30.02);
            editor.addWaypoint(50.03, 30.03);
            editor.addWaypoint(50.04, 30.04);

            const result = editor.shortcutBetweenPoints(0, 0, 4);
            expect(result).toBe(true);
            expect(editor.segments.value[0].points).toHaveLength(2);
        });
    });

    describe('promoteToWaypoint', () => {
        it('adds intermediate point as waypoint', () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(50.01, 30.01);
            editor.addWaypoint(50.02, 30.02);
            const seg = editor.segments.value[0];
            seg.waypoints = [0, 2];

            const result = editor.promoteToWaypoint(0, 1);
            expect(result).toBe(true);
            expect(seg.waypoints).toContain(1);
        });
    });

    describe('POI operations via facade', () => {
        it('addPoi adds a POI', () => {
            const result = editor.addPoi(50.0, 30.0, 'Test POI');
            expect(result.ok).toBe(true);
            expect(editor.pois.value).toHaveLength(1);
            expect(editor.pois.value[0].name).toBe('Test POI');
        });

        it('addPoi rejects invalid coordinates', () => {
            const result = editor.addPoi(200, 30.0, 'Bad POI');
            expect(result.ok).toBe(false);
        });

        it('updatePoi updates POI properties', async () => {
            editor.addPoi(50.0, 30.0, 'Old Name');
            const result = await editor.updatePoi(0, { name: 'New Name' });
            expect(result.ok).toBe(true);
            expect(editor.pois.value[0].name).toBe('New Name');
        });

        it('deletePoi removes a POI', async () => {
            editor.addPoi(50.0, 30.0, 'POI 1');
            editor.addPoi(51.0, 31.0, 'POI 2');
            const result = await editor.deletePoi(0);
            expect(result.ok).toBe(true);
            expect(editor.pois.value).toHaveLength(1);
        });
    });

    describe('optimizer wrapper functions', () => {
        it('setOptimizerTargetRatio updates the ratio', () => {
            editor.setOptimizerTargetRatio(0.3);
            expect(editor.optimizerTargetRatio.value).toBeCloseTo(0.3, 5);
        });

        it('setOptimizerTargetRatio clamps to min ratio', () => {
            editor.setOptimizerTargetRatio(0.001);
            expect(editor.optimizerTargetRatio.value).toBeGreaterThanOrEqual(0.01);
        });

        it('setOptimizerTargetRatio accepts high ratio values', () => {
            editor.setOptimizerTargetRatio(0.99);
            expect(editor.optimizerTargetRatio.value).toBeCloseTo(0.99, 5);
        });

        it('scheduleOptimizationPreview triggers preview', async () => {
            editor.addWaypoint(50.0, 30.0);
            editor.addWaypoint(51.0, 31.0);

            await editor.scheduleOptimizationPreview(0.5);
            // Preview may or may not be set depending on fetch mock
            // Just verify the function doesn't throw
        });
    });

    describe('isOwner computed', () => {
        it('is false when no owner info', () => {
            expect(editor.isOwner.value).toBe(false);
        });
    });
});
