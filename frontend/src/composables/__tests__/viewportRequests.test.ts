import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, isProxy } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { useAuthStore } from '../../stores/auth';
import { http } from '../../http-instance';
import { resetTracksCaches, useTracks } from '../useTracks';
import type { Bounds } from '../../map/MapAdapter';

vi.mock('../../http-instance', () => ({ http: vi.fn() }));

const request = vi.mocked(http);
const here: Bounds = { sw: [55, 37], ne: [56, 38] };
const there: Bounds = { sw: [56, 38], ne: [57, 39] };
const collection = (id: string) => ({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: { id }, geometry: { type: 'LineString', coordinates: [[37, 55], [38, 56]] } }],
});

function deferResponse() {
    let finish!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
    return (body: unknown, status = 200) => finish(Response.json(body, { status }));
}

describe('viewport request ownership', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
        resetTracksCaches();
        request.mockReset();
    });

    it('does not let a late heatmap replace the current one or pollute its cache', async () => {
        const map = useTracks();
        const finish = deferResponse();
        const first = map.fetchHeatmapInBounds(here);
        request.mockResolvedValueOnce(Response.json([[56, 38, 4]]));
        await map.fetchHeatmapInBounds(there);
        finish([[55, 37, 9]]);
        await first;
        expect(map.heatmapPoints.value).toEqual([[56, 38, 4]]);
        request.mockResolvedValueOnce(Response.json([]));
        await map.fetchHeatmapInBounds(here);
        expect(request).toHaveBeenCalledTimes(3);
    });

    it('hiding heatmap cancels its pending body even after an older request settles', async () => {
        const map = useTracks();
        const finishOld = deferResponse();
        const old = map.fetchHeatmapInBounds(here);
        const finishNew = deferResponse();
        const latest = map.fetchHeatmapInBounds(there);
        finishOld({}, 500);
        await old;
        map.clearHeatmap();
        finishNew([[56, 38, 4]]);
        await latest;
        expect(request.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
        expect(map.heatmapPoints.value).toEqual([]);
        expect(map.error.value).toBeNull();
    });

    it('discarded map instances cannot overwrite a newly mounted map', async () => {
        const scope = effectScope();
        const old = scope.run(useTracks)!;
        const finish = deferResponse();
        const pending = old.fetchTracksInBounds(here);
        scope.stop();
        const map = useTracks();
        request.mockResolvedValueOnce(Response.json(collection('current')));
        await map.fetchTracksInBounds(there);
        finish(collection('stale'));
        await pending;
        expect(map.polylines.value[0]?.properties.id).toBe('current');
    });

    it('discards delayed responses from a previous viewer', async () => {
        const map = useTracks();
        const finish = deferResponse();
        const pending = map.fetchTracksInBounds(here);
        useAuthStore().accessToken = 'different-viewer';
        finish(collection('private'));
        await pending;
        expect(map.polylines.value).toEqual([]);
    });

    it('keeps detail failures local and offers retry only for a failed load', async () => {
        const view = useTracks();
        const stale = deferResponse();
        const previous = view.fetchTrackDetail('previous');
        for (const [status, retry] of [[200, true], [503, true], [404, false], [403, false]] as const) {
            request.mockResolvedValueOnce(Response.json(null, { status }));
            await view.fetchTrackDetail('next');
            expect(view.detailLoadFailed.value).toBe(retry);
        }
        stale({}, 503);
        await previous;
        expect(view.detailLoadFailed.value).toBe(false);
        request.mockRejectedValueOnce(new Error('offline'));
        await view.fetchTrackDetail('next');
        expect(view.detailLoadFailed.value).toBe(true);
    });

    it('abort of a discarded detail cannot raise a map error on the next screen', async () => {
        const scope = effectScope();
        const view = scope.run(useTracks)!;
        const finish = deferResponse();
        const pending = view.fetchTrackDetail('departed');
        scope.stop();
        finish({}, 404);
        expect(await pending).toBeNull();
        expect(view.error.value).toBeNull();
        expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    });

    it('drops old profile data after the viewer changes', async () => {
        const view = useTracks();
        const finish = deferResponse();
        const pending = view.fetchTrackDetail('private');
        useAuthStore().accessToken = 'changed';
        finish({ id: 'private' });
        expect(await pending).toBeNull();
    });

    it('keeps large immutable coordinate arrays out of Vue deep reactivity', async () => {
        const map = useTracks();
        request.mockResolvedValueOnce(Response.json(collection('a')));
        await map.fetchTracksInBounds(here);
        expect(isProxy(map.polylines.value[0]?.latlngs[0])).toBe(false);
        map.updateTrackInPolylines('a', { name: 'Updated' });
        expect(map.polylines.value[0]?.properties.name).toBe('Updated');
    });
});
