/**
 * ClusterAdapter — manages a MarkerClusterGroup lifecycle.
 *
 * Wraps `MarkerClusterGroup` creation, marker CRUD, event wiring,
 * and cleanup behind a single, testable factory function.
 *
 * @module map/ClusterAdapter
 */

import L from 'leaflet';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import type { Marker, Layer } from 'leaflet';

interface ClusterConfig {
    disableClusteringAtZoom?: number;
    maxClusterRadius?: number;
    showCoverageOnHover?: boolean;
    zoomToBoundsOnClick?: boolean;
    animate?: boolean;
    animateAddingMarkers?: boolean;
}

export interface ClusterAdapter {
    initialize: (overrides?: ClusterConfig) => MarkerClusterGroup | object | null;
    addMarker: (marker: Marker) => void;
    addMarkers: (markers: Marker[]) => void;
    removeMarker: (marker: Marker) => void;
    clearLayers: () => void;
    getGroup: () => MarkerClusterGroup | object | null;
    getLayers: () => Layer[];
    getBounds: () => L.LatLngBounds | null;
    addTo: (map: L.Map) => void;
    remove: () => void;
    on: (event: string, cb: L.LeafletEventHandlerFn) => void;
    off: (event: string, cb: L.LeafletEventHandlerFn) => void;
    cleanup: () => void;
}

/**
 * Create a ClusterAdapter.
 *
 * @param config - Cluster configuration overrides.
 * @returns ClusterAdapter instance
 */
export function createClusterAdapter(config: ClusterConfig = {}): ClusterAdapter {
    /** @type {MarkerClusterGroup | object | null} */
    let _group: MarkerClusterGroup | object | null = null;

    /**
     * Initialise (or re-initialise) the underlying MarkerClusterGroup.
     *
     * @param overrides - Configuration overrides merged on top
     *   of the defaults provided at construction time.
     * @returns The newly created group.
     */
    function initialize(overrides: ClusterConfig = {}): MarkerClusterGroup | object | null {
        // Tear down any previous group first
        if (_group) {
            cleanup();
        }

        const opts = { ...config, ...overrides };

        _group = new MarkerClusterGroup({
            disableClusteringAtZoom: opts.disableClusteringAtZoom ?? 14,
            maxClusterRadius: opts.maxClusterRadius ?? 36,
            showCoverageOnHover: opts.showCoverageOnHover ?? true,
            zoomToBoundsOnClick: opts.zoomToBoundsOnClick ?? true,
            animate: opts.animate ?? true,
            animateAddingMarkers: opts.animateAddingMarkers ?? true,
            chunkedLoading: true,
            removeOutsideVisibleBounds: true,
            spiderfyOnMaxZoom: false,
        });

        return _group;
    }

    // ----- marker CRUD -----

    /**
     * Add a single marker to the cluster group.
     */
    function addMarker(marker: Marker): void {
        if (_group && marker) {
            (_group as MarkerClusterGroup).addLayer(marker);
        }
    }

    /**
     * Add an array of markers in one call.
     */
    function addMarkers(markers: Marker[]): void {
        if (_group && Array.isArray(markers) && markers.length > 0) {
            (_group as MarkerClusterGroup).addLayers(markers);
        }
    }

    /**
     * Remove a single marker from the cluster group.
     */
    function removeMarker(marker: Marker): void {
        if (_group && marker) {
            (_group as MarkerClusterGroup).removeLayer(marker);
        }
    }

    /** Remove all markers from the group. */
    function clearLayers(): void {
        if (_group && 'getLayers' in _group && typeof _group.getLayers === 'function' && _group.getLayers().length > 0) {
            (_group as MarkerClusterGroup).clearLayers();
        }
    }

    // ----- accessors -----

    function getGroup(): MarkerClusterGroup | object | null {
        return _group;
    }

    function getLayers(): Layer[] {
        if (!_group || !('getLayers' in _group)) return [];
        return (_group as MarkerClusterGroup).getLayers();
    }

    function getBounds(): L.LatLngBounds | null {
        if (!_group || !('getBounds' in _group)) return null;
        return (_group as MarkerClusterGroup).getBounds();
    }

    // ----- map integration -----

    /**
     * Add the cluster group to a map.
     */
    function addTo(map: L.Map): void {
        if (_group && map) {
            map.addLayer(_group as unknown as L.Layer);
        }
    }

    /** Remove the cluster group from whatever map it is on. */
    function remove(): void {
        if (_group) {
            (_group as unknown as L.Layer).remove();
        }
    }

    // ----- events -----

    function on(event: string, cb: L.LeafletEventHandlerFn): void {
        if (_group) {
            (_group as unknown as L.LayerGroup).on(event, cb);
        }
    }

    function off(event: string, cb: L.LeafletEventHandlerFn): void {
        if (_group) {
            (_group as unknown as L.LayerGroup).off(event, cb);
        }
    }

    // ----- cleanup -----

    /** Tear down the group completely and release references. */
    function cleanup(): void {
        if (!_group) return;

        const group = _group as L.LayerGroup;
        _group = null;
        try {
            group.clearLayers();
            group.off();
            group.remove();
        } catch (error) {
            console.warn('[ClusterAdapter] Failed to remove cluster group', error);
        }
    }

    // ----- public API -----

    return {
        initialize,
        addMarker,
        addMarkers,
        removeMarker,
        clearLayers,
        getGroup,
        getLayers,
        getBounds,
        addTo,
        remove,
        on,
        off,
        cleanup,
    };
}
