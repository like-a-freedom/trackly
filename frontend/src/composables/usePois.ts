import { getCurrentScope, onScopeDispose, ref, type Ref } from 'vue';
import { http } from '../http-instance';
import { getSessionId, sessionHeaders } from '../utils/session';
import type { Poi } from '@/types';

/**
 * Composable for managing POIs (Points of Interest)
 */
export function usePois() {
    const pois: Ref<Poi[]> = ref([]);
    const loading: Ref<boolean> = ref(false);
    const error: Ref<string | null> = ref(null);
    let generation = 0;
    let controller: AbortController | null = null;

    function beginRequest(): { request: number; signal: AbortSignal } {
        controller?.abort();
        controller = new AbortController();
        loading.value = true;
        error.value = null;
        return { request: ++generation, signal: controller.signal };
    }

    /**
     * Fetch POIs for a specific track
     * @param trackId - UUID of the track
     * @returns Array of POIs with distance information
     */
    async function fetchTrackPois(trackId: string): Promise<Poi[]> {
        if (!trackId) {
            clearPois();
            console.warn('[usePois] No trackId provided');
            return [];
        }

        const { request, signal } = beginRequest();
        pois.value = [];

        try {
            console.log(`[usePois] Fetching POIs for track ${trackId}`);
            // Private tracks require the caller's session header to pass the
            // backend visibility check; without it the owner sees an empty list.
            const response = await http(`/api/tracks/${trackId}/pois`, {
                signal,
                headers: sessionHeaders(getSessionId())
            });

            if (request !== generation) return [];
            if (!response.ok) {
                if (response.status === 404) {
                    console.log(`[usePois] No POIs found for track ${trackId}`);
                    pois.value = [];
                    return [];
                }
                throw new Error(`Failed to fetch POIs: ${response.status}`);
            }

            const data: Poi[] = await response.json();
            if (request !== generation) return [];
            console.log(`[usePois] Fetched ${data.length} POIs for track ${trackId}`);
            pois.value = data;
            return data;
        } catch (err: unknown) {
            if (request !== generation) return [];
            console.error('[usePois] Error fetching track POIs:', err);
            error.value = err instanceof Error ? err.message : 'Unknown error';
            pois.value = [];
            return [];
        } finally {
            if (request === generation) loading.value = false;
        }
    }

    /**
     * Fetch POIs within a bounding box
     * @param bbox - Bounding box string "minLon,minLat,maxLon,maxLat"
     * @param limit - Maximum number of POIs to fetch
     * @returns Object with pois array and total count
     */
    async function fetchPoisInBbox(bbox: string, limit: number = 100): Promise<{ pois: Poi[]; total: number }> {
        const { request, signal } = beginRequest();

        try {
            const params = new URLSearchParams({ bbox, limit: limit.toString() });
            console.log(`[usePois] Fetching POIs in bbox: ${bbox}`);
            const response = await http(`/api/pois?${params}`, { signal });
            if (request !== generation) return { pois: [], total: 0 };

            if (!response.ok) {
                throw new Error(`Failed to fetch POIs: ${response.status}`);
            }

            const data = await response.json();
            if (request !== generation) return { pois: [], total: 0 };
            console.log(`[usePois] Fetched ${data.pois.length} POIs in bbox`);
            pois.value = data.pois;
            return data;
        } catch (err: unknown) {
            if (request !== generation) return { pois: [], total: 0 };
            console.error('[usePois] Error fetching POIs in bbox:', err);
            error.value = err instanceof Error ? err.message : 'Unknown error';
            pois.value = [];
            return { pois: [], total: 0 };
        } finally {
            if (request === generation) loading.value = false;
        }
    }

    // Client-only approach: POIs are fetched and clustering is performed on the frontend (PoiClusterGroup.vue)

    /**
     * Clear all POI and cluster data
     */
    function clearPois(): void {
        generation++;
        controller?.abort();
        controller = null;
        loading.value = false;
        pois.value = [];
        // Server clusters not used; client-side clustering used in PoiClusterGroup
        error.value = null;
    }

    if (getCurrentScope()) onScopeDispose(clearPois);

    return {
        pois,
        loading,
        error,
        fetchTrackPois,
        fetchPoisInBbox,
        clearPois,
    };
}
