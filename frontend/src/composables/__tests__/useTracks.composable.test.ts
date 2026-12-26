// @ts-nocheck - Test mocks don't need full type fidelity
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { useTracks, resetTracksCaches } from '../useTracks';
import { useSearchStore } from '../../stores/search';
import { useAuthStore } from '../../stores/auth';

// Mock session utility (spread the real module so `sessionHeaders` stays real
// and only the session id is overridden)
vi.mock('../../utils/session', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../utils/session')>()),
    getSessionId: () => 'test-session-id'
}));

// Mock trackColors utility
vi.mock('../../utils/trackColors', () => ({
    getColorForId: (id) => `#color-${id}`
}));

describe('useTracks composable', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        // Fresh Pinia for each test to avoid state leakage
        setActivePinia(createPinia());
        // Clear module-scope caches between tests
        resetTracksCaches();
        // Reset fetch mock
        fetchMock = vi.fn();
        global.fetch = fetchMock as unknown as typeof fetch;
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('converts map latitude-longitude bounds to API longitude-latitude bounds', async () => {
        fetchMock.mockResolvedValue({ok:true,json:async()=>({type:'FeatureCollection',features:[]})});
        const tracks = useTracks();
        const mapBounds = {sw:[55,37],ne:[56,38]};
        await tracks.fetchTracksInBounds(mapBounds);
        await tracks.fetchHeatmapInBounds(mapBounds);
        for (const [url] of fetchMock.mock.calls) {
            expect(new URL(url,'https://example.test').searchParams.get('bbox')).toBe('37,55,38,56');
        }
    });

    describe('fetchTracksInBounds', () => {
        it('should fetch tracks for given bounds', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            const mockResponse = {
                type: 'FeatureCollection',
                features: [
                    {
                        type: 'Feature',
                        geometry: {
                            type: 'LineString',
                            coordinates: [
                                [10.5, 50.5],
                                [10.6, 50.6]
                            ]
                        },
                        properties: { id: 'track-1', name: 'Test Track' }
                    }
                ]
            };

            fetchMock.mockResolvedValueOnce({
                ok: true,
                json: async () => mockResponse
            });

            const { fetchTracksInBounds, polylines, error } = useTracks();
            await fetchTracksInBounds(mockBounds);

            expect(fetchMock).toHaveBeenCalledWith(
                expect.stringContaining('/api/tracks?bbox=10%2C50%2C11%2C51'),
                expect.objectContaining({ signal: expect.any(Object) })
            );
            expect(polylines.value).toHaveLength(1);
            expect(polylines.value[0]).toMatchObject({
                latlngs: [
                    [50.5, 10.5],
                    [50.6, 10.6]
                ],
                color: '#color-track-1',
                properties: { id: 'track-1', name: 'Test Track' }
            });
            expect(error.value).toBeNull();
        });

        it('should handle MultiLineString geometry', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            const mockResponse = {
                type: 'FeatureCollection',
                features: [
                    {
                        type: 'Feature',
                        geometry: {
                            type: 'MultiLineString',
                            coordinates: [
                                [
                                    [10.5, 50.5],
                                    [10.6, 50.6]
                                ],
                                [
                                    [10.7, 50.7],
                                    [10.8, 50.8]
                                ]
                            ]
                        },
                        properties: { id: 'track-2', name: 'Multi Track' }
                    }
                ]
            };

            fetchMock.mockResolvedValueOnce({
                ok: true,
                json: async () => mockResponse
            });

            const { fetchTracksInBounds, polylines } = useTracks();
            await fetchTracksInBounds(mockBounds);

            expect(polylines.value).toHaveLength(2);
            expect(polylines.value[0].latlngs).toEqual([
                [50.5, 10.5],
                [50.6, 10.6]
            ]);
            expect(polylines.value[1].latlngs).toEqual([
                [50.7, 10.7],
                [50.8, 10.8]
            ]);
        });

        it('should handle fetch error', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            fetchMock.mockResolvedValueOnce({
                ok: false,
                status: 500,
                statusText: 'Internal Server Error'
            });

            const { fetchTracksInBounds, polylines, error } = useTracks();
            await fetchTracksInBounds(mockBounds);

            expect(error.value).toBe('Failed to fetch tracks (/api/tracks, HTTP 500)');
            expect(polylines.value).toEqual([]);
        });

        it('reports an HTML fallback without showing the response body', async () => {
            fetchMock.mockResolvedValueOnce(new Response('<html>private content</html>', { status: 200 }));
            const { fetchTracksInBounds, tracksError, tracksLoading } = useTracks();
            await fetchTracksInBounds({ sw: [50, 10], ne: [51, 11] });
            expect(tracksError.value).toBe('Invalid response from /api/tracks (HTTP 200)');
            expect(tracksLoading.value).toBe(false);
        });

        it('should handle network error', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            fetchMock.mockRejectedValueOnce(new Error('Network error'));

            const { fetchTracksInBounds, polylines, error } = useTracks();
            await fetchTracksInBounds(mockBounds);

            expect(error.value).toBe('Network error');
            expect(polylines.value).toEqual([]);
        });

        it('should handle null bounds', async () => {
            const { fetchTracksInBounds, error } = useTracks();
            await fetchTracksInBounds(null);

            expect(fetchMock).not.toHaveBeenCalled();
            expect(error.value).toBeNull();
        });

        it('should cancel previous request when new request is made', async () => {
            const mockBounds1 = {
                sw: [50, 10],
                ne: [51, 11]
            };

            const mockBounds2 = {
                sw: [52, 12],
                ne: [53, 13]
            };

            const mockResponse = {
                type: 'FeatureCollection',
                features: []
            };

            let firstAbortCalled = false;
            fetchMock.mockImplementation(() => {
                return new Promise((resolve) => {
                    setTimeout(() => {
                        resolve({
                            ok: true,
                            json: async () => mockResponse
                        });
                    }, 100);
                });
            });

            const { fetchTracksInBounds } = useTracks();

            // Start first request
            const promise1 = fetchTracksInBounds(mockBounds1);

            // Start second request immediately
            const promise2 = fetchTracksInBounds(mockBounds2);

            await Promise.all([promise1, promise2]);

            // Second request should complete
            expect(fetchMock).toHaveBeenCalledTimes(2);
        });

        it('should use cache for repeated requests', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            const mockResponse = {
                type: 'FeatureCollection',
                features: []
            };

            fetchMock.mockResolvedValue({
                ok: true,
                json: async () => mockResponse
            });

            const { fetchTracksInBounds } = useTracks();

            // First request
            await fetchTracksInBounds(mockBounds);
            expect(fetchMock).toHaveBeenCalledTimes(1);

            // Second request with same bounds (should use cache)
            await fetchTracksInBounds(mockBounds);
            expect(fetchMock).toHaveBeenCalledTimes(1); // Should not call fetch again
        });

        it('should not reuse a cached response when filters differ', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            fetchMock.mockResolvedValue({
                ok: true,
                json: async () => ({ type: 'FeatureCollection', features: [] })
            });

            const { fetchTracksInBounds } = useTracks();

            await fetchTracksInBounds(mockBounds, { categories: ['hiking'] });
            await fetchTracksInBounds(mockBounds, { categories: ['running'] });

            expect(fetchMock).toHaveBeenCalledTimes(2);
        });

        it('should not reuse a cached response across auth identities', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            fetchMock.mockResolvedValue({
                ok: true,
                json: async () => ({ type: 'FeatureCollection', features: [] })
            });

            const auth = useAuthStore();
            const { fetchTracksInBounds } = useTracks();

            await fetchTracksInBounds(mockBounds);
            auth.accessToken = 'token-for-another-user';
            auth.tokenExpiresAt = Date.now() + 10 * 60_000;
            await fetchTracksInBounds(mockBounds);

            expect(fetchMock).toHaveBeenCalledTimes(2);
        });

        it('should include zoom and mode parameters in request', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            fetchMock.mockResolvedValue({
                ok: true,
                json: async () => ({ type: 'FeatureCollection', features: [] })
            });

            const { fetchTracksInBounds } = useTracks();
            await fetchTracksInBounds(mockBounds, { zoom: 15, mode: 'detail' });

            expect(fetchMock).toHaveBeenCalledWith(
                expect.stringContaining('zoom=15'),
                expect.any(Object)
            );
            expect(fetchMock).toHaveBeenCalledWith(
                expect.stringContaining('mode=detail'),
                expect.any(Object)
            );
        });

        it('should send mine=true and the session header when ownership filtering is requested', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            fetchMock.mockResolvedValue({
                ok: true,
                json: async () => ({ type: 'FeatureCollection', features: [] })
            });

            const { fetchTracksInBounds } = useTracks();
            await fetchTracksInBounds(mockBounds, { mine: true });

            const [url, init] = fetchMock.mock.calls[0];
            expect(url).toContain('mine=true');
            expect(url).not.toContain('owner_session_id');
            expect(init.headers).toMatchObject({ 'x-session-id': 'test-session-id' });
        });

        it('should handle invalid response data', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            fetchMock.mockResolvedValue({
                ok: true,
                json: async () => ({ invalid: 'data' })
            });

            const { fetchTracksInBounds, polylines } = useTracks();
            await fetchTracksInBounds(mockBounds);

            expect(polylines.value).toEqual([]);
        });
    });

    describe('uploadTrack', () => {
        it('should upload track with file and metadata', async () => {
            const mockFile = new File(['gpx content'], 'track.gpx', {
                type: 'application/gpx+xml'
            });

            const mockResponse = {
                id: 'new-track-id',
                name: 'New Track',
                message: 'Track uploaded successfully'
            };

            fetchMock.mockResolvedValueOnce({
                ok: true,
                json: async () => mockResponse
            });

            const { uploadTrack } = useTracks();
            const result = await uploadTrack({
                file: mockFile,
                name: 'New Track',
                categories: ['hiking', 'mountain']
            });

            expect(fetchMock).toHaveBeenCalledWith(
                '/api/tracks/upload',
                expect.objectContaining({
                    method: 'POST',
                    body: expect.any(FormData)
                })
            );

            const formData = fetchMock.mock.calls[0][1].body;
            expect(formData.get('file')).toBe(mockFile);
            expect(formData.get('name')).toBe('New Track');
            expect(formData.get('categories')).toBe('hiking,mountain');
            expect(formData.get('session_id')).toBe('test-session-id');

            expect(result).toEqual(mockResponse);
        });

        it('should handle upload without optional fields', async () => {
            const mockFile = new File(['gpx content'], 'track.gpx');

            fetchMock.mockResolvedValueOnce({
                ok: true,
                json: async () => ({ id: 'track-id' })
            });

            const { uploadTrack } = useTracks();
            await uploadTrack({ file: mockFile });

            const formData = fetchMock.mock.calls[0][1].body;
            expect(formData.get('file')).toBe(mockFile);
            expect(formData.get('session_id')).toBe('test-session-id');
        });

        it('should handle 429 rate limit error', async () => {
            const mockFile = new File(['gpx content'], 'track.gpx');

            fetchMock.mockResolvedValueOnce({
                ok: false,
                status: 429,
                text: async () => 'Rate limit exceeded'
            });

            const { uploadTrack, error } = useTracks();

            await expect(uploadTrack({ file: mockFile })).rejects.toThrow(
                'Please, wait 10 seconds between uploads.'
            );
            expect(error.value).toBeNull();
        });

        it('should handle upload error', async () => {
            const mockFile = new File(['gpx content'], 'track.gpx');

            fetchMock.mockResolvedValueOnce({
                ok: false,
                status: 500,
                text: async () => 'Internal server error'
            });

            const { uploadTrack, error } = useTracks();

            await expect(uploadTrack({ file: mockFile })).rejects.toThrow();
            expect(error.value).toBeNull();
        });

        it('should handle network error during upload', async () => {
            const mockFile = new File(['gpx content'], 'track.gpx');

            fetchMock.mockRejectedValueOnce(new TypeError('Network failure'));

            const { uploadTrack, error } = useTracks();

            await expect(uploadTrack({ file: mockFile })).rejects.toThrow(
                'Could not reach the server.'
            );
            expect(error.value).toBeNull();
        });
    });

    describe('checkTrackDuplicate', () => {
        it('should always return alreadyExists: false (stub, dedup is backend-side)', async () => {
            const mockFile = new File(['gpx content'], 'track.gpx');

            const { checkTrackDuplicate } = useTracks();
            const result = await checkTrackDuplicate({ file: mockFile });

            expect(result).toEqual({ alreadyExists: false });
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('should handle null file', async () => {
            const { checkTrackDuplicate } = useTracks();
            const result = await checkTrackDuplicate({ file: null });

            expect(result).toEqual({ alreadyExists: false });
        });
    });

    describe('fetchTrackDetail', () => {
        it('should fetch track detail by ID', async () => {
            const mockTrack = {
                id: 'track-123',
                name: 'Test Track',
                length_km: 10.5,
                duration_seconds: 3600,
                avg_speed: 10.5,
                max_speed: 25.0
            };

            fetchMock.mockResolvedValueOnce({
                ok: true,
                json: async () => mockTrack
            });

            const { fetchTrackDetail } = useTracks();
            const result = await fetchTrackDetail('track-123');

            expect(fetchMock).toHaveBeenCalledWith(
                expect.stringContaining('/api/tracks/track-123'),
                expect.any(Object)
            );
            expect(result).toMatchObject(mockTrack);
        });

        it('should include zoom and mode parameters', async () => {
            fetchMock.mockResolvedValueOnce({
                ok: true,
                json: async () => ({ id: 'track-123' })
            });

            const { fetchTrackDetail } = useTracks();
            await fetchTrackDetail('track-123', 15, 'detail');

            expect(fetchMock).toHaveBeenCalledWith(
                expect.stringContaining('zoom=15'),
                expect.any(Object)
            );
            expect(fetchMock).toHaveBeenCalledWith(
                expect.stringContaining('mode=detail'),
                expect.any(Object)
            );
        });

        it('should attribute the view as coming from search when the track was just searched for', async () => {
            fetchMock.mockResolvedValueOnce({
                ok: true,
                json: async () => ({ id: 'track-123' })
            });

            useSearchStore().markSelectedFromSearch('track-123');

            const { fetchTrackDetail } = useTracks();
            await fetchTrackDetail('track-123');

            expect(fetchMock).toHaveBeenCalledWith(
                expect.stringContaining('referrer=search'),
                expect.any(Object)
            );
        });

        it('should default the view referrer to direct', async () => {
            fetchMock.mockResolvedValueOnce({
                ok: true,
                json: async () => ({ id: 'track-999' })
            });

            const { fetchTrackDetail } = useTracks();
            await fetchTrackDetail('track-999');

            expect(fetchMock).toHaveBeenCalledWith(
                expect.stringContaining('referrer=direct'),
                expect.any(Object)
            );
        });

        it('should handle missing track ID', async () => {
            const { fetchTrackDetail } = useTracks();
            const result = await fetchTrackDetail(null);

            expect(result).toBeNull();
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('should handle fetch error', async () => {
            fetchMock.mockResolvedValueOnce({
                ok: false,
                status: 404,
                statusText: 'Not Found'
            });

            const { fetchTrackDetail, error } = useTracks();
            const result = await fetchTrackDetail('track-123');

            expect(result).toBeNull();
            expect(error.value).toContain('Failed to fetch track detail');
        });

        it('should handle network error', async () => {
            fetchMock.mockRejectedValueOnce(new Error('Network failure'));

            const { fetchTrackDetail, error } = useTracks();
            const result = await fetchTrackDetail('track-123');

            expect(result).toBeNull();
            expect(error.value).toBe('Network failure');
        });
    });

    describe('processTrackData', () => {
        it('should process valid track data', () => {
            const { processTrackData } = useTracks();

            const trackData = {
                id: 'track-1',
                avg_speed: 10.5,
                max_speed: 25.0,
                length_km: 15.5,
                duration_seconds: 3600,
                elevation_up: 500,
                elevation_down: 450,
                avg_hr: 145
            };

            const result = processTrackData(trackData);

            expect(result).toMatchObject(trackData);
        });

        it('should validate and nullify invalid speed data', () => {
            const { processTrackData } = useTracks();

            const trackData = {
                id: 'track-1',
                avg_speed: -10, // Invalid
                max_speed: 250 // Invalid
            };

            const result = processTrackData(trackData);

            expect(result.avg_speed).toBeNull();
            expect(result.max_speed).toBeNull();
        });

        it('should validate and nullify invalid distance', () => {
            const { processTrackData } = useTracks();

            const trackData = {
                id: 'track-1',
                length_km: -5 // Invalid
            };

            const result = processTrackData(trackData);

            expect(result.length_km).toBeNull();
        });

        it('should validate and nullify invalid duration', () => {
            const { processTrackData } = useTracks();

            const trackData = {
                id: 'track-1',
                duration_seconds: NaN // Invalid
            };

            const result = processTrackData(trackData);

            expect(result.duration_seconds).toBeNull();
        });

        it('should validate elevation data', () => {
            const { processTrackData } = useTracks();

            const trackData = {
                id: 'track-1',
                elevation_up: 'invalid', // Invalid
                elevation_down: NaN, // Invalid
                avg_hr: 'not a number' // Invalid
            };

            const result = processTrackData(trackData);

            expect(result.elevation_up).toBeNull();
            expect(result.elevation_down).toBeNull();
            expect(result.avg_hr).toBeNull();
        });

        it('should handle null track data', () => {
            const { processTrackData } = useTracks();
            const result = processTrackData(null);

            expect(result).toBeNull();
        });

        it('should handle invalid track data type', () => {
            const { processTrackData } = useTracks();
            const result = processTrackData('invalid');

            expect(result).toBeNull();
        });
    });

    describe('updateTrackInPolylines', () => {
        it('should update track properties in polylines', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            const mockResponse = {
                type: 'FeatureCollection',
                features: [
                    {
                        type: 'Feature',
                        geometry: {
                            type: 'LineString',
                            coordinates: [
                                [10.5, 50.5],
                                [10.6, 50.6]
                            ]
                        },
                        properties: { id: 'track-1', name: 'Original Name' }
                    }
                ]
            };

            fetchMock.mockResolvedValueOnce({
                ok: true,
                json: async () => mockResponse
            });

            const { fetchTracksInBounds, updateTrackInPolylines, polylines } =
                useTracks();

            await fetchTracksInBounds(mockBounds);
            expect(polylines.value[0].properties.name).toBe('Original Name');

            updateTrackInPolylines('track-1', { name: 'Updated Name' });

            expect(polylines.value[0].properties.name).toBe('Updated Name');
            expect(polylines.value[0].properties.id).toBe('track-1');
        });

        it('should not update tracks with different IDs', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            const mockResponse = {
                type: 'FeatureCollection',
                features: [
                    {
                        type: 'Feature',
                        geometry: {
                            type: 'LineString',
                            coordinates: [
                                [10.5, 50.5],
                                [10.6, 50.6]
                            ]
                        },
                        properties: { id: 'track-1', name: 'Track 1' }
                    },
                    {
                        type: 'Feature',
                        geometry: {
                            type: 'LineString',
                            coordinates: [
                                [10.7, 50.7],
                                [10.8, 50.8]
                            ]
                        },
                        properties: { id: 'track-2', name: 'Track 2' }
                    }
                ]
            };

            fetchMock.mockResolvedValueOnce({
                ok: true,
                json: async () => mockResponse
            });

            const { fetchTracksInBounds, updateTrackInPolylines, polylines } =
                useTracks();

            await fetchTracksInBounds(mockBounds);

            updateTrackInPolylines('track-1', { name: 'Updated Track 1' });

            expect(polylines.value[0].properties.name).toBe('Updated Track 1');
            expect(polylines.value[1].properties.name).toBe('Track 2'); // Should not change
        });
    });

    describe('checkTrackDuplicate', () => {
        it('returns alreadyExists false', () => {
            const { checkTrackDuplicate } = useTracks();
            const result = checkTrackDuplicate();
            expect(result).toEqual({ alreadyExists: false });
        });
    });

    describe('fetchHeatmapInBounds', () => {
        it('accepts the point array returned by the heatmap API', async () => {
            const points = [{lat:56,lon:37,weight:4}];
            fetchMock.mockResolvedValue({ok:true,json:async()=>points});
            const {fetchHeatmapInBounds,heatmapPoints} = useTracks();
            await fetchHeatmapInBounds({sw:[55,35],ne:[57,40]});
            expect(heatmapPoints.value).toEqual(points);
        });

        it('sends the session header so private tracks are attributed correctly', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            fetchMock.mockResolvedValue({
                ok: true,
                json: async () => ({ points: [[50, 10]] })
            });

            const { fetchHeatmapInBounds } = useTracks();
            await fetchHeatmapInBounds(mockBounds);

            const [, init] = fetchMock.mock.calls[0];
            expect(init.headers).toMatchObject({ 'x-session-id': 'test-session-id' });
        });
    });

    describe('clearHeatmap', () => {
        it('clears heatmap points', async () => {
            const mockBounds = {
                sw: [50, 10],
                ne: [51, 11]
            };

            fetchMock.mockResolvedValue({
                ok: true,
                json: async () => ({ points: [[50, 10], [51, 11]] })
            });

            const { fetchHeatmapInBounds, clearHeatmap, heatmapPoints } = useTracks();

            await fetchHeatmapInBounds(mockBounds);
            expect(heatmapPoints.value).toHaveLength(2);

            clearHeatmap();
            expect(heatmapPoints.value).toEqual([]);
        });
    });

    describe('fetchTrackDetail', () => {
        it('returns null for empty id', async () => {
            const { fetchTrackDetail } = useTracks();
            const result = await fetchTrackDetail('');
            expect(result).toBeNull();
        });

        it('fetches track detail', async () => {
            fetchMock.mockResolvedValue({
                ok: true,
                json: async () => ({
                    type: 'Feature',
                    properties: { name: 'Track Detail' },
                    geometry: { type: 'LineString', coordinates: [[10, 50], [11, 51]] }
                })
            });

            const { fetchTrackDetail } = useTracks();
            const result = await fetchTrackDetail('track-123');

            expect(result).toBeDefined();
            expect(fetchMock).toHaveBeenCalledWith(
                expect.stringContaining('/api/tracks/track-123'),
                expect.any(Object)
            );
        });

        it('includes zoom and mode params', async () => {
            fetchMock.mockResolvedValue({
                ok: true,
                json: async () => ({ type: 'Feature', properties: {}, geometry: {} })
            });

            const { fetchTrackDetail } = useTracks();
            await fetchTrackDetail('track-123', 14, 'detail');

            expect(fetchMock).toHaveBeenCalledWith(
                expect.stringContaining('zoom=14'),
                expect.any(Object)
            );
            expect(fetchMock).toHaveBeenCalledWith(
                expect.stringContaining('mode=detail'),
                expect.any(Object)
            );
        });

        it('handles HTTP error', async () => {
            fetchMock.mockResolvedValue({ ok: false, status: 404 });

            const { fetchTrackDetail, error } = useTracks();
            const result = await fetchTrackDetail('track-123');

            expect(result).toBeNull();
            expect(error.value).toContain('404');
        });
    });

    describe('updateTrackCategories', () => {
        it('updates categories successfully', async () => {
            fetchMock.mockResolvedValue({
                ok: true,
                text: async () => '',
                json: async () => ({})
            });

            const { updateTrackCategories } = useTracks();
            const result = await updateTrackCategories('track-123', ['hiking']);

            expect(result).toBe(true);
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/tracks/track-123/categories',
                expect.objectContaining({ method: 'PATCH' })
            );
        });

        it('handles HTTP error', async () => {
            fetchMock.mockResolvedValue({
                ok: false,
                status: 500,
                text: async () => 'Server error'
            });

            const { updateTrackCategories, error } = useTracks();
            await expect(updateTrackCategories('track-123', ['hiking'])).rejects.toThrow();
            expect(error.value).toBeNull();
        });
    });

    describe('updateTrackDistanceMarkers', () => {
        it('updates distance markers successfully', async () => {
            fetchMock.mockResolvedValue({
                ok: true,
                text: async () => ''
            });

            const { updateTrackDistanceMarkers } = useTracks();
            const result = await updateTrackDistanceMarkers('track-123', true);

            expect(result).toBe(true);
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/tracks/track-123/distance-markers',
                expect.objectContaining({
                    method: 'PATCH',
                    body: expect.stringContaining('distance_markers_enabled')
                })
            );
        });

        it('handles HTTP error', async () => {
            fetchMock.mockResolvedValue({
                ok: false,
                status: 500,
                text: async () => 'Server error'
            });

            const { updateTrackDistanceMarkers, error } = useTracks();
            await expect(updateTrackDistanceMarkers('track-123', true)).rejects.toThrow();
            expect(error.value).toBe('The server could not complete this request.');
        });
    });

    describe('updateTrackVisibility', () => {
        it('updates visibility successfully', async () => {
            fetchMock.mockResolvedValue({
                ok: true,
                text: async () => '',
                json: async () => ({ success: true })
            });

            const { updateTrackVisibility } = useTracks();
            const result = await updateTrackVisibility('track-123', true);

            expect(result).toBeDefined();
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/tracks/track-123/visibility',
                expect.objectContaining({ method: 'PATCH' })
            );
        });

        it('handles HTTP error', async () => {
            fetchMock.mockResolvedValue({
                ok: false,
                status: 500,
                text: async () => 'Server error'
            });

            const { updateTrackVisibility, error } = useTracks();
            await expect(updateTrackVisibility('track-123', false)).rejects.toThrow();
            expect(error.value).toBe('The server could not complete this request.');
        });
    });
});
