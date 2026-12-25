import { haversineMeters } from './haversine';

interface ProfileAxisInput {
    coordinates: readonly (readonly number[])[];
    starts: readonly number[];
    count: number;
    lengthKm: number;
    samples?: readonly unknown[];
}

export interface ProfilePosition {
    meters: number;
    coordinateIndex: number | null;
    segmentIndex: number;
    breakBefore: boolean;
}

export function sampleMeters(sample: unknown): number | undefined {
    if (!sample || typeof sample !== 'object') return;
    if ('distance_m' in sample && typeof sample.distance_m === 'number') return sample.distance_m;
    const km = Array.isArray(sample)
        ? sample[0]
        : 'dist' in sample
          ? sample.dist
          : 'distance' in sample
            ? sample.distance
            : null;
    return typeof km === 'number' && Number.isFinite(km) ? km * 1000 : undefined;
}

/** Preserve vertex order at coincident positions, including each side of a GPS gap. */
export function profileAxis({
    coordinates,
    starts,
    count,
    lengthKm,
    samples,
}: ProfileAxisInput): ProfilePosition[] {
    const boundaries = new Set(starts);
    let distance = 0;
    let segmentIndex = 0;
    const geometry = coordinates.map((point, index) => {
        const previous = coordinates[index - 1];
        if (previous && boundaries.has(index)) segmentIndex++;
        else if (previous && point && [previous[0], previous[1], point[0], point[1]].every(Number.isFinite)) {
            distance += haversineMeters(previous[0], previous[1], point[0], point[1]);
        }
        return { meters: distance, segmentIndex };
    });
    const length = lengthKm > 0 ? lengthKm * 1000 : distance;
    // The server's canonical length can use a different earth model.
    if (distance > 0) for (const point of geometry) point.meters *= length / distance;
    const explicit = samples?.length === count ? samples.map(sampleMeters) : [];
    const anchored =
        explicit.length > 0 &&
        explicit.every(
            (m, i) => m !== undefined && Number.isFinite(m) && m >= 0 && (!i || m >= (explicit[i - 1] ?? 0)),
        );
    let cursor = 0;
    let previousSegment = 0;
    return Array.from({ length: count }, (_, index) => {
        const ratio = count > 1 ? index / (count - 1) : 0;
        const aligned = geometry.length === count;
        const meters = anchored ? explicit[index]! : aligned ? geometry[index].meters : length * ratio;
        if (aligned || !distance) cursor = Math.round(ratio * Math.max(0, geometry.length - 1));
        else {
            while (cursor + 1 < geometry.length && geometry[cursor + 1].meters < meters) cursor++;
            const next = geometry[cursor + 1];
            if (next && Math.abs(next.meters - meters) < Math.abs(geometry[cursor].meters - meters)) cursor++;
            if (index === count - 1 && meters >= length) cursor = geometry.length - 1;
        }
        const segment = geometry[cursor]?.segmentIndex ?? 0;
        const breakBefore = index > 0 && previousSegment !== segment;
        previousSegment = segment;
        return { meters, coordinateIndex: geometry.length ? cursor : null, segmentIndex: segment, breakBefore };
    });
}

/** API slopes represent intervals starting at distance_m, not evenly spaced samples. */
export function slopesAtPositions(
    axis: ProfilePosition[],
    slopes: readonly { distance_m: number; slope_percent: number; length_m?: number }[],
) {
    let index = 0;
    return axis.map(({ meters }) => {
        while (index + 1 < slopes.length && slopes[index + 1].distance_m <= meters) index++;
        const interval = slopes[index];
        if (
            !interval ||
            meters < interval.distance_m ||
            (interval.length_m != null && meters > interval.distance_m + interval.length_m + 0.01)
        )
            return null;
        return Number.isFinite(interval.slope_percent) ? interval.slope_percent : null;
    });
}

export function cumulativeAscent(axis: ProfilePosition[], elevations: readonly (number | null)[]) {
    let ascent = 0;
    return axis.map((position, index) => {
        const current = elevations[index];
        const previous = elevations[index - 1];
        if (!position.breakBefore && current != null && previous != null && current > previous)
            ascent += current - previous;
        return ascent;
    });
}

/** Retain gaps in sparse sensor data so that indices stay aligned with the route. */
export function sensorValues(samples: unknown, keys: readonly string[], positiveOnly = false): (number | null)[] {
    if (!Array.isArray(samples)) return [];
    let found = false;
    const series = samples.map((sample) => {
        let value = sample;
        if (Array.isArray(sample)) value = sample[1];
        else if (sample && typeof sample === 'object') {
            const key = keys.find((key) => Number.isFinite(sample[key]));
            value = key ? sample[key] : null;
        }
        if (!Number.isFinite(value) || (positiveOnly && value <= 0)) return null;
        found = true;
        return value;
    });
    return found ? series : [];
}

export function paceValues(pace: unknown, speed: unknown): (number | null)[] {
    const recorded = sensorValues(pace, [], true);
    if (recorded.length) return recorded;
    return sensorValues(speed, [], true).map((kmh) => (kmh === null ? null : 60 / kmh));
}
