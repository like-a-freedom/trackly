import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ref, type Ref } from 'vue';
import { useTrackWaypoints, type WaypointEditorContext } from '../useTrackWaypoints';
import type { Segment, LatLngTuple, EditorMode } from '@/types';

function createTestSegment(overrides: Partial<Segment> = {}): Segment {
    return {
        points: [[50, 30], [50.001, 30.001], [50.002, 30.002]] as LatLngTuple[],
        waypoints: [0, 2],
        surfaceTypes: ['unknown', 'unknown', 'unknown'],
        name: null,
        color: '#2196F3',
        ...overrides,
    };
}

function createMockContext(overrides: Partial<WaypointEditorContext> = {}): WaypointEditorContext {
    const segments = ref<Segment[]>([createTestSegment()]);
    const activeSegmentIndex = ref(0);
    const editorMode = ref<EditorMode>('edit');
    const routingMode = ref('manual');

    return {
        editorMode,
        geometry: {
            segments,
            activeSegmentIndex,
            totalPoints: ref(3),
        },
        routing: {
            mode: routingMode,
            graphReady: ref(false),
            graphLoading: ref(false),
            ensureGraphLoaded: vi.fn(),
            findRouteDetailed: vi.fn().mockReturnValue(null),
        },
        saveUndoState: vi.fn(),
        autosave: vi.fn(),
        scheduleGeometryUpdates: vi.fn(),
        ...overrides,
    };
}

describe('useTrackWaypoints', () => {
    it('reorders adjacent stops as one undoable edit and keeps untouched geometry', () => {
        const ctx = createMockContext();
        const seg = ctx.geometry.segments.value[0];
        const points: LatLngTuple[] = [[1,1],[1,1.1],[1,2],[1,3],[1,4]];
        seg.points = points;
        seg.waypoints = [0,2,3,4];
        seg.surfaceTypes = ['unknown','gravel','paved','unknown','unknown'];
        const ops = useTrackWaypoints(ctx);
        expect(ops.reorderWaypoint(0, 3, 1)).toBe(true);
        expect(seg.points).toEqual([...points.slice(0,3),points[4],points[3]]);
        expect(seg.surfaceTypes?.[1]).toBe('gravel');
        expect(seg.waypoints).toEqual([0,2,3,4]);
        expect(ops.reorderWaypoint(0, 4, 1)).toBe(false);
        expect(ctx.saveUndoState).toHaveBeenCalledOnce();
        expect(ctx.autosave).toHaveBeenCalledOnce();
    });

    it('retains the original track if any leg cannot be routed during reorder', () => {
        const ctx = createMockContext();
        ctx.routing.mode.value='auto';
        const seg = ctx.geometry.segments.value[0];
        seg.waypoints = [0,1,2];
        const before = JSON.stringify(seg);
        vi.mocked(ctx.routing.findRouteDetailed).mockReturnValueOnce({ points:[[50,30],[50.002,30.002]],surfaceTypes:[] });
        expect(useTrackWaypoints(ctx).reorderWaypoint(0,1,1)).toBe(false);
        expect(JSON.stringify(seg)).toBe(before);
        expect(ctx.saveUndoState).not.toHaveBeenCalled();
    });
    it('recalculates the active segment between anchors with one undo step', () => {
        const ctx = createMockContext();
        ctx.routing.mode.value='auto';
        const seg = ctx.geometry.segments.value[0];
        const path: LatLngTuple[] = [seg.points[0],[50,30.001],[50.001,30.002],seg.points[2]];
        vi.mocked(ctx.routing.findRouteDetailed).mockReturnValue({points:path,surfaceTypes:[]});
        expect(useTrackWaypoints(ctx).rerouteSegment(0)).toBe(true);
        expect(seg.points).toEqual(path);
        expect(seg.waypoints).toEqual([0,3]);
        expect(seg.surfaceTypes).toHaveLength(4);
        expect(ctx.saveUndoState).toHaveBeenCalledOnce();
    });

    it('bypasses routing for one leg only and keeps auto active', () => {
        const ctx = createMockContext();
        ctx.routing.mode.value='auto';
        const ops=useTrackWaypoints(ctx);
        expect(ops.addWaypoint(51,32,{straight:true})).toBe(true);
        expect(ctx.routing.findRouteDetailed).not.toHaveBeenCalled();
        expect(ctx.routing.mode.value).toBe('auto');
        ops.addWaypoint(51,33);
        expect(ctx.routing.findRouteDetailed).toHaveBeenCalledOnce();
    });

    describe('addWaypoint', () => {
        it('adds a waypoint in manual mode', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            const result = ops.addWaypoint(50.003, 30.003);

            expect(result).toBe(true);
            expect(ctx.geometry.segments.value[0].points.length).toBe(4);
            expect(ctx.geometry.segments.value[0].waypoints).toContain(3);
            expect(ctx.saveUndoState).toHaveBeenCalled();
            expect(ctx.autosave).toHaveBeenCalled();
            expect(ctx.scheduleGeometryUpdates).toHaveBeenCalled();
        });

        it('rejects when in view mode', () => {
            const ctx = createMockContext({ editorMode: ref<EditorMode>('view') });
            const ops = useTrackWaypoints(ctx);

            const result = ops.addWaypoint(50.003, 30.003);

            expect(result).toBe(false);
            expect(ctx.saveUndoState).not.toHaveBeenCalled();
        });

        it('rejects invalid coordinates', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            expect(ops.addWaypoint(91, 30)).toBe(false);
            expect(ops.addWaypoint(50, 181)).toBe(false);
            expect(ops.addWaypoint(NaN, 30)).toBe(false);
        });

        it('rejects points too close together', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            // Try to add a point very close to the last point
            const result = ops.addWaypoint(50.0020001, 30.0020001);

            expect(result).toBe(false);
        });

        it('rejects when exceeding max points', () => {
            const ctx = createMockContext();
            ctx.geometry.totalPoints = ref(100_000);
            const ops = useTrackWaypoints(ctx);

            const result = ops.addWaypoint(50.003, 30.003);

            expect(result).toBe(false);
        });
    });

    it('keeps distant legs and rejects failed moves instead of changing the path', () => {
        const ctx = createMockContext();
        const seg = ctx.geometry.segments.value[0];
        seg.points.push([50.003,30.003]);
        seg.waypoints = [0,2,3];
        ctx.routing.mode.value='auto';
        const ops = useTrackWaypoints(ctx);
        const snapshot = JSON.stringify(seg);
        expect(ops.moveWaypoint(0,3,51,31)).toBe(false);
        expect(JSON.stringify(seg)).toBe(snapshot);
        expect(ctx.saveUndoState).not.toHaveBeenCalled();
        vi.mocked(ctx.routing.findRouteDetailed).mockReturnValueOnce({ points:[seg.points[2],[51,31]],surfaceTypes:[] });
        expect(ops.moveWaypoint(0,3,51,31)).toBe(true);
        expect(seg.points[1]).toEqual([50.001,30.001]);
        expect(seg.waypoints).toEqual([0,2,3]);
        expect(ctx.saveUndoState).toHaveBeenCalledOnce();
    });

    it('moves a manual endpoint without discarding the measured geometry between anchors', () => {
        const ctx = createMockContext();
        const seg = ctx.geometry.segments.value[0];
        const points: LatLngTuple[] = Array.from({length:21},(_,i) => [50 + i / 1000,30 + i / 1000]);
        seg.points = points;
        seg.waypoints = [0,20];
        seg.surfaceTypes = points.map(() => 'gravel');
        expect(useTrackWaypoints(ctx).moveWaypoint(0,0,49,31)).toBe(true);
        expect(seg.points).toEqual([[49,31], ...points.slice(1)]);
        expect(seg.waypoints).toEqual([0,20]);
        expect(seg.surfaceTypes?.slice(1)).toEqual(points.slice(1).map(() => 'gravel'));
        expect(ctx.saveUndoState).toHaveBeenCalledOnce();
    });

    it('removes all intermediate samples when deleting the first or last anchor', () => {
        const ctx = createMockContext();
        const seg = ctx.geometry.segments.value[0];
        seg.points.push([50.003,30.003],[50.004,30.004]);
        seg.waypoints=[0,2,4];
        const ops=useTrackWaypoints(ctx);
        expect(ops.deleteWaypoint(0,0)).toBe(true);
        expect(seg.waypoints).toEqual([0,2]);
        expect(ops.deleteWaypoint(0,2)).toBe(true);
        expect(seg.points).toEqual([[50.002,30.002]]);
    });

    describe('moveWaypoint', () => {
        it('moves a waypoint in manual mode', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            const result = ops.moveWaypoint(0, 1, 50.005, 30.005);

            expect(result).toBe(true);
            expect(ctx.geometry.segments.value[0].points[1]).toEqual([50.005, 30.005]);
            expect(ctx.saveUndoState).toHaveBeenCalled();
        });

        it('rejects invalid coordinates', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            expect(ops.moveWaypoint(0, 1, 91, 30)).toBe(false);
        });

        it('rejects invalid segment index', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            expect(ops.moveWaypoint(5, 1, 50, 30)).toBe(false);
        });

        it('rejects invalid point index', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            expect(ops.moveWaypoint(0, 10, 50, 30)).toBe(false);
        });

        it('normalizes waypoints after move', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            ops.moveWaypoint(0, 1, 50.005, 30.005);

            const seg = ctx.geometry.segments.value[0];
            // First and last should always be waypoints
            expect(seg.waypoints).toContain(0);
            expect(seg.waypoints).toContain(seg.points.length - 1);
        });
    });

    describe('deleteWaypoint', () => {
        it('can remove the only anchor as a single undoable operation', () => {
            const ctx = createMockContext();
            const seg = createTestSegment({ points: [[50,30]], waypoints: [0], surfaceTypes: ['unknown'] });
            ctx.geometry.segments.value = [seg];
            expect(useTrackWaypoints(ctx).deleteWaypoint(0, 0)).toBe(true);
            expect(seg).toMatchObject({ points: [], waypoints: [], surfaceTypes: [] });
            expect(ctx.saveUndoState).toHaveBeenCalledOnce();
            expect(ctx.autosave).toHaveBeenCalledOnce();
        });

        it('deletes a waypoint', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            const result = ops.deleteWaypoint(0, 1);

            expect(result).toBe(true);
            expect(ctx.geometry.segments.value[0].points.length).toBe(2);
            expect(ctx.saveUndoState).toHaveBeenCalled();
        });

        it('returns false for invalid segment', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            expect(ops.deleteWaypoint(5, 1)).toBe(false);
        });

        it('adjusts waypoint indices after deletion', () => {
            const seg = createTestSegment({
                points: [[50, 30], [50.001, 30.001], [50.002, 30.002], [50.003, 30.003]] as LatLngTuple[],
                waypoints: [0, 1, 2, 3],
            });
            const ctx = createMockContext();
            ctx.geometry.segments = ref([seg]);
            const ops = useTrackWaypoints(ctx);

            ops.deleteWaypoint(0, 1);

            const resultSeg = ctx.geometry.segments.value[0];
            // Waypoint indices should be adjusted
            expect(resultSeg.waypoints.every((idx) => idx < resultSeg.points.length)).toBe(true);
        });
    });

    describe('insertWaypoint', () => {
        it('inserts a waypoint after specified index', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            const result = ops.insertWaypoint(0, 0, 50.0005, 30.0005);

            expect(result).toBe(true);
            expect(ctx.geometry.segments.value[0].points.length).toBe(4);
            expect(ctx.geometry.segments.value[0].points[1]).toEqual([50.0005, 30.0005]);
        });

        it('rejects invalid coordinates', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            expect(ops.insertWaypoint(0, 0, 91, 30)).toBe(false);
        });

        it('rejects invalid afterIndex', () => {
            const ctx = createMockContext();
            const ops = useTrackWaypoints(ctx);

            expect(ops.insertWaypoint(0, 10, 50, 30)).toBe(false);
        });

        it('rejects when exceeding max points', () => {
            const ctx = createMockContext();
            ctx.geometry.totalPoints = ref(100_000);
            const ops = useTrackWaypoints(ctx);

            expect(ops.insertWaypoint(0, 0, 50.0005, 30.0005)).toBe(false);
        });
    });
});

it('explains why a long leg would exceed the track budget without truncating it', () => {
    const ctx = createMockContext();
    ctx.routing.mode.value='auto';
    ctx.geometry.totalPoints=ref(99_999);
    const before = JSON.stringify(ctx.geometry.segments.value);
    const report = vi.fn();
    vi.mocked(ctx.routing.findRouteDetailed).mockReturnValueOnce({
        points:[[50.002,30.002],[50.003,30.003],[50.004,30.004]],surfaceTypes:[]
    });
    expect(useTrackWaypoints(ctx).addWaypoint(50.004,30.004,{onRoutingNotAvailable:report})).toBe(false);
    expect(report).toHaveBeenCalledWith(expect.stringContaining('100,000'));
    expect(JSON.stringify(ctx.geometry.segments.value)).toEqual(before);
    expect(ctx.saveUndoState).not.toHaveBeenCalled();
});
