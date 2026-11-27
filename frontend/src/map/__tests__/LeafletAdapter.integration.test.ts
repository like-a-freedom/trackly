import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isProxy, ref } from 'vue';
import type { Feature, LineString } from 'geojson';
// Exercise native Leaflet lifecycle rather than the global unit-test double.
vi.unmock('leaflet');
import L from 'leaflet';
import { createLeafletAdapter } from '../LeafletAdapter';
import { useHeatmap } from '../../composables/useHeatmap';
import { useSegmentHighlight } from '../../composables/useSegmentHighlight';
let map: L.Map;
let container: HTMLDivElement;
beforeEach(() => {
    // jsdom has SVG elements but omits the capability probe used by Leaflet.
    Object.defineProperty(L.Browser, 'svg', { value: true, configurable: true });
    container = document.createElement('div');
    document.body.append(container);
    map = L.map(container).setView([50, 30], 5);
});
afterEach(() => { map.remove(); container.remove(); });
describe('opaque layer handles with native Leaflet', () => {
    it('adds and removes its own polyline handle through a Vue ref proxy', () => {
        const adapter = createLeafletAdapter();
        adapter.setMap(map);
        const handle = ref(adapter.createPolyline([[50, 30], [51, 31]], { color: 'red' }));
        expect(handle.value).not.toBeNull();
        adapter.addLayer(handle.value!);
        const polylines: L.Polyline[] = [];
        map.eachLayer(layer => { if (layer instanceof L.Polyline) polylines.push(layer); });
        expect(polylines).toHaveLength(1);
        expect(isProxy(polylines[0])).toBe(false);
        expect(polylines[0]!.getLatLngs()).toEqual([L.latLng(50, 30), L.latLng(51, 31)]);
        adapter.removeLayer(handle.value!);
        expect(map.hasLayer(polylines[0]!)).toBe(false);
    });
    it('removes and restores a rendered GeoJSON layer through its opaque handle', () => {
        const adapter = createLeafletAdapter();
        adapter.setMap(map);
        const feature: Feature<LineString> = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[30, 50], [31, 51]] } };
        const handle = adapter.renderGeoJson(feature, { color: 'red' }, () => {});
        const polylines: L.Polyline[] = [];
        map.eachLayer(layer => { if (layer instanceof L.Polyline) polylines.push(layer); });
        expect(polylines).toHaveLength(1);
        adapter.removeLayer(handle!);
        expect(map.hasLayer(polylines[0]!)).toBe(false);
        adapter.addLayer(handle!);
        expect(map.hasLayer(polylines[0]!)).toBe(true);
    });
    it('removes segment and gap overlays produced by the real adapter', () => {
        const adapter = createLeafletAdapter();
        adapter.setMap(map);
        const highlight = useSegmentHighlight(adapter, {
            getMapObject: () => map,
            getSelectedTrackDetail: () => ({ id: 'track' }),
            getPolylines: () => [{ properties: { id: 'track' }, segments: [[[50, 30], [51, 31]], [[52, 32], [53, 33]]] }],
        });
        highlight.highlightSegmentForMarker({ latlng: [50.1, 30.1], segmentIndex: 0 });
        const polylines: L.Polyline[] = [];
        map.eachLayer(layer => { if (layer instanceof L.Polyline) polylines.push(layer); });
        expect(polylines).toHaveLength(2);
        highlight.clearSegmentHighlight(map);
        expect(polylines.map(layer => map.hasLayer(layer))).toEqual([false, false]);
    });
    it('cleans up a hover polyline created by the real adapter', () => {
        const adapter = createLeafletAdapter();
        adapter.setMap(map);
        const highlight = useSegmentHighlight(adapter);
        highlight.showMarkerPolyline({ latlngs: [[50, 30], [51, 31]], color: 'red' }, map, null);
        const polylines: L.Polyline[] = [];
        map.eachLayer(layer => { if (layer instanceof L.Polyline) polylines.push(layer); });
        expect(polylines).toHaveLength(1);
        highlight.removeMarkerPolyline(map);
        expect(map.hasLayer(polylines[0]!)).toBe(false);
    });
});
it('updates heatmap points when the maximum weight is unchanged', () => {
    // jsdom cannot draw canvas: use native Leaflet lifecycle and the heat plugin's
    // point-update contract, leaving only pixel rendering outside this test.
    class HeatLayer extends L.Layer {
        points: Array<[number, number, number]>;
        constructor(points: Array<[number, number, number]>) { super(); this.points = points; }
        onAdd(): this { return this; }
        onRemove(): this { return this; }
        setLatLngs(points: Array<[number, number, number]>): this { this.points = points; return this; }
    }
    let native: HeatLayer | undefined;
    const heatLeaflet = L as typeof L & { heatLayer?: (points: Array<[number, number, number]>) => HeatLayer };
    const previous = heatLeaflet.heatLayer;
    heatLeaflet.heatLayer = points => { native = new HeatLayer(points); return native; };
    try {
        const adapter = createLeafletAdapter();
        adapter.setMap(map);
        const heatmap = useHeatmap(adapter);
        heatmap.updateHeatmapLayer([{ lat: 50, lon: 30, weight: 2 }], true, true, false, () => map);
        const initialLayer = native;
        heatmap.updateHeatmapLayer([{ lat: 60, lon: 40, weight: 2 }, { lat: 61, lon: 41, weight: 1 }], true, true, false, () => map);
        expect(native).toBe(initialLayer);
        expect(native!.points).toEqual([[60, 40, 2], [61, 41, 1]]);
        heatmap.removeHeatmapLayer();
        expect(map.hasLayer(native!)).toBe(false);
    } finally { heatLeaflet.heatLayer = previous; }
});
