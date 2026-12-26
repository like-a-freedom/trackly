import { computed, getCurrentScope, onScopeDispose, ref, type ComputedRef } from 'vue';
import { useTracksStore } from '../stores/tracks';
import { useSearchStore } from '../stores/search';
import { useAuthStore } from '../stores/auth';
import { http } from '../http-instance';
import { readApiError, toApiError } from '../errors/apiError';
import { getSessionId, sessionHeaders } from '../utils/session';
import { LRUCache } from '../utils/lru-cache';
import type { Bounds } from '../map/MapAdapter';

interface Polyline {
    latlngs: [number, number][];
    color: string;
    properties: Record<string, unknown>;
    showTooltip: boolean;
}

interface CachedData<T> {
    data: T;
    timestamp: number;
}

const CACHE_TTL = 30000;
const HEATMAP_CACHE_TTL = 30000;

// Invalidate both datasets after a write or a viewer change.
let globalBboxCache: LRUCache<CachedData<GeoJSON.FeatureCollection>> | null = null;
let globalHeatmapCache: LRUCache<CachedData<unknown[]>> | null = null;

export function resetTracksCaches(): void {
    globalBboxCache = null;
    globalHeatmapCache = null;
}

function getBBoxCache(): LRUCache<CachedData<GeoJSON.FeatureCollection>> {
    if (!globalBboxCache) globalBboxCache = new LRUCache<CachedData<GeoJSON.FeatureCollection>>(100);
    return globalBboxCache;
}

function getHeatmapCache(): LRUCache<CachedData<unknown[]>> {
    if (!globalHeatmapCache) globalHeatmapCache = new LRUCache<CachedData<unknown[]>>(100);
    return globalHeatmapCache;
}

function getCachedTracks(bboxString: string): GeoJSON.FeatureCollection | null {
    if (!globalBboxCache) return null;
    const cached = globalBboxCache.get(bboxString);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) return cached.data;
    return null;
}

function setCachedTracks(bboxString: string, data: GeoJSON.FeatureCollection): void {
    getBBoxCache().set(bboxString, { data, timestamp: Date.now() });
}

function getCachedHeatmap(cacheKey: string): unknown[] | null {
    if (!globalHeatmapCache) return null;
    const cached = globalHeatmapCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < HEATMAP_CACHE_TTL) return cached.data;
    return null;
}

function setCachedHeatmap(cacheKey: string, data: unknown[]): void {
    getHeatmapCache().set(cacheKey, { data, timestamp: Date.now() });
}

function normalizeCategories(categories: unknown): string[] | null {
    if (!Array.isArray(categories)) return null;
    return [...categories].map((cat) => String(cat)).sort();
}

/**
 * Resolve the referrer label for a track view.
 *
 * "search" when the user just picked this track from search results (one-shot,
 * so later direct views are not mis-attributed), "link" when the page was
 * opened from another origin, otherwise "direct".
 */
function resolveViewReferrer(trackId: string): string {
    const searchStore = useSearchStore();
    if (searchStore.consumeSelectedFromSearch(trackId)) return 'search';
    return isExternalDocumentReferrer() ? 'link' : 'direct';
}

function isExternalDocumentReferrer(): boolean {
    try {
        const referrer = typeof document !== 'undefined' ? document.referrer : '';
        if (!referrer) return false;
        return new URL(referrer).origin !== window.location.origin;
    } catch {
        return false;
    }
}

interface FilterOptions {
    mine?: boolean;
    categories?: string[];
    lengthRange?: number[];
    elevationGainRange?: number[];
    slopeRange?: number[];
    zoom?: number;
    forceRefresh?: boolean;
}

function buildFilterQueryParams(options: FilterOptions = {}): URLSearchParams {
    const params = new URLSearchParams();
    if (options.mine) params.set('mine', 'true');
    const categories = normalizeCategories(options.categories);
    if (categories?.length) params.set('categories', categories.join(','));
    if (Array.isArray(options.lengthRange) && options.lengthRange.length === 2) {
        const [min, max] = options.lengthRange;
        if (typeof min === 'number') params.set('min_length', String(min));
        if (typeof max === 'number') params.set('max_length', String(max));
    }
    if (Array.isArray(options.elevationGainRange) && options.elevationGainRange.length === 2) {
        const [min, max] = options.elevationGainRange;
        if (typeof min === 'number') params.set('elevation_gain_min', String(min));
        if (typeof max === 'number') params.set('elevation_gain_max', String(max));
    }
    if (Array.isArray(options.slopeRange) && options.slopeRange.length === 2) {
        const [min, max] = options.slopeRange;
        if (typeof min === 'number') params.set('slope_min', String(min));
        if (typeof max === 'number') params.set('slope_max', String(max));
    }
    return params;
}

interface FetchTracksOptions {
    zoom?: number;
    mode?: string;
    mine?: boolean;
    forceRefresh?: boolean;
    categories?: string[];
    lengthRange?: number[];
    elevationGainRange?: number[];
    slopeRange?: number[];
}

interface UploadTrackOptions {
    file: File;
    name?: string;
    categories?: string[];
    isPublic?: boolean;
}

export function useTracks() {
    const store = useTracksStore();
    const authStore = useAuthStore();

    // The backend prefers JWT identity over the anonymous session, so cached
    // private tracks must not cross auth boundaries. The token fallback covers
    // the window before the profile has loaded.
    function currentViewerIdentity(): string {
        return authStore.user?.id ?? authStore.accessToken ?? 'anonymous';
    }

    // Per-instance controllers — each component calling useTracks() gets its own,
    // preventing cross-component abort interference.
    const tracksError = ref<string | null>(null);
    const tracksLoading = ref(true);
    let currentController: AbortController | null = null;
    let heatmapController: AbortController | null = null;

    function cancelViewportRequests() {
        currentController?.abort();
        heatmapController?.abort();
        currentController = null;
        heatmapController = null;
        tracksLoading.value = false;
    }

    function clearHeatmap() {
        heatmapController?.abort();
        heatmapController = null;
        store.heatmapPoints = [];
    }

    const detailLoadFailed = ref(false);
    let detailController: AbortController | null = null;

    function cancelTrackDetail() {
        detailController?.abort();
        detailController = null;
    }

    if (getCurrentScope()) {
        onScopeDispose(cancelViewportRequests);
        onScopeDispose(cancelTrackDetail);
    }

    const polylines: ComputedRef<Polyline[]> = computed(() => store.polylines);
    const tracksCollection: ComputedRef<GeoJSON.FeatureCollection> = computed(() => store.tracksCollection);
    const heatmapPoints: ComputedRef<unknown[]> = computed(() => store.heatmapPoints);
    const error: ComputedRef<string | null> = computed(() => store.error);

    async function fetchTracksInBounds(bounds: Bounds, options: FetchTracksOptions = {}): Promise<void> {
        store.error = null;
        if (!bounds) return;
        currentController?.abort();
        currentController = null;
        tracksError.value = null;
        tracksLoading.value = false;

        const [swLat, swLng] = bounds.sw;
        const [neLat, neLng] = bounds.ne;
        const bboxString = `${swLng},${swLat},${neLng},${neLat}`;
        const zoom = options.zoom || 12;
        const mode = options.mode || 'overview';
        const sessionId = getSessionId();
        const viewerIdentity = currentViewerIdentity();
        const filterParams = buildFilterQueryParams(options);
        const cacheKey = `${bboxString}|${zoom}|${mode}|${filterParams.toString()}|${sessionId}|${viewerIdentity}`;

        const cachedData = getCachedTracks(cacheKey);
        if (cachedData && !options.forceRefresh) {
            store.updatePolylines(cachedData);
            return;
        }

        filterParams.set('bbox', bboxString);
        filterParams.set('zoom', String(zoom));
        filterParams.set('mode', mode);

        const controller = new AbortController();
        currentController = controller;
        tracksLoading.value = true;
        try {
            const response = await http(`/api/tracks?${filterParams.toString()}`, {
                signal: controller.signal,
                headers: sessionHeaders(sessionId),
            });
            if (!response.ok) throw new Error(`Failed to fetch tracks (/api/tracks, HTTP ${response.status})`);
            const data = await response.json().catch(() => null);
            if (controller.signal.aborted || viewerIdentity !== currentViewerIdentity()) return;
            if (data?.type === 'FeatureCollection' && Array.isArray(data.features)) {
                setCachedTracks(cacheKey, data as GeoJSON.FeatureCollection);
                store.updatePolylines(data as GeoJSON.FeatureCollection);
            } else {
                throw new Error(`Invalid response from /api/tracks (HTTP ${response.status})`);
            }
        } catch (e: unknown) {
            if (controller.signal.aborted || viewerIdentity !== currentViewerIdentity() || (e instanceof Error && e.name === 'AbortError')) return;
            store.error = e instanceof Error ? e.message : 'Unknown error fetching tracks';
            tracksError.value = store.error;
            store.polylines = [];
            store.tracksCollection = { type: 'FeatureCollection', features: [] };
        } finally {
            if (currentController === controller) {
                currentController = null;
                tracksLoading.value = false;
            }
        }
    }

    async function fetchHeatmapInBounds(bounds: Bounds, options: FetchTracksOptions = {}): Promise<void> {
        store.error = null;
        if (!bounds) return;
        heatmapController?.abort();
        heatmapController = null;

        const [swLat, swLng] = bounds.sw;
        const [neLat, neLng] = bounds.ne;
        const bboxString = `${swLng},${swLat},${neLng},${neLat}`;
        const zoom = options.zoom || 12;
        const sessionId = getSessionId();
        const viewerIdentity = currentViewerIdentity();
        const filterParams = buildFilterQueryParams(options);
        const filterKey = JSON.stringify({
            zoom,
            categories: normalizeCategories(options.categories),
            lengthRange: options.lengthRange || null,
            elevationGainRange: options.elevationGainRange || null,
            slopeRange: options.slopeRange || null,
            mine: !!options.mine,
            sessionId,
            viewerIdentity,
        });
        const cacheKey = `${bboxString}|${filterKey}`;

        const cached = getCachedHeatmap(cacheKey);
        if (cached && !options.forceRefresh) {
            store.heatmapPoints = cached;
            return;
        }

        filterParams.set('bbox', bboxString);
        filterParams.set('zoom', String(zoom));

        const controller = new AbortController();
        heatmapController = controller;
        try {
            const response = await http(`/api/tracks/heatmap?${filterParams.toString()}`, {
                signal: controller.signal,
                headers: sessionHeaders(sessionId),
            });
            if (!response.ok) throw new Error('Failed to fetch heatmap data');
            const data = await response.json();
            if (controller.signal.aborted || viewerIdentity !== currentViewerIdentity()) return;
            const points = Array.isArray(data) ? data : data?.points;
            if (Array.isArray(points)) {
                store.heatmapPoints = points;
                setCachedHeatmap(cacheKey, points);
            } else {
                store.heatmapPoints = [];
            }
        } catch (e: unknown) {
            if (controller.signal.aborted || viewerIdentity !== currentViewerIdentity() || (e instanceof Error && e.name === 'AbortError')) return;
            store.error = e instanceof Error ? e.message : 'Unknown error fetching heatmap data';
            store.heatmapPoints = [];
        } finally {
            if (heatmapController === controller) heatmapController = null;
        }
    }

    async function uploadTrack({ file, name, categories, isPublic }: UploadTrackOptions): Promise<unknown> {
        store.error = null;
        const formData = new FormData();
        formData.append('file', file);
        if (name) formData.append('name', name);
        if (categories?.length) formData.append('categories', categories.join(','));
        formData.append('session_id', getSessionId());
        if (isPublic !== undefined) formData.append('is_public', isPublic.toString());

        try {
            const response = await http('/api/tracks/upload', { method: 'POST', body: formData });
            if (!response.ok) {
                if (response.status === 409) {
                    const duplicate = await response.clone().json().catch(() => null);
                    if (duplicate && typeof duplicate === 'object' && 'existing_track_id' in duplicate) {
                        const id = typeof duplicate.existing_track_id === 'string' ? duplicate.existing_track_id : null;
                        return {alreadyExists:true,id,url:id ? `/track/${id}` : null};
                    }
                }
                throw await readApiError(response, {method:'POST',path:'/api/tracks/upload'});
            }
            return await response.json();
        } catch (e: unknown) {
            const failure = toApiError(e, {method:'POST',path:'/api/tracks/upload'});
            throw failure;
        }
    }

    function checkTrackDuplicate(): { alreadyExists: boolean } {
        return { alreadyExists: false };
    }

    async function fetchTrackDetail(id: string, zoom: number | null = null, mode: string = 'detail'): Promise<unknown> {
        store.error = null;
        cancelTrackDetail();
        detailLoadFailed.value = false;
        if (!id) return null;
        const viewer = currentViewerIdentity();
        const controller = new AbortController();
        detailController = controller;
        let status: number | undefined;
        try {
            let endpoint = `/api/tracks/${id}`;
            const params = new URLSearchParams();
            if (zoom !== null) params.append('zoom', zoom.toString());
            if (mode) params.append('mode', mode);
            // View attribution: label for track_views_total (direct | search | link).
            // Without it the backend defaults the label to "direct".
            params.append('referrer', resolveViewReferrer(id));
            endpoint += `?${params.toString()}`;

            // Session header lets the backend attribute the view heartbeat.
            const response = await http(endpoint, { headers: sessionHeaders(getSessionId()), signal: controller.signal });
            status = response.status;
            if (!response.ok) throw new Error(`Failed to fetch track detail: ${response.status}`);
            const data = await response.json();
            if (controller.signal.aborted || viewer !== currentViewerIdentity()) return null;
            const track = store.processTrackData(data);
            detailLoadFailed.value = !track;
            return track;
        } catch (e: unknown) {
            if (controller.signal.aborted || viewer !== currentViewerIdentity()) return null;
            // Invalid links and private tracks should not disclose whether the track exists.
            detailLoadFailed.value = ![400, 401, 403, 404, 410].includes(status ?? 0);
            store.error = e instanceof Error ? e.message : 'Unknown error fetching track detail';
            return null;
        } finally {
            if (detailController === controller) detailController = null;
        }
    }

    async function updateTrackCategories(id: string, categories: string[]): Promise<boolean> {
        store.error = null;
        try {
            const response = await http(`/api/tracks/${id}/categories`, {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ session_id: getSessionId(), categories })
            });
            if (!response.ok) throw await readApiError(response, {method:'PATCH',path:`/api/tracks/${id}/categories`});
            store.updateTrackInPolylines(id, { categories });
            return true;
        } catch (e: unknown) {
            const failure = toApiError(e, {method:'PATCH',path:`/api/tracks/${id}/categories`});
            throw failure;
        }
    }

    async function updateTrackDistanceMarkers(id: string, enabled: boolean): Promise<boolean> {
        store.error = null;
        try {
            const response = await http(`/api/tracks/${id}/distance-markers`, {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ distance_markers_enabled: !!enabled, session_id: getSessionId() })
            });
            if (!response.ok) throw await readApiError(response, {method:'PATCH',path:`/api/tracks/${id}/distance-markers`});
            store.updateTrackInPolylines(id, { distance_markers_enabled: !!enabled });
            return true;
        } catch (e: unknown) {
            const failure = toApiError(e, {method:'PATCH',path:`/api/tracks/${id}/distance-markers`});
            store.error = failure.message;
            throw failure;
        }
    }

    async function updateTrackVisibility(id: string, isPublic: boolean): Promise<unknown> {
        store.error = null;
        try {
            const response = await http(`/api/tracks/${id}/visibility`, {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ is_public: isPublic, session_id: getSessionId() })
            });
            if (!response.ok) throw await readApiError(response, {method:'PATCH',path:`/api/tracks/${id}/visibility`});
            store.updateTrackInPolylines(id, { is_public: isPublic });
            return await response.json();
        } catch (e: unknown) {
            const failure = toApiError(e, {method:'PATCH',path:`/api/tracks/${id}/visibility`});
            store.error = failure.message;
            throw failure;
        }
    }

    return {
        polylines,
        tracksCollection,
        heatmapPoints,
        error,
        tracksError,
        tracksLoading,
        fetchTracksInBounds,
        fetchHeatmapInBounds,
        cancelViewportRequests,
        currentViewerIdentity,
        clearViewport() {
            cancelViewportRequests();
            store.updatePolylines({ type: 'FeatureCollection', features: [] });
            store.heatmapPoints = [];
            tracksError.value = null;
        },
        removeTrack: store.removeTrack,
        clearHeatmap,
        uploadTrack,
        checkTrackDuplicate,
        fetchTrackDetail,
        detailLoadFailed,
        cancelTrackDetail,
        processTrackData: (d: Parameters<typeof store.processTrackData>[0]) => store.processTrackData(d),
        updateTrackInPolylines: (id: string, u: Record<string, unknown>) => store.updateTrackInPolylines(id, u),
        updateTrackCategories,
        updateTrackDistanceMarkers,
        updateTrackVisibility,
    };
}
