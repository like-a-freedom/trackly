import { haversineMeters } from '@/utils/haversine';
import type { LatLngTuple } from '@/types';

export interface ProfileCoordinate {
    index: number;
    distanceKm: number;
    latlng: LatLngTuple;
}

/** Segment starts exclude the untravelled gap between disconnected route parts. */
export const buildProfileCoordinates = (
    coordinates: readonly LatLngTuple[],
    segmentStarts: readonly number[] = [],
): ProfileCoordinate[] => {
    const starts = new Set(segmentStarts);
    const result: ProfileCoordinate[] = [];
    let travelled = 0;
    let previous: LatLngTuple | null = null;
    coordinates.forEach((point, index) => {
        if (
            !point ||
            !Number.isFinite(point[0]) ||
            !Number.isFinite(point[1]) ||
            Math.abs(point[0]) > 90 ||
            Math.abs(point[1]) > 180
        ) {
            previous = null;
            return;
        }
        if (previous && !starts.has(index)) travelled += haversineMeters(previous[0], previous[1], point[0], point[1]) / 1000;
        result.push({ index, distanceKm: travelled, latlng: point });
        previous = point;
    });
    return result;
};

/** Preview samples and route vertices have different counts; align by distance. */
export const nearestProfileCoordinate = (
    points: readonly ProfileCoordinate[],
    distance: number,
    profileDistance: number,
): ProfileCoordinate | null => {
    if (!points.length || profileDistance <= 0) return null;
    const target = Math.max(0, Math.min(1, distance / profileDistance)) * points[points.length - 1]!.distanceKm;
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (points[mid]!.distanceKm < target) lo = mid + 1;
        else hi = mid;
    }
    const before = points[Math.max(0, lo - 1)]!;
    const after = points[lo]!;
    return target - before.distanceKm < after.distanceKm - target ? before : after;
};
