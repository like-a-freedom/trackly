import { buildArea } from './roadArea';
import { covers, roadAreas, type Area, type RoadPoint } from './roadWindows';
import { ref, type Ref } from 'vue';
import { openDB, type IDBPDatabase } from 'idb';
import { haversineDistance } from '../utils/haversine';
import type { Coordinates } from '@/types';

const GRAPH_DB_NAME = 'fast-paths-graphs';
const GRAPH_STORE = 'graphs';
const GRAPH_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
const MAX_SNAP_DISTANCE_M = 500;
const DEFAULT_CELL_SIZE_DEG = 0.01; // ~1.1km
const GRAPH_REGION = import.meta.env.VITE_FAST_PATHS_REGION || 'default';
const GRAPH_VERSION = import.meta.env.VITE_FAST_PATHS_GRAPH_VERSION || 'v1';
const GRAPH_BASE_URL = import.meta.env.VITE_FAST_PATHS_GRAPH_BASE_URL || '/graphs';
const GRAPH_MANIFEST_URL = import.meta.env.VITE_FAST_PATHS_MANIFEST_URL || `${GRAPH_BASE_URL}/manifest.json`;
const WASM_MODULE_URL = import.meta.env.VITE_FAST_PATHS_WASM_URL || '/wasm/fast_paths_wasm.js';
const SURFACE_TYPES: Record<number, string> = {
    0: 'unknown',
    1: 'asphalt',
    2: 'gravel',
    3: 'ground',
    4: 'path',
};

interface SpatialIndex {
    cells: Map<string, number[]>;
    cellSize: number;
}

interface SnappedNode {
    nodeId: number;
    lat: number;
    lng: number;
    dist: number;
}

interface RouteResult {
    points: [number, number][];
    nodeIds: number[] | null;
}

interface RouteMetrics {
    snapMs: number;
    routeMs: number;
    totalMs: number;
}

interface GraphFiles {
    graph: string;
    nodes: string;
    nodes_format: string;
    version: string;
    surfaces: string | null;
    surfaces_format: string;
}

interface GraphData {
    coverage: { name: string; bounds: number[] } | null;
    graphBytes: ArrayBuffer;
    nodeBytes: ArrayBuffer;
    nodesFormat: string;
    surfacesBytes: ArrayBuffer | null;
    surfacesFormat: string;
}

interface CachedGraphData {
    graphBytes: ArrayBuffer;
    nodeBytes: ArrayBuffer;
    nodesFormat: string;
    surfacesBytes: ArrayBuffer | null;
    surfacesFormat: string;
    timestamp: number;
    version: string;
}

// WASM module type (simplified)
interface WasmModule {
    FastPathsRouter?: new (graphBytes: Uint8Array) => {
        calc_path(from: number, to: number): number[];
    };
    default?: () => Promise<void>;
}

function getCellKey(lat: number, lng: number, cellSize: number): string {
    return `${Math.floor(lat / cellSize)}:${Math.floor(lng / cellSize)}`;
}

function buildSpatialIndex(coords: Float32Array | Float64Array, cellSize: number = DEFAULT_CELL_SIZE_DEG): SpatialIndex {
    const cells = new Map<string, number[]>();
    for (let i = 0; i < coords.length; i += 2) {
        const lat = coords[i] ?? 0;
        const lng = coords[i + 1] ?? 0;
        const key = getCellKey(lat, lng, cellSize);
        if (!cells.has(key)) {
            cells.set(key, []);
        }
        cells.get(key)!.push(i / 2);
    }
    return { cells, cellSize };
}

function parseNodeCoords(buffer: ArrayBuffer, format: string): Float32Array | Float64Array {
    if (format === 'f64') {
        return new Float64Array(buffer);
    }
    return new Float32Array(buffer);
}

function parseSurfaceData(buffer: ArrayBuffer | null, format: string): Uint8Array | Uint16Array | null {
    if (!buffer) return null;
    if (format === 'u16') {
        return new Uint16Array(buffer);
    }
    return new Uint8Array(buffer);
}

function nowMs(): number {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
        return performance.now();
    }
    return Date.now();
}

async function openGraphDb(): Promise<IDBPDatabase> {
    return openDB(GRAPH_DB_NAME, 1, {
        upgrade(db) {
            if (!db.objectStoreNames.contains(GRAPH_STORE)) {
                db.createObjectStore(GRAPH_STORE);
            }
        },
    });
}

async function fetchManifest(): Promise<Record<string, unknown> | null> {
    try {
        const resp = await fetch(GRAPH_MANIFEST_URL);
        if (!resp.ok) return null;
        return await resp.json() as Record<string, unknown>;
    } catch {
        return null;
    }
}

async function fetchArrayBufferWithProgress(
    url: string,
    onProgress: ((pct: number) => void) | null,
    startPct: number,
    endPct: number
): Promise<ArrayBuffer> {
    const resp = await fetch(url);
    if (!resp.ok) {
        throw new Error('Failed to load routing graph data');
    }

    const total = Number(resp.headers.get('content-length') || 0);
    if (!resp.body || !total) {
        const buf = await resp.arrayBuffer();
        if (onProgress) onProgress(endPct);
        return buf;
    }

    const reader = resp.body.getReader();
    let received = 0;
    const chunks: Uint8Array[] = [];

    for (; ;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.length;
        if (onProgress) {
            const ratio = Math.min(1, received / total);
            onProgress(startPct + (endPct - startPct) * ratio);
        }
    }

    const buffer = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
        buffer.set(chunk, offset);
        offset += chunk.length;
    }

    if (onProgress) onProgress(endPct);
    return buffer.buffer;
}

function resolveGraphFiles({ mode, manifest }: { mode: string; manifest: Record<string, unknown> | null }): GraphFiles {
    const graphs = manifest?.graphs as Record<string, Record<string, GraphFiles>> | undefined;
    if (graphs?.[GRAPH_REGION]?.[mode]) {
        return graphs[GRAPH_REGION][mode];
    }

    const graphFile = `${GRAPH_REGION}_${mode}_${GRAPH_VERSION}.bin`;
    const nodesFile = `${GRAPH_REGION}_${mode}_${GRAPH_VERSION}_nodes.bin`;
    return {
        graph: graphFile,
        nodes: nodesFile,
        nodes_format: 'f32',
        version: GRAPH_VERSION,
        surfaces: null,
        surfaces_format: 'u8',
    };
}

function manifestCoverage(manifest: Record<string, unknown> | null) {
    const rawCoverage = manifest?.coverage as { name?: unknown; bounds?: unknown } | undefined;
    return typeof rawCoverage?.name === 'string' && Array.isArray(rawCoverage.bounds) && rawCoverage.bounds.length === 4 && rawCoverage.bounds.every(n => typeof n === 'number' && Number.isFinite(n))
        ? { name: rawCoverage.name, bounds: rawCoverage.bounds as number[] } : null;
}

async function loadGraphData(mode: string, onProgress: ((pct: number) => void) | null, manifest: Record<string, unknown> | null = null): Promise<GraphData> {
    const db = await openGraphDb();
    const coverage = manifestCoverage(manifest);
    const files = resolveGraphFiles({ mode, manifest });
    const cacheKey = `${GRAPH_REGION}_${mode}_${files.version || GRAPH_VERSION}`;
    const cached = await db.get(GRAPH_STORE, cacheKey) as CachedGraphData | undefined;

    if (
        cached &&
        cached.timestamp &&
        Date.now() - cached.timestamp < GRAPH_TTL_MS &&
        cached.version === (files.version || GRAPH_VERSION)
    ) {
        if (onProgress) onProgress(100);
        return {
            coverage,
            graphBytes: cached.graphBytes,
            nodeBytes: cached.nodeBytes,
            nodesFormat: cached.nodesFormat || files.nodes_format || 'f32',
            surfacesBytes: cached.surfacesBytes || null,
            surfacesFormat: cached.surfacesFormat || files.surfaces_format || 'u8',
        };
    }

    const graphUrl = files.graph.startsWith('http')
        ? files.graph
        : `${GRAPH_BASE_URL}/${files.graph}`;
    const nodesUrl = files.nodes.startsWith('http')
        ? files.nodes
        : `${GRAPH_BASE_URL}/${files.nodes}`;

    const surfaceUrl = files.surfaces
        ? (files.surfaces.startsWith('http')
            ? files.surfaces
            : `${GRAPH_BASE_URL}/${files.surfaces}`)
        : null;

    const [graphBytes, nodeBytes, surfacesBytes] = await Promise.all([
        fetchArrayBufferWithProgress(graphUrl, onProgress, 0, 70),
        fetchArrayBufferWithProgress(nodesUrl, onProgress, 70, surfaceUrl ? 90 : 100),
        surfaceUrl
            ? fetchArrayBufferWithProgress(surfaceUrl, onProgress, 90, 100)
            : Promise.resolve(null),
    ]);

    await db.put(
        GRAPH_STORE,
        {
            graphBytes,
            nodeBytes,
            nodesFormat: files.nodes_format || 'f32',
            surfacesBytes,
            surfacesFormat: files.surfaces_format || 'u8',
            timestamp: Date.now(),
            version: files.version || GRAPH_VERSION,
        } as CachedGraphData,
        cacheKey
    );

    return {
        coverage,
        graphBytes,
        nodeBytes,
        nodesFormat: files.nodes_format || 'f32',
        surfacesBytes,
        surfacesFormat: files.surfaces_format || 'u8',
    };
}

let wasmModulePromise: Promise<WasmModule> | null = null;

// Reset function for test isolation
export function resetWasmCache(): void {
    wasmModulePromise = null;
}

async function loadWasmModule(): Promise<WasmModule> {
    if (!wasmModulePromise) {
        // An absolute URL keeps Vite from treating this generated public module as source.
        const moduleUrl = new URL(WASM_MODULE_URL, window.location.href).href;
        wasmModulePromise = import(/* @vite-ignore */ moduleUrl).then(async (mod) => {
            if (typeof mod.default === 'function') {
                await mod.default();
            }
            return mod as WasmModule;
        });
    }
    return wasmModulePromise;
}

type RoutingMode = 'manual' | 'auto';
type RoutingProfile = 'hiking' | 'walking' | 'running' | 'cycling' | 'mtb' | 'driving';

interface UseRoutingOptions {
    autoLoad?: boolean;
    loadWasm?: typeof loadWasmModule;
    loadGraph?: typeof loadGraphData;
}

export function useRouting({ autoLoad = true, loadWasm = loadWasmModule, loadGraph }: UseRoutingOptions = {}) {
    /** Current routing mode: 'manual' | 'auto' */
    const mode: Ref<RoutingMode> = ref('auto');

    /** Current routing profile */
    const profile: Ref<RoutingProfile> = ref('hiking');

    /** Whether the WASM routing graph is loaded and ready. */
    const graphReady: Ref<boolean> = ref(false);
    const graphCoverage = ref<{ name: string; bounds: number[] } | null>(null);

    /** Whether the graph is currently loading. */
    const graphLoading: Ref<boolean> = ref(false);

    /** Last graph error message, if any. */
    const graphError: Ref<string | null> = ref(null);

    /** Graph download progress (0-100). */
    const graphProgress: Ref<number> = ref(0);

    /**
     * Turn a graph load failure into copy a user can act on.
     *
     * The thrown value is usually a module-resolution or fetch failure whose
     * message is a URL or a stack frame. Showing it verbatim puts debugging
     * noise in the status bar, so each shape maps to one plain sentence and
     * anything unrecognised falls back to a general message.
     */
    function describeGraphError(e: unknown): string {
        const raw = e instanceof Error ? e.message : String(e ?? '');
        if (/dynamically imported module|Failed to fetch|Importing a module script failed/i.test(raw)) {
            return 'Routing data is missing. Reload to try again, or draw the route manually.';
        }
        if (/out of memory|allocation/i.test(raw)) {
            return 'Not enough memory to load routing data. Draw the route manually.';
        }
        if (!raw) {
            return 'Routing is currently unavailable';
        }
        return 'Routing is currently unavailable. Draw the route manually.';
    }

    /** Last routing timing metrics. */
    const lastRouteMetrics: Ref<RouteMetrics> = ref({ snapMs: 0, routeMs: 0, totalMs: 0 });

    let router: { free?(): void; calc_path(from: number, to: number): number[] } | null = null;
    let nodeCoords: Float32Array | Float64Array | null = null;
    let spatialIndex: SpatialIndex | null = null;
    let surfaceByNode: Uint8Array | Uint16Array | null = null;
    let loadGeneration = 0;

    let manifest: Record<string, unknown> | null = null;
    let center: RoadPoint | undefined;
    let lastAreas: Area[] = [];
    let pendingArea: AbortController | undefined;
    const areaError = ref('');
    const onDemand = ref(false);

    function cancelArea() {
        if (!pendingArea) return;
        pendingArea.abort();
        pendingArea = undefined;
        loadGeneration++;
        graphLoading.value = false;
    }

    function prepareRoads(points: RoadPoint[]) {
        if (mode.value !== 'auto' || graphLoading.value || !points.length) return;
        const local = manifestCoverage(manifest);
        if (graphError.value && (!local || covers(local.bounds, points))) return;
        if (graphReady.value) {
            if (onDemand.value) {
                if (lastAreas.some(area => covers(area, points))) return;
                // The queue replays a pending click when its graph arrives. A
                // long leg spans several windows, so no single one covers it.
                const windows = roadAreas(points);
                const sameWindows = windows.length === lastAreas.length &&
                    windows.every((area, i) => area.every((edge, j) => edge === lastAreas[i][j]));
                if (sameWindows) return;
            }
            if (!onDemand.value && (!graphCoverage.value || covers(graphCoverage.value.bounds, points))) return;
        }
        return ensureGraphLoaded(points);
    }

    async function ensureGraphLoaded(points?: RoadPoint[]): Promise<void> {
        if ((!points && graphReady.value) || graphLoading.value) return;
        if (typeof fetch !== 'function') return;
        const generation = ++loadGeneration;
        const requestedProfile = profile.value;
        const request = points ? new AbortController() : undefined;
        pendingArea = request;
        let areas: Area[] = [];

        areaError.value = '';
        graphLoading.value = true;
        graphError.value = null;
        graphProgress.value = 0;

        const updateProgress = (value: number) => {
            if (generation !== loadGeneration) return;
            if (typeof value !== 'number') return;
            const next = Math.max(graphProgress.value, Math.min(100, Math.round(value)));
            graphProgress.value = next;
        };

        try {
            const wasm = await loadWasm();
            if (generation !== loadGeneration) return;
            if (!wasm?.FastPathsRouter) {
                throw new Error('Routing WASM module is unavailable');
            }

            if (!loadGraph && !manifest) {
                const loaded = await fetchManifest();
                if (generation !== loadGeneration) return;
                manifest = loaded;
            }
            const bundled = manifestCoverage(manifest);
            const requested = points ?? (center ? [center] : []);
            const outside = bundled && !covers(bundled.bounds, requested);
            let data: GraphData;
            if (outside || (points && !manifest && !loadGraph)) {
                if (!points || !request) {
                    onDemand.value = true;
                    return;
                }
                const known = lastAreas.find(area => covers(area, points));
                areas = known ? [known] : roadAreas(points);
                if (!areas.length) {
                    areaError.value = 'Invalid route coordinates.';
                    return;
                }
                const pack = await buildArea(areas, requestedProfile, request.signal, updateProgress);
                if (generation !== loadGeneration) return;
                data = {
                    graphBytes: pack.graph.buffer,
                    nodeBytes: pack.nodes.buffer,
                    nodesFormat: 'f64',
                    surfacesBytes: null,
                    surfacesFormat: 'u8',
                    coverage: { name: 'OpenStreetMap', bounds: areas[0] },
                };
            } else {
                data = loadGraph
                    ? await loadGraph(requestedProfile, updateProgress)
                    : await loadGraphData(requestedProfile, updateProgress, manifest);
            }
            if (generation !== loadGeneration) return;
            const graphArray = new Uint8Array(data.graphBytes);
            const coords = parseNodeCoords(data.nodeBytes, data.nodesFormat);
            const index = buildSpatialIndex(coords);
            const next = new wasm.FastPathsRouter(graphArray);
            router?.free?.();
            router = next;
            graphCoverage.value = data.coverage;
            nodeCoords = coords;
            spatialIndex = index;
            surfaceByNode = parseSurfaceData(data.surfacesBytes, data.surfacesFormat);
            onDemand.value = areas.length > 0;
            lastAreas = areas;
            if (points) center = points[0];
            graphReady.value = true;
            graphProgress.value = 100;
        } catch (e: unknown) {
            if (generation !== loadGeneration) return;
            if (areas.length) {
                areaError.value = e instanceof Error && e.message === 'empty'
                    ? 'No roads for this activity here. Try another point or draw straight.'
                    : e instanceof Error && e.message === 'dense'
                        ? 'Too many roads. Choose a closer point.'
                        : 'Could not load roads here. Try again or draw straight.';
                return;
            }
            graphReady.value = false;
            // Never surface the raw JS message. A failed dynamic import of the
            // WASM bundle reads as "Failed to fetch dynamically imported
            // module: http://localhost:81/wasm/fast_paths_wasm.js?import",
            // which tells the user nothing they can act on.
            graphError.value = describeGraphError(e);
            graphProgress.value = 0;
        } finally {
            if (generation === loadGeneration) {
                pendingArea = undefined;
                graphLoading.value = false;
            }
        }
    }

    function snapToNode(lat: number, lng: number, maxDistanceM: number = MAX_SNAP_DISTANCE_M): SnappedNode | null {
        if (!nodeCoords || !spatialIndex) return null;
        const { cells, cellSize } = spatialIndex;
        const maxCellOffset = Math.ceil((maxDistanceM / 111000) / cellSize);
        const longitudeScale = Math.max(0.01, Math.cos(lat * Math.PI / 180));
        const maxLongitudeOffset = Math.ceil(maxDistanceM / (111000 * cellSize * longitudeScale));
        const baseLat = Math.floor(lat / cellSize);
        const baseLng = Math.floor(lng / cellSize);

        let best: SnappedNode | null = null;
        let bestDist = Infinity;

        for (let dx = -maxCellOffset; dx <= maxCellOffset; dx++) {
            for (let dy = -maxLongitudeOffset; dy <= maxLongitudeOffset; dy++) {
                const key = `${baseLat + dx}:${baseLng + dy}`;
                const candidates = cells.get(key);
                if (!candidates) continue;

                for (const nodeId of candidates) {
                    const nLat = nodeCoords[nodeId * 2] ?? 0;
                    const nLng = nodeCoords[nodeId * 2 + 1] ?? 0;
                    const dist = haversineDistance({ lat, lng }, { lat: nLat, lng: nLng });
                    if (dist < bestDist) {
                        bestDist = dist;
                        best = { nodeId, lat: nLat, lng: nLng, dist };
                    }
                }
            }
        }

        if (!best || best.dist > maxDistanceM) return null;
        return best;
    }

    function getSurfaceTypeForNode(nodeId: number): string {
        if (!surfaceByNode || typeof nodeId !== 'number') return 'unknown';
        const code = surfaceByNode[nodeId] ?? 0;
        return SURFACE_TYPES[code] || 'unknown';
    }

    function buildSurfaceTypes(nodeIds: number[] | null): string[] | null {
        if (!surfaceByNode || !Array.isArray(nodeIds)) return null;
        return nodeIds.map((nodeId) => getSurfaceTypeForNode(nodeId));
    }

    function buildRoute(
        from: Coordinates,
        to: Coordinates,
        { onNotAvailable }: { onNotAvailable?: (msg: string) => void } = {}
    ): RouteResult | null {
        const totalStart = nowMs();
        if (mode.value === 'manual') {
            lastRouteMetrics.value = { snapMs: 0, routeMs: 0, totalMs: 0 };
            return {
                points: [
                    [from.lat, from.lng],
                    [to.lat, to.lng],
                ],
                nodeIds: null,
            };
        }

        if (!graphReady.value || !router || !nodeCoords) {
            if (typeof onNotAvailable === 'function') {
                onNotAvailable(
                    graphError.value ||
                    'Auto-routing is unavailable. Retry loading or draw straight.'
                );
            }
            return null;
        }

        const snapStart = nowMs();
        const coverage = graphCoverage.value;
        if (coverage) {
            const [south, west, north, east] = coverage.bounds;
            if ([from, to].some(point => onDemand.value
                ? !lastAreas.some(area => covers(area, [[point.lat, point.lng]]))
                : point.lat < south || point.lat > north || point.lng < west || point.lng > east)) {
                onNotAvailable?.(`Road routing only covers ${coverage.name}.`);
                return null;
            }
        }
        const snappedFrom = snapToNode(from.lat, from.lng);
        const snappedTo = snapToNode(to.lat, to.lng);
        const snapMs = nowMs() - snapStart;

        if (!snappedFrom || !snappedTo) {
            if (typeof onNotAvailable === 'function') {
                onNotAvailable(
                    'Choose a point closer to a road or trail.'
                );
            }
            return null;
        }

        const routeStart = nowMs();
        const nodeIds = router.calc_path(snappedFrom.nodeId, snappedTo.nodeId);
        if (!nodeIds || nodeIds.length === 0) {
            if (typeof onNotAvailable === 'function') {
                onNotAvailable(
                    'No connecting route. Try adding a point between them.'
                );
            }
            lastRouteMetrics.value = {
                snapMs,
                routeMs: nowMs() - routeStart,
                totalMs: nowMs() - totalStart,
            };
            return null;
        }

        const routePoints: [number, number][] = [];
        for (const nodeId of nodeIds) {
            const idx = nodeId * 2;
            if (idx + 1 >= nodeCoords.length) continue;
            routePoints.push([nodeCoords[idx] ?? 0, nodeCoords[idx + 1] ?? 0]);
        }

        const routeMs = nowMs() - routeStart;
        const totalMs = nowMs() - totalStart;
        lastRouteMetrics.value = { snapMs, routeMs, totalMs };

        if (totalMs > 50 || routeMs > 1) {
            console.warn(
                `[Routing] Slow route: snap ${snapMs.toFixed(2)}ms, ` +
                `route ${routeMs.toFixed(2)}ms, total ${totalMs.toFixed(2)}ms`
            );
        }

        if (routePoints.length < 2) {
            if (typeof onNotAvailable === 'function') {
                onNotAvailable(
                    'No connecting route. Try adding a point between them.'
                );
            }
            return null;
        }

        return { points: routePoints, nodeIds };
    }

    function findRoute(
        from: Coordinates,
        to: Coordinates,
        { onNotAvailable }: { onNotAvailable?: (msg: string) => void } = {}
    ): [number, number][] | null {
        const result = buildRoute(from, to, { onNotAvailable });
        return result ? result.points : null;
    }

    function findRouteDetailed(
        from: Coordinates,
        to: Coordinates,
        { onNotAvailable }: { onNotAvailable?: (msg: string) => void } = {}
    ): { points: [number, number][]; surfaceTypes: string[] } | null {
        const result = buildRoute(from, to, { onNotAvailable });
        if (!result) return null;
        const surfaceTypes = buildSurfaceTypes(result.nodeIds) ||
            result.points.map(() => 'unknown');
        return { points: result.points, surfaceTypes };
    }

    function snapToPoint(
        lat: number,
        lng: number,
        { maxDistanceM = MAX_SNAP_DISTANCE_M }: { maxDistanceM?: number } = {}
    ): { lat: number; lng: number; dist: number } | null {
        if (!graphReady.value || !router || !nodeCoords) return null;
        const snapped = snapToNode(lat, lng, maxDistanceM);
        if (!snapped) return null;
        return { lat: snapped.lat, lng: snapped.lng, dist: snapped.dist };
    }

    function setMode(newMode: string): void {
        if (newMode === 'manual' || newMode === 'auto') {
            if (newMode === 'manual') cancelArea();
            mode.value = newMode;
            if (newMode === 'auto' && autoLoad) {
                ensureGraphLoaded();
            }
        }
    }

    function toggleMode(): void {
        setMode(mode.value === 'manual' ? 'auto' : 'manual');
    }

    function setProfile(newProfile: string): void {
        const validProfiles: RoutingProfile[] = ['hiking', 'walking', 'running', 'cycling', 'mtb', 'driving'];
        if (validProfiles.includes(newProfile as RoutingProfile)) {
            if (newProfile === profile.value) return;
            cancelArea();
            loadGeneration++;
            graphCoverage.value = null;
            router?.free?.();
            graphReady.value = false;
            graphLoading.value = false;
            graphProgress.value = 0;
            graphError.value = null;
            router = null;
            nodeCoords = null;
            spatialIndex = null;
            surfaceByNode = null;
            profile.value = newProfile as RoutingProfile;
            if (mode.value === 'auto' && autoLoad) {
                graphReady.value = false;
                graphProgress.value = 0;
                ensureGraphLoaded();
            }
        }
    }

    function initialize(initialCenter?: RoadPoint): void {
        center = initialCenter;
        if (autoLoad && mode.value === 'auto') {
            ensureGraphLoaded();
        }
    }

    function __setTestGraph({
        testRouter,
        testNodeCoords,
        testSurfaceTypes
    }: {
        testRouter: { calc_path(from: number, to: number): number[] };
        testNodeCoords: Float32Array | Float64Array;
        testSurfaceTypes: Uint8Array | Uint16Array | null;
    }): void {
        router = testRouter;
        nodeCoords = testNodeCoords;
        spatialIndex = testNodeCoords ? buildSpatialIndex(testNodeCoords) : null;
        surfaceByNode = testSurfaceTypes || null;
        graphReady.value = !!(router && nodeCoords);
    }

    return {
        mode,
        profile,
        graphReady,
        graphCoverage,
        graphLoading,
        graphError,
        graphProgress,
        lastRouteMetrics,
        findRoute,
        findRouteDetailed,
        snapToPoint,
        setMode,
        toggleMode,
        setProfile,
        initialize,
        ensureGraphLoaded,
        prepareRoads,
        cancelArea,
        areaError,
        onDemand,
        __setTestGraph,
    };
}
