import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

import { useTrackPersistence } from '../useTrackPersistence';
import { useAuthStore } from '../../../stores/auth';
import type { Segment, LatLngTuple } from '@/types';

interface PersistenceStore {
    trackName: string;
    trackDescription: string;
    trackCategories: string[];
    segments: Segment[];
    pois: Array<{ id: string; name: string; lat: number; lng: number; category?: string; distFromStart?: number }>;
    savedTrackId: string | null;
    error: string | null;
}

function createTestStore(overrides: Partial<PersistenceStore> = {}): PersistenceStore {
    return {
        trackName: '',
        trackDescription: '',
        trackCategories: [],
        segments: [],
        pois: [],
        savedTrackId: null,
        error: null,
        ...overrides,
    };
}

// Spread the real module so `sessionHeaders` stays real and only the session
// id is overridden.
vi.mock('../../../utils/session', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../utils/session')>()),
    getSessionId: vi.fn(() => 'test-session-id'),
}));

describe('useTrackPersistence', () => {
    let persistence: ReturnType<typeof useTrackPersistence>;

    beforeEach(() => {
        // http() resolves its token through useAuthStore(), which needs an active Pinia.
        setActivePinia(createPinia());
        const auth = useAuthStore();
        auth.accessToken = 'test';
        auth.tokenExpiresAt = Date.now() + 60 * 60 * 1000;
        vi.clearAllMocks();
        persistence = useTrackPersistence();
    });

    describe('buildFragmentGpx', () => {
        it('builds valid GPX XML', () => {
            const points: LatLngTuple[] = [[50, 30], [51, 31]];
            const gpx = persistence.buildFragmentGpx(points, 'Test Fragment');
            expect(gpx).toContain('<?xml version="1.0"');
            expect(gpx).toContain('<gpx version="1.1"');
            expect(gpx).toContain('<name>Test Fragment</name>');
            expect(gpx).toContain('<trkpt lat="50" lon="30"');
            expect(gpx).toContain('<trkpt lat="51" lon="31"');
        });

        it('escapes XML special characters in name', () => {
            const points: LatLngTuple[] = [[50, 30]];
            const gpx = persistence.buildFragmentGpx(points, 'Test <>&"Fragment');
            expect(gpx).toContain('Test &lt;&gt;&amp;');
        });

        it('uses default name when not provided', () => {
            const points: LatLngTuple[] = [[50, 30]];
            const gpx = persistence.buildFragmentGpx(points);
            expect(gpx).toContain('<name>Fragment</name>');
        });
    });

    describe('buildSegmentMetaPayload', () => {
        it('builds meta payload from segments', () => {
            const store = createTestStore({
                segments: [{
                    points: [[50, 30], [51,31]] as LatLngTuple[],
                    waypoints: [0],
                    surfaceTypes: ['unknown'],
                    name: 'Day 1',
                    color: '#FF0000',
                }],
            });

            const payload = persistence.buildSegmentMetaPayload(store);
            expect(payload).toEqual([{ name: 'Day 1', color: '#FF0000' }]);
        });

        it('uses default color when segment has none', () => {
            const store = createTestStore({
                segments: [{
                    points: [[50, 30], [51,31]] as LatLngTuple[],
                    waypoints: [0],
                    surfaceTypes: ['unknown'],
                    name: null,
                    color: '',
                }],
            });

            const payload = persistence.buildSegmentMetaPayload(store);
            expect(payload[0].name).toBeNull();
            expect(payload[0].color).toMatch(/^#[0-9A-F]{6}$/i);
        });
    });

    describe('extractSegmentAsTrack', () => {
        it('returns null for segment with less than 2 points', () => {
            const store = createTestStore({
                trackName: 'Test',
                segments: [{
                    points: [[50, 30]] as LatLngTuple[],
                    waypoints: [0],
                    surfaceTypes: ['unknown'],
                    name: null,
                    color: '#2196F3',
                }],
            });

            const result = persistence.extractSegmentAsTrack(store, 0);
            expect(result).toBeNull();
        });

        it('returns GeoJSON and name for valid segment', () => {
            const store = createTestStore({
                trackName: 'My Track',
                segments: [{
                    points: [[50, 30], [51, 31]] as LatLngTuple[],
                    waypoints: [0, 1],
                    surfaceTypes: ['unknown', 'unknown'],
                    name: null,
                    color: '#2196F3',
                }],
            });

            const result = persistence.extractSegmentAsTrack(store, 0);
            expect(result).not.toBeNull();
            expect(result!.geometry.type).toBe('MultiLineString');
            expect(result!.name).toBe('My Track — segment 1');
        });

        it('returns null for invalid segment index', () => {
            const store = createTestStore({ trackName: 'Test' });
            const result = persistence.extractSegmentAsTrack(store, 99);
            expect(result).toBeNull();
        });
    });

    describe('createTrackFromSegment', () => {
        it('creates track from segment', async () => {
            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({ id: 'new-segment-track' }),
            });

            const store = createTestStore({
                trackName: 'My Track',
                segments: [{
                    points: [[50, 30], [51, 31]] as LatLngTuple[],
                    waypoints: [0, 1],
                    surfaceTypes: ['unknown', 'unknown'],
                    name: null,
                    color: '#2196F3',
                }],
            });

            const result = await persistence.createTrackFromSegment(store, 0, 'Segment Track');
            expect(result.ok).toBe(true);
            expect(result.id).toBe('new-segment-track');
        });

        it('attaches the bearer token from the auth store to the request', async () => {
            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({ id: 'new-segment-track' }),
            });

            const store = createTestStore({
                trackName: 'My Track',
                segments: [{
                    points: [[50, 30], [51, 31]] as LatLngTuple[],
                    waypoints: [0, 1],
                    surfaceTypes: ['unknown', 'unknown'],
                    name: null,
                    color: '#2196F3',
                }],
            });

            await persistence.createTrackFromSegment(store, 0, 'Segment Track');

            expect(mockFetch).toHaveBeenCalledWith(
                expect.stringContaining('/api/tracks/create'),
                expect.objectContaining({
                    headers: expect.objectContaining({ Authorization: 'Bearer test' }),
                }),
            );
        });

        it('fails for segment with less than 2 points', async () => {
            const store = createTestStore({
                trackName: 'My Track',
                segments: [{
                    points: [[50, 30]] as LatLngTuple[],
                    waypoints: [0],
                    surfaceTypes: ['unknown'],
                    name: null,
                    color: '#2196F3',
                }],
            });

            const result = await persistence.createTrackFromSegment(store, 0);
            expect(result.ok).toBe(false);
            expect(result.error).toBe('Segment must have at least 2 points');
        });

        it('fails for empty name', async () => {
            const store = createTestStore({
                trackName: 'My Track',
                segments: [{
                    points: [[50, 30], [51, 31]] as LatLngTuple[],
                    waypoints: [0, 1],
                    surfaceTypes: ['unknown', 'unknown'],
                    name: null,
                    color: '#2196F3',
                }],
            });

            const result = await persistence.createTrackFromSegment(store, 0, '   ');
            expect(result.ok).toBe(false);
            expect(result.error).toBe('Track name is required');
        });

        it('handles HTTP error', async () => {
            mockFetch.mockResolvedValue({ ok: false, status: 500 });

            const store = createTestStore({
                trackName: 'My Track',
                segments: [{
                    points: [[50, 30], [51, 31]] as LatLngTuple[],
                    waypoints: [0, 1],
                    surfaceTypes: ['unknown', 'unknown'],
                    name: null,
                    color: '#2196F3',
                }],
            });

            const result = await persistence.createTrackFromSegment(store, 0);
            expect(result.ok).toBe(false);
            expect(result.error).toContain('Check your tracks before trying again.');
            expect(persistence.error.value).toBeNull();
        });
    });

    describe('duplicateTrack', () => {
        it('fails when no saved track ID', async () => {
            const store = createTestStore();
            const result = await persistence.duplicateTrack(store);
            expect(result.ok).toBe(false);
            expect(result.error).toBe('Save the track before duplicating');
        });

        it('duplicates existing track', async () => {
            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({ id: 'duplicated-track' }),
            });

            const store = createTestStore({ savedTrackId: 'original-123' });
            const result = await persistence.duplicateTrack(store);
            expect(result.ok).toBe(true);
            expect(result.id).toBe('duplicated-track');
        });

        it('handles HTTP error', async () => {
            mockFetch.mockResolvedValue({ ok: false, status: 500 });

            const store = createTestStore({ savedTrackId: 'original-123' });
            const result = await persistence.duplicateTrack(store);
            expect(result.ok).toBe(false);
            expect(result.error).toContain('Check your tracks before trying again.');
            expect(persistence.error.value).toBeNull();
        });

        it('does not navigate on an unconfirmed copy or replace a prior save failure', async () => {
            const store = createTestStore({ savedTrackId: 'original-123' });
            persistence.error.value = 'Retry save before leaving.';
            mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });
            expect((await persistence.duplicateTrack(store)).ok).toBe(false);
            mockFetch.mockRejectedValue(new Error('internal network trace'));
            const result = await persistence.duplicateTrack(store);
            expect(result.error).not.toContain('internal network trace');
            expect(persistence.error.value).toBe('Retry save before leaving.');
        });
    });

    describe('exportTrack', () => {
        it('fails when no saved track ID', async () => {
            const store = createTestStore();
            const result = await persistence.exportTrack(store, 'gpx');
            expect(result).toBe(false);
            expect(persistence.error.value).toBe('Save the track before exporting');
        });

        it('exports track successfully', async () => {
            mockFetch.mockResolvedValue({
                ok: true,
                blob: () => Promise.resolve(new Blob()),
            });

            const createObjectURL = vi.fn(() => 'blob:url');
            const revokeObjectURL = vi.fn();
            const originalURL = globalThis.URL;
            const originalBlob = globalThis.Blob;
            globalThis.URL = { createObjectURL, revokeObjectURL } as any;
            globalThis.Blob = class { constructor() {} } as any;

            const clickSpy = vi.fn();
            vi.spyOn(document, 'createElement').mockReturnValue({ click: clickSpy } as any);
            vi.spyOn(document.body, 'appendChild').mockImplementation(vi.fn() as any);
            vi.spyOn(document.body, 'removeChild').mockImplementation(vi.fn() as any);

            const store = createTestStore({ savedTrackId: 'track-123', trackName: 'My Track' });
            const result = await persistence.exportTrack(store, 'gpx');
            expect(result).toBe(true);

            globalThis.URL = originalURL;
            globalThis.Blob = originalBlob;
            vi.restoreAllMocks();
        });

        it('attaches the session header so the export can be attributed to the session', async () => {
            mockFetch.mockResolvedValue({
                ok: true,
                blob: () => Promise.resolve(new Blob()),
            });

            const originalURL = globalThis.URL;
            globalThis.URL = {
                createObjectURL: vi.fn(() => 'blob:url'),
                revokeObjectURL: vi.fn(),
            } as any;

            const store = createTestStore({ savedTrackId: 'track-123', trackName: 'My Track' });
            await persistence.exportTrack(store, 'gpx');

            expect(mockFetch).toHaveBeenCalledWith(
                expect.stringContaining('/api/tracks/track-123/export'),
                expect.objectContaining({
                    headers: expect.objectContaining({
                        'x-session-id': expect.any(String),
                    }),
                }),
            );

            globalThis.URL = originalURL;
        });

        it('handles HTTP error', async () => {
            mockFetch.mockResolvedValue({ ok: false, status: 404 });

            const store = createTestStore({ savedTrackId: 'track-123' });
            const result = await persistence.exportTrack(store, 'gpx');
            expect(result).toBe(false);
            expect(persistence.error.value).toContain('404');
        });
    });

    describe('loadTrackPois', () => {
        it('loads POIs from server', async () => {
            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve([
                    { id: '1', lat: 50, lon: 30, name: 'POI 1', description: 'Desc', category: 'water', distance_from_start: 100 },
                    { id: '2', latitude: 51, longitude: 31, name: 'POI 2' },
                ]),
            });

            const store = createTestStore();
            await persistence.loadTrackPois(store, 'track-123');

            // Private tracks 404 without the caller's session header.
            expect(mockFetch).toHaveBeenCalledWith(
                '/api/tracks/track-123/pois',
                expect.objectContaining({
                    headers: expect.objectContaining({ 'x-session-id': expect.any(String) })
                })
            );
            expect(store.pois).toHaveLength(2);
            expect(store.pois[0].name).toBe('POI 1');
            expect(store.pois[0].distFromStart).toBe(100);
        });

        it('handles non-ok response', async () => {
            mockFetch.mockResolvedValue({ ok: false });

            const store = createTestStore({ pois: [{ id: 'existing', name: 'Existing', lat: 50, lng: 30 }] });
            await expect(persistence.loadTrackPois(store, 'track-123')).rejects.toThrow('Places could not be loaded');
            // POIs should remain unchanged
            expect(store.pois).toHaveLength(1);
        });

        it('reports network error rather than replacing places', async () => {
            mockFetch.mockRejectedValue(new Error('Network error'));

            const store = createTestStore();
            await expect(persistence.loadTrackPois(store, 'track-123')).rejects.toThrow('Network error');
            // Preserve current places
            expect(store.pois).toEqual([]);
        });
    });

    describe('loadTrack', () => {
        it('loads metadata from the current flat Track Detail response', async () => {
            mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({
                id: 'track-123', name: 'Coastal route', description: 'Cliff path', categories: ['walking'],
                geom_geojson: { type: 'MultiLineString', coordinates: [[[30, 50], [31, 51]]] },
                segment_meta: [{ name: 'Coast', color: '#1976d2' }],
            }) }).mockResolvedValueOnce({ ok: true, json: async () => [] });
            const store = createTestStore();
            await persistence.loadTrack(store, 'track-123', () => {});
            expect(store.trackName).toBe('Coastal route');
            expect(store.trackDescription).toBe('Cliff path');
            expect(store.trackCategories).toEqual(['walking']);
        });
        it('loads track data', async () => {
            const mockOnLoaded = vi.fn();
            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({
                    properties: {
                        name: 'Loaded Track',
                        description: 'Description',
                        categories: ['hiking'],
                        session_id: 'session-123',
                        waypoints: [],
                    },
                    geometry: { type: 'LineString', coordinates: [[30, 50], [31, 51]] },
                    segment_meta: [],
                }),
            });

            const store = createTestStore();
            await persistence.loadTrack(store, 'track-123', mockOnLoaded);

            expect(store.trackName).toBe('Loaded Track');
            expect(store.trackDescription).toBe('Description');
            expect(store.trackCategories).toEqual(['hiking']);
            expect(persistence.savedTrackId.value).toBe('track-123');
            expect(mockOnLoaded).toHaveBeenCalled();
        });

        it('handles HTTP error', async () => {
            mockFetch.mockResolvedValue({ ok: false, status: 404 });

            const store = createTestStore();
            await persistence.loadTrack(store, 'track-123', vi.fn());

            expect(persistence.error.value).toBe('This track is missing or private.');
            expect(persistence.loading.value).toBe(false);
        });

        it('sets loading state', async () => {
            let resolveJson: () => void;
            mockFetch.mockReturnValue(new Promise((resolve) => {
                resolveJson = () => resolve({ ok: true, json: () => Promise.resolve({ properties: {} }) });
            }));

            const store = createTestStore();
            const promise = persistence.loadTrack(store, 'track-123', vi.fn());

            expect(persistence.loading.value).toBe(true);

            resolveJson!();
            await promise;
            expect(persistence.loading.value).toBe(false);
        });
    });

    it('confirms API coordinate rounding and escaped text without losing the draft contract', async () => {
        mockFetch.mockImplementation((url:string) => Promise.resolve({ok:true,json:async()=>url.endsWith('/pois') ? [] : {name:'River &amp; forest',description:'Rock &amp; water',categories:[],waypoints:[{lat:50,lon:30.123456789,index:0},{lat:51,lon:31,index:1}],segment_meta:[{name:null,color:'#2196F3'}],geom_geojson:{type:'LineString',coordinates:[[30.123456789,50],[31,51]]}}}));
        const draft={markClean:vi.fn(),deleteDraft:vi.fn()};
        const store=createTestStore({trackName:'River & forest',trackDescription:'Rock & water',savedTrackId:'existing',segments:[{points:[[50,30.123456789123],[51,31]],waypoints:[0,1],surfaceTypes:['unknown','unknown'],name:null,color:'#2196F3'}]});
        expect(await persistence.saveTrack(store,()=>({type:'LineString',coordinates:[[30.123456789123,50],[31,51]]}),draft)).toBe('existing');
        expect(draft.markClean).toHaveBeenCalled();
    });

    it('keeps recovery data when the final server readback disagrees', async () => {
        mockFetch.mockResolvedValue({ok:true,json:async () => ({name:'Older server revision',description:'',categories:[],geom_geojson:{type:'LineString',coordinates:[[30,50],[31,51]]}})});
        const draft = {markClean:vi.fn(),deleteDraft:vi.fn()};
        const store = createTestStore({trackName:'Current revision',savedTrackId:'existing',segments:[{points:[[50,30],[51,31]],waypoints:[0,1],surfaceTypes:['unknown','unknown'],name:null,color:'#2196F3'}]});
        expect(await persistence.saveTrack(store,() => ({type:'LineString',coordinates:[[30,50],[31,51]]}),draft)).toBeNull();
        expect(draft.deleteDraft).not.toHaveBeenCalled();
        expect(persistence.error.value).toContain('The saved route does not match your edits.');
    });

    it.each(['anchors', 'segment metadata'])('retains work when the server loses %s', async (missing) => {
        const store = createTestStore({trackName:'Route',savedTrackId:'existing',segments:[{points:[[50,30],[51,31]],waypoints:[0,1],surfaceTypes:['unknown','unknown'],name:'Forest',color:'#2196F3'}]});
        mockFetch.mockImplementation((url:string) => Promise.resolve({ok:true,json:async()=>url.endsWith('/pois') ? [] : {name:'Route',description:'',categories:[],geom_geojson:{type:'LineString',coordinates:[[30,50],[31,51]]},waypoints:missing==='anchors' ? [] : [{lat:50,lon:30,index:0},{lat:51,lon:31,index:1}],segment_meta:[{name:missing==='segment metadata' ? 'Lost' : 'Forest',color:'#2196F3'}]}}));
        const draft = {markClean:vi.fn(),deleteDraft:vi.fn()};
        expect(await persistence.saveTrack(store,()=>({type:'LineString',coordinates:[[30,50],[31,51]]}),draft)).toBeNull();
        expect(draft.markClean).not.toHaveBeenCalled();
        expect(draft.deleteDraft).not.toHaveBeenCalled();
        expect(persistence.error.value).toContain('The saved route does not match your edits.');
    });

    it('explains an unconfirmed save without claiming a durable backup or a server rollback', async () => {
        mockFetch.mockResolvedValue({ ok: false, status: 503 });
        const store = createTestStore({ trackName: 'Current route', savedTrackId: 'existing', segments: [{
            points: [[50, 30], [51, 31]], waypoints: [0, 1], surfaceTypes: ['unknown', 'unknown'], name: null, color: '#2196F3',
        }] });
        const draft = { markClean: vi.fn(), deleteDraft: vi.fn() };
        expect(await persistence.saveTrack(store, () => ({ type: 'LineString', coordinates: [[30, 50], [31, 51]] }), draft)).toBeNull();
        expect(persistence.error.value).toContain('Some changes may already be saved.');
        expect(persistence.error.value).toContain('Your edits are still here.');
        expect(persistence.error.value).toContain('Retry save before leaving.');
        expect(persistence.error.value).toContain('The server could not complete this request.');
        expect(persistence.saveDiagnostic.value).toBe('HTTP 503');
        expect(persistence.error.value).not.toContain('Your draft is retained');
        expect(draft.deleteDraft).not.toHaveBeenCalled();
        expect(draft.markClean).not.toHaveBeenCalled();
        expect(store.trackName).toBe('Current route');
    });

    describe('saveTrack', () => {
        it('fails when track name is empty', async () => {
            const store = createTestStore({ trackName: '' });
            const result = await persistence.saveTrack(store, () => ({} as any), { markClean: vi.fn(), deleteDraft: vi.fn() });
            expect(result).toBeNull();
        });

        it('fails when less than 2 points', async () => {
            const store = createTestStore({
                trackName: 'Test',
                segments: [{
                    points: [[50, 30]] as LatLngTuple[],
                    waypoints: [0],
                    surfaceTypes: ['unknown'],
                    name: null,
                    color: '#2196F3',
                }],
            });
            const result = await persistence.saveTrack(store, () => ({} as any), { markClean: vi.fn(), deleteDraft: vi.fn() });
            expect(result).toBeNull();
        });

        it('creates new track', async () => {
            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({ id: 'new-track', name:'New Track',description:'',categories:[],waypoints:[{lat:50,lon:30,index:0},{lat:51,lon:31,index:1}],segment_meta:[{name:null,color:'#2196F3'}],geom_geojson:{type:'MultiLineString',coordinates:[[[30,50],[31,51]]]} }),
            });

            const draftSave = { markClean: vi.fn(), deleteDraft: vi.fn() };
            const store = createTestStore({
                trackName: 'New Track',
                segments: [{
                    points: [[50, 30], [51, 31]] as LatLngTuple[],
                    waypoints: [0, 1],
                    surfaceTypes: ['unknown', 'unknown'],
                    name: null,
                    color: '#2196F3',
                }],
            });

            const defaultResponse = mockFetch.getMockImplementation()!;
            mockFetch.mockImplementation((url: string, ...args: unknown[]) => url.endsWith('/pois') ? Promise.resolve({ok:true,json:async()=>[]}) : defaultResponse(url,...args));
            const result = await persistence.saveTrack(store, () => ({ type: 'MultiLineString', coordinates: [[[30, 50], [31, 51]]] } as GeoJSON.MultiLineString), draftSave);

            expect(result).toBe('new-track');
            expect(persistence.savedTrackId.value).toBe('new-track');
            expect(draftSave.markClean).toHaveBeenCalled();
        });

        it.each([false, true])('retries unconfirmed and changed writes on the same track (changed name: %s)', async (changeName) => {
            let categoryUnavailable = true;
            const readback = {
                id: 'created-once', name: 'Retry route', description: '', categories: [],
                waypoints: [{ lat: 50, lon: 30, index: 0 }, { lat: 51, lon: 31, index: 1 }],
                segment_meta: [{ name: null, color: '#2196F3' }],
                geom_geojson: { type: 'MultiLineString', coordinates: [[[30, 50], [31, 51]]] },
            };
            mockFetch.mockImplementation((url: string) => Promise.resolve({
                ok: !(url.endsWith('/categories') && categoryUnavailable),
                status: url.endsWith('/categories') && categoryUnavailable ? 503 : 200,
                json: async () => url.endsWith('/pois') ? [] : readback,
            }));
            const store = createTestStore({ trackName: 'Retry route', segments: [{
                points: [[50, 30], [51, 31]], waypoints: [0, 1], surfaceTypes: ['unknown', 'unknown'], name: null, color: '#2196F3',
            }] });
            const draft = { markClean: vi.fn(), deleteDraft: vi.fn() };
            const geometry = () => readback.geom_geojson as GeoJSON.MultiLineString;
            expect(await persistence.saveTrack(store, geometry, draft)).toBeNull();
            expect(persistence.savedTrackId.value).toBe('created-once');
            expect(persistence.pendingFields.value).toEqual(['categories']);
            expect(persistence.error.value).toContain('Incomplete save. Route and places are saved');
            expect(persistence.error.value).toContain('Your edits are still here.');
            expect(persistence.error.value).toContain('Retry save before leaving.');
            expect(draft.deleteDraft).not.toHaveBeenCalled();
            categoryUnavailable = false;
            if (changeName) {
                store.trackName = 'Revised route';
                readback.name = store.trackName;
            }
            store.savedTrackId = persistence.savedTrackId.value;
            expect(await persistence.saveTrack(store, geometry, draft)).toBe('created-once');
            expect(mockFetch.mock.calls.filter(([url]) => url.endsWith('/create'))).toHaveLength(1);
            expect(mockFetch.mock.calls.filter(([url]) => url.endsWith('/geometry'))).toHaveLength(1);
            expect(mockFetch.mock.calls.filter(([url]) => url.endsWith('/name'))).toHaveLength(changeName ? 2 : 1);
            expect(mockFetch.mock.calls.filter(([url]) => url.endsWith('/description'))).toHaveLength(1);
            expect(mockFetch.mock.calls.filter(([url]) => url.endsWith('/categories'))).toHaveLength(2);
            expect(draft.deleteDraft).toHaveBeenCalledOnce();
            expect(draft.markClean).toHaveBeenCalledOnce();
            expect(persistence.pendingFields.value).toEqual([]);
        });

        it('updates existing track', async () => {
            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({name:'Updated Track',description:'',categories:[],waypoints:[{lat:50,lon:30,index:0},{lat:51,lon:31,index:1}],segment_meta:[{name:null,color:'#2196F3'}],geom_geojson:{type:'MultiLineString',coordinates:[[[30,50],[31,51]]]} }),
            });

            const draftSave = { markClean: vi.fn(), deleteDraft: vi.fn() };
            const store = createTestStore({
                trackName: 'Updated Track',
                savedTrackId: 'existing-track',
                segments: [{
                    points: [[50, 30], [51, 31]] as LatLngTuple[],
                    waypoints: [0, 1],
                    surfaceTypes: ['unknown', 'unknown'],
                    name: null,
                    color: '#2196F3',
                }],
            });

            const defaultResponse = mockFetch.getMockImplementation()!;
            mockFetch.mockImplementation((url: string, ...args: unknown[]) => url.endsWith('/pois') ? Promise.resolve({ok:true,json:async()=>[]}) : defaultResponse(url,...args));
            const result = await persistence.saveTrack(store, () => ({ type: 'MultiLineString', coordinates: [[[30, 50], [31, 51]]] } as GeoJSON.MultiLineString), draftSave);

            expect(result).toBe('existing-track');
        });

        it('does not clear a newer revision while the save is in flight', async () => {
            let complete: (value: unknown) => void = () => {};
            mockFetch.mockReturnValueOnce(new Promise(resolve => { complete = resolve; })).mockImplementation((url:string) => Promise.resolve({ok:true,json:async()=>url.endsWith('/pois') ? [] : ({name:'Route',description:'',categories:[],waypoints:[{lat:50,lon:30,index:0},{lat:51,lon:31,index:1}],segment_meta:[{name:null,color:'#2196F3'}],geom_geojson:{type:'LineString',coordinates:[[30,50],[31,51]]}})}));
            const draft = { markClean: vi.fn(), deleteDraft: vi.fn(), isCurrentRevision: () => false };
            const store = createTestStore({ trackName: 'Route', savedTrackId: 'existing', segments: [{ points: [[50, 30], [51, 31]], waypoints: [0, 1], surfaceTypes: ['unknown', 'unknown'], name: null, color: '#2196F3' }] });
            const pending = persistence.saveTrack(store, () => ({ type: 'LineString', coordinates: [[30, 50], [31, 51]] }), draft);
            await Promise.resolve();
            complete({ ok: true });
            expect(await pending).toBe('existing');
            expect(draft.deleteDraft).not.toHaveBeenCalled();
            expect(draft.markClean).not.toHaveBeenCalled();
        });

        it('retains the draft when a metadata request is rejected', async () => {
            mockFetch.mockResolvedValueOnce({ ok: true }).mockResolvedValue({ ok: false, status: 403 });
            const draft = { markClean: vi.fn(), deleteDraft: vi.fn() };
            const store = createTestStore({ trackName: 'Route', savedTrackId: 'existing', segments: [{ points: [[50, 30], [51, 31]], waypoints: [0, 1], surfaceTypes: ['unknown', 'unknown'], name: null, color: '#2196F3' }] });
            expect(await persistence.saveTrack(store, () => ({ type: 'LineString', coordinates: [[30, 50], [31, 51]] }), draft)).toBeNull();
            expect(draft.deleteDraft).not.toHaveBeenCalled();
            expect(draft.markClean).not.toHaveBeenCalled();
            expect(persistence.saveDiagnostic.value).toContain('HTTP 403');
        });

        it('handles HTTP error', async () => {
            mockFetch.mockResolvedValue({ ok: false, status: 500 });

            const store = createTestStore({
                trackName: 'Test',
                segments: [{
                    points: [[50, 30], [51, 31]] as LatLngTuple[],
                    waypoints: [0, 1],
                    surfaceTypes: ['unknown', 'unknown'],
                    name: null,
                    color: '#2196F3',
                }],
            });

            const result = await persistence.saveTrack(store, () => ({} as any), { markClean: vi.fn(), deleteDraft: vi.fn() });
            expect(result).toBeNull();
            expect(persistence.saveDiagnostic.value).toContain('HTTP 500');
        });

        it('handles geojson returning null', async () => {
            const store = createTestStore({
                trackName: 'Test',
                segments: [{
                    points: [[50, 30], [51, 31]] as LatLngTuple[],
                    waypoints: [0, 1],
                    surfaceTypes: ['unknown', 'unknown'],
                    name: null,
                    color: '#2196F3',
                }],
            });

            const result = await persistence.saveTrack(store, () => null, { markClean: vi.fn(), deleteDraft: vi.fn() });
            expect(result).toBeNull();
            expect(persistence.error.value).toBe('Track must contain at least 2 points');
        });
    });
});
