import type { Ref } from 'vue';
import { haversineDistance } from '../../utils/haversine';
import { isValidCoord } from './trackGeometryUtils';
import type { Segment, LatLngTuple, EditorMode } from '@/types';

const SURFACE_UNKNOWN = 'unknown';
const MIN_POINT_DISTANCE_M = 5;
const MAX_TRACK_POINTS = 100_000;

export interface RouteData {
    points: LatLngTuple[];
    surfaceTypes: string[];
}

export interface RoutingAdapter {
    mode: Ref<string>;
    graphReady: Ref<boolean>;
    graphLoading: Ref<boolean>;
    ensureGraphLoaded(): void;
    findRouteDetailed(
        from: { lat: number; lng: number },
        to: { lat: number; lng: number },
        options?: { onNotAvailable?: (msg: string) => void },
    ): RouteData | null;
}

export interface GeometryAdapter {
    segments: Ref<Segment[]>;
    activeSegmentIndex: Ref<number>;
    totalPoints: Ref<number>;
}

export interface WaypointEditorContext {
    editorMode: Ref<EditorMode>;
    geometry: GeometryAdapter;
    routing: RoutingAdapter;
    saveUndoState(): void;
    autosave(): void;
    scheduleGeometryUpdates(): void;
}

export interface WaypointOperations {
    reorderWaypoint(segIndex: number, anchor: number, direction: -1 | 1): boolean;
    rerouteSegment(segIndex: number): boolean;
    addWaypoint(
        lat: number,
        lng: number,
        options?: { straight?: boolean; onRoutingNotAvailable?: (msg: string) => void },
    ): boolean;
    moveWaypoint(
        segIndex: number,
        pointIndex: number,
        lat: number,
        lng: number,
        options?: { onRoutingNotAvailable?: (msg: string) => void },
    ): boolean;
    deleteWaypoint(
        segIndex: number,
        pointIndex: number,
        options?: { onRoutingNotAvailable?: (msg: string) => void },
    ): boolean;
    insertWaypoint(
        segIndex: number,
        afterIndex: number,
        lat: number,
        lng: number,
        options?: { onRoutingNotAvailable?: (msg: string) => void },
    ): boolean;
}

export function useTrackWaypoints(ctx: WaypointEditorContext): WaypointOperations {
    const { editorMode, geometry, routing, saveUndoState, autosave, scheduleGeometryUpdates } = ctx;

    function addWaypoint(
        lat: number,
        lng: number,
        {
            onRoutingNotAvailable,
            straight,
        }: { straight?: boolean; onRoutingNotAvailable?: (msg: string) => void } = {},
    ): boolean {
        if (editorMode.value === 'view') return false;
        if (!isValidCoord(lat, lng)) return false;
        if (geometry.totalPoints.value >= MAX_TRACK_POINTS) return false;

        const seg = geometry.segments.value[geometry.activeSegmentIndex.value];
        const newPoint: LatLngTuple = [lat, lng];

        if (seg.points.length > 0) {
            const last = seg.points[seg.points.length - 1];
            const dist = haversineDistance({ lat: last[0], lng: last[1] }, { lat, lng });
            if (dist < MIN_POINT_DISTANCE_M) return false;
        }

        if (seg.points.length > 0 && !straight && routing.mode.value === 'auto') {
            if (!routing.graphReady.value && !routing.graphLoading.value) {
                routing.ensureGraphLoaded();
            }
            const lastPt = seg.points[seg.points.length - 1];
            const routeData = routing.findRouteDetailed(
                { lat: lastPt[0], lng: lastPt[1] },
                { lat, lng },
                { onNotAvailable: onRoutingNotAvailable },
            );

            if (routeData && routeData.points.length >= 2) {
                const route = routeData.points;
                if (geometry.totalPoints.value + route.length - 1 > MAX_TRACK_POINTS) {
                    onRoutingNotAvailable?.('This leg would exceed 100,000 points. Save this track and start another.');
                    return false;
                }
                saveUndoState();
                seg.surfaceTypes ??= [];
                seg.surfaceTypes.length = Math.min(seg.surfaceTypes.length, seg.points.length);
                while (seg.surfaceTypes.length < seg.points.length) seg.surfaceTypes.push(SURFACE_UNKNOWN);
                for (let i = 1; i < route.length; i++) {
                    seg.points.push(route[i]);
                    seg.surfaceTypes.push(routeData.surfaceTypes?.[i] ?? SURFACE_UNKNOWN);
                }
                seg.waypoints.push(seg.points.length - 1);
            } else {
                return false;
            }
        } else {
            saveUndoState();
            seg.points.push(newPoint);
            seg.waypoints.push(seg.points.length - 1);
            if (!seg.surfaceTypes) seg.surfaceTypes = [];
            while (seg.surfaceTypes.length < seg.points.length) {
                seg.surfaceTypes.push(SURFACE_UNKNOWN);
            }
            seg.surfaceTypes[seg.surfaceTypes.length - 1] = SURFACE_UNKNOWN;
        }

        autosave();
        scheduleGeometryUpdates();
        return true;
    }

    type EditOptions = { onRoutingNotAvailable?: (msg: string) => void };
    type Anchor = { index: number; point: LatLngTuple };

    function anchors(seg: Segment): Anchor[] {
        return [...new Set([0, ...seg.waypoints, seg.points.length - 1])]
            .filter((i) => seg.points[i])
            .sort((a, b) => a - b)
            .map((index) => ({ index, point: seg.points[index] }));
    }

    function commit(seg: Segment, points: LatLngTuple[], waypoints: number[], surfaceTypes: string[]): boolean {
        saveUndoState();
        Object.assign(seg, { points, waypoints, surfaceTypes });
        autosave();
        scheduleGeometryUpdates();
        return true;
    }

    // Preserve every unchanged leg verbatim, including earlier activity choices
    // and one-off straight legs. A failed calculation never commits a partial path.
    function connect(seg: Segment, order: Anchor[], options?: EditOptions, recalculateAll = false): boolean {
        if (!order.length) return false;
        const budget = MAX_TRACK_POINTS - geometry.totalPoints.value + seg.points.length;
        const previous = new Map<number, number>();
        if (!recalculateAll) {
            const original = anchors(seg);
            for (let i = 1; i < original.length; i++) previous.set(original[i].index, original[i - 1].index);
        }
        const points: LatLngTuple[] = [order[0].point];
        const waypoints = [0];
        const surfaceTypes = [seg.surfaceTypes?.[order[0].index] ?? SURFACE_UNKNOWN];
        for (let i = 1; i < order.length; i++) {
            const a = order[i - 1],
                b = order[i];
            if (previous.get(b.index) === a.index) {
                for (let j = a.index + 1; j <= b.index; j++) {
                    points.push(seg.points[j]);
                    surfaceTypes.push(seg.surfaceTypes?.[j] ?? SURFACE_UNKNOWN);
                }
            } else if (routing.mode.value === 'manual') {
                points.push(b.point);
                surfaceTypes.push(SURFACE_UNKNOWN);
            } else {
                const route = routing.findRouteDetailed(
                    { lat: a.point[0], lng: a.point[1] },
                    { lat: b.point[0], lng: b.point[1] },
                    { onNotAvailable: options?.onRoutingNotAvailable },
                );
                if (!route || route.points.length < 2 || points.length + route.points.length - 1 > budget)
                    return false;
                for (let j = 1; j < route.points.length; j++) {
                    points.push(j === route.points.length - 1 ? b.point : route.points[j]);
                    surfaceTypes.push(route.surfaceTypes?.[j] ?? SURFACE_UNKNOWN);
                }
            }
            if (points.length > budget) return false;
            waypoints.push(points.length - 1);
        }
        return commit(seg, points, waypoints, surfaceTypes);
    }

    function moveWaypoint(
        segIndex: number,
        pointIndex: number,
        lat: number,
        lng: number,
        options?: EditOptions,
    ): boolean {
        const seg = geometry.segments.value[segIndex];
        if (!seg?.points[pointIndex] || !isValidCoord(lat, lng)) return false;
        const order = anchors(seg);
        const anchor = order.find((item) => item.index === pointIndex);
        if (anchor && routing.mode.value === 'auto') {
            // A new index invalidates exactly the two neighbouring legs.
            anchor.index = -1;
            anchor.point = [lat, lng];
            return connect(seg, order, options);
        }
        const points = seg.points.slice();
        points[pointIndex] = [lat, lng];
        const surfaces = seg.points.map((_, i) =>
            i === pointIndex ? SURFACE_UNKNOWN : (seg.surfaceTypes?.[i] ?? SURFACE_UNKNOWN),
        );
        return commit(
            seg,
            points,
            order.map((item) => item.index),
            surfaces,
        );
    }

    function deleteWaypoint(segIndex: number, pointIndex: number, options?: EditOptions): boolean {
        const seg = geometry.segments.value[segIndex];
        if (!seg?.points[pointIndex]) return false;
        if (seg.points.length === 1) return commit(seg, [], [], []);
        const order = anchors(seg);
        if (order.some((item) => item.index === pointIndex)) {
            return connect(
                seg,
                order.filter((item) => item.index !== pointIndex),
                options,
            );
        }
        const points = seg.points.filter((_, i) => i !== pointIndex);
        const surfaces = seg.points.map((_, i) => seg.surfaceTypes?.[i] ?? SURFACE_UNKNOWN);
        surfaces.splice(pointIndex, 1);
        return commit(
            seg,
            points,
            order.map(({ index }) => (index > pointIndex ? index - 1 : index)),
            surfaces,
        );
    }

    function insertWaypoint(
        segIndex: number,
        afterIndex: number,
        lat: number,
        lng: number,
        options?: EditOptions,
    ): boolean {
        const seg = geometry.segments.value[segIndex];
        if (!seg?.points[afterIndex] || !isValidCoord(lat, lng) || geometry.totalPoints.value >= MAX_TRACK_POINTS)
            return false;
        const order = anchors(seg);
        const next = order.findIndex((item) => item.index > afterIndex);
        if (routing.mode.value === 'manual') {
            const points = seg.points.slice();
            const surfaces = seg.points.map((_, i) => seg.surfaceTypes?.[i] ?? SURFACE_UNKNOWN);
            points.splice(afterIndex + 1, 0, [lat, lng]);
            surfaces.splice(afterIndex + 1, 0, SURFACE_UNKNOWN);
            const indices = order.map(({ index }) => (index > afterIndex ? index + 1 : index));
            indices.splice(next < 0 ? order.length : next, 0, afterIndex + 1);
            return commit(seg, points, indices, surfaces);
        }
        order.splice(next < 0 ? order.length : next, 0, { index: -1, point: [lat, lng] });
        return connect(seg, order, options);
    }

    function reorderWaypoint(segIndex: number, anchor: number, direction: -1 | 1): boolean {
        const seg = geometry.segments.value[segIndex];
        if (!seg) return false;
        const order = anchors(seg);
        const from = order.findIndex((item) => item.index === anchor);
        const to = from + direction;
        if (from < 0 || !order[to]) return false;
        [order[from], order[to]] = [order[to], order[from]];
        return connect(seg, order);
    }

    function rerouteSegment(segIndex: number): boolean {
        const seg = geometry.segments.value[segIndex];
        if (!seg || seg.points.length < 2 || routing.mode.value !== 'auto') return false;
        return connect(seg, anchors(seg), undefined, true);
    }

    return { addWaypoint, moveWaypoint, deleteWaypoint, insertWaypoint, reorderWaypoint, rerouteSegment };
}
