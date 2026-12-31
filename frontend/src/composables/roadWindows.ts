export type RoadPoint = readonly [number, number];

export function covers(bounds: number[], points: RoadPoint[]) {
    const [south, west, north, east] = bounds;
    return points.every(([lat, lon]) => lat >= south && lat <= north && lon >= west && lon <= east);
}

export type Area = [south: number, west: number, north: number, east: number];

// Round outwards and keep the 500 m snap radius inside the requested area.
function paddedBox([s, w, n, e]: Area): Area {
    const longitudePad = 0.005 / Math.max(0.01, Math.cos((Math.max(Math.abs(s), Math.abs(n)) * Math.PI) / 180));
    const low = (x: number) => Math.floor(x * 200 + 1e-9) / 200;
    const high = (x: number) => Math.ceil(x * 200 - 1e-9) / 200;
    return [
        Math.max(-90, low(s - 0.005)),
        Math.max(-180, low(w - longitudePad)),
        Math.min(90, high(n + 0.005)),
        Math.min(180, high(e + longitudePad)),
    ];
}

function include([s, w, n, e]: Area, [lat, lon]: RoadPoint): Area {
    return [Math.min(s, lat), Math.min(w, lon), Math.max(n, lat), Math.max(e, lon)];
}

function singleton([lat, lon]: RoadPoint): Area {
    return [lat, lon, lat, lon];
}

// Windows overlap at their padded ends. Interpolation only selects data,
// never artificial route anchors. Neighbouring short legs share one request.
export function roadAreas(points: RoadPoint[]): Area[] {
    if (!points.length || points.some(([lat, lon]) => !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180))) return [];
    const areas = new Map<string, Area>();
    const span = 0.12;
    let box = singleton(points[0]);
    function flush() {
        const area = paddedBox(box);
        areas.set(area.join(','), area);
    }
    function leg(from: RoadPoint, to: RoadPoint) {
        const dy = to[0] - from[0],
            dx = to[1] - from[1];
        const count = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / span);
        let previous = from;
        for (let i = 1; i <= count; i++) {
            const point: RoadPoint = [from[0] + (dy * i) / count, from[1] + (dx * i) / count];
            const next = include(box, point);
            if (Math.max(next[2] - next[0], next[3] - next[1]) > span + 1e-9) {
                flush();
                box = include(singleton(previous), point);
            } else box = next;
            previous = point;
        }
    }
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
            b = points[i];
        const delta = Math.abs(b[1] - a[1]);
        if (delta <= 180) {
            leg(a, b);
            continue;
        }
        const edge = a[1] > 0 ? 180 : -180;
        const ratio = delta === 360 ? 0 : Math.abs(edge - a[1]) / (360 - delta);
        const lat = a[0] + (b[0] - a[0]) * ratio;
        leg(a, [lat, edge]);
        flush();
        box = singleton([lat, -edge]);
        leg([lat, -edge], b);
    }
    flush();
    return [...areas.values()];
}

export function splitArea([s, w, n, e]: Area): [Area, Area] | null {
    if (Math.max(n - s, e - w) <= 0.005001) return null;
    if (n - s > e - w) {
        const mid = (s + n) / 2;
        return [
            [s, w, mid, e],
            [mid, w, n, e],
        ];
    }
    const mid = (w + e) / 2;
    return [
        [s, w, n, mid],
        [s, mid, n, e],
    ];
}
