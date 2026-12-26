import { describe, it, expect, beforeEach, vi } from 'vitest';
import { effectScope } from 'vue';
import { createPinia, setActivePinia } from 'pinia';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

import { usePois } from '../usePois';
import { useAuthStore } from '../../stores/auth';
import type { Poi } from '@/types';

describe('usePois', () => {
    let pois: ReturnType<typeof usePois>;

    beforeEach(() => {
        // http() resolves its token through useAuthStore(), which needs an active Pinia.
        setActivePinia(createPinia());
        vi.clearAllMocks();
        pois = usePois();
    });

    it('starts with empty POIs', () => {
        expect(pois.pois.value).toEqual([]);
        expect(pois.loading.value).toBe(false);
        expect(pois.error.value).toBeNull();
    });

    describe('fetchTrackPois', () => {
        it('returns empty array for empty trackId', async () => {
            const result = await pois.fetchTrackPois('');
            expect(result).toEqual([]);
            expect(mockFetch).not.toHaveBeenCalled();
        });

        it('fetches POIs for a track', async () => {
            const mockPois: Poi[] = [
                { id: '1', name: 'POI 1', lat: 50, lng: 30 },
                { id: '2', name: 'POI 2', lat: 51, lng: 31 },
            ];

            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve(mockPois),
            });

            const result = await pois.fetchTrackPois('track-123');

            expect(result).toEqual(mockPois);
            expect(pois.pois.value).toEqual(mockPois);
            expect(pois.loading.value).toBe(false);
            expect(mockFetch).toHaveBeenCalledWith(
                '/api/tracks/track-123/pois',
                expect.objectContaining({ headers: expect.any(Object) }),
            );
        });

        it('attaches the bearer token when authenticated', async () => {
            const auth = useAuthStore();
            auth.accessToken = 'tok-abc';
            auth.tokenExpiresAt = Date.now() + 60 * 60 * 1000;

            mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve([]) });

            await pois.fetchTrackPois('track-123');

            expect(mockFetch).toHaveBeenCalledWith(
                '/api/tracks/track-123/pois',
                expect.objectContaining({
                    headers: expect.objectContaining({ Authorization: 'Bearer tok-abc' }),
                }),
            );
        });

        it('sends the session header so private-track owners can read their POIs', async () => {
            mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve([]) });

            await pois.fetchTrackPois('track-123');

            // The backend 404s a private track without an identity; anonymous
            // owners are identified only by this header.
            expect(mockFetch).toHaveBeenCalledWith(
                '/api/tracks/track-123/pois',
                expect.objectContaining({
                    headers: expect.objectContaining({ 'x-session-id': expect.any(String) }),
                }),
            );
        });

        it('handles 404 response', async () => {
            mockFetch.mockResolvedValue({ ok: false, status: 404 });

            const result = await pois.fetchTrackPois('track-123');

            expect(result).toEqual([]);
            expect(pois.pois.value).toEqual([]);
            expect(pois.error.value).toBeNull();
        });

        it('handles HTTP error', async () => {
            mockFetch.mockResolvedValue({ ok: false, status: 500 });

            const result = await pois.fetchTrackPois('track-123');

            expect(result).toEqual([]);
            expect(pois.error.value).toContain('500');
        });

        it('handles network error', async () => {
            mockFetch.mockRejectedValue(new Error('Network error'));

            const result = await pois.fetchTrackPois('track-123');

            expect(result).toEqual([]);
            expect(pois.error.value).toBe('Network error');
        });

        it('sets loading state during fetch', async () => {
            let resolveJson: () => void;
            mockFetch.mockReturnValue(new Promise((resolve) => {
                resolveJson = () => resolve({ ok: true, json: () => Promise.resolve([]) });
            }));

            const promise = pois.fetchTrackPois('track-123');
            expect(pois.loading.value).toBe(true);

            resolveJson!();
            await promise;
            expect(pois.loading.value).toBe(false);
        });
    });

    describe('fetchPoisInBbox', () => {
        it('fetches POIs in bounding box', async () => {
            const mockResponse = {
                pois: [{ id: '1', name: 'POI 1', lat: 50, lng: 30 }],
                total: 1,
            };

            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve(mockResponse),
            });

            const result = await pois.fetchPoisInBbox('30,50,31,51', 50);

            expect(result.pois).toEqual(mockResponse.pois);
            expect(result.total).toBe(1);
            expect(pois.pois.value).toEqual(mockResponse.pois);
        });

        it('handles HTTP error', async () => {
            mockFetch.mockResolvedValue({ ok: false, status: 500 });

            const result = await pois.fetchPoisInBbox('30,50,31,51');

            expect(result).toEqual({ pois: [], total: 0 });
            expect(pois.error.value).toContain('500');
        });

        it('handles network error', async () => {
            mockFetch.mockRejectedValue(new Error('Network error'));

            const result = await pois.fetchPoisInBbox('30,50,31,51');

            expect(result).toEqual({ pois: [], total: 0 });
            expect(pois.error.value).toBe('Network error');
        });

        it('uses default limit', async () => {
            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({ pois: [], total: 0 }),
            });

            await pois.fetchPoisInBbox('30,50,31,51');

            expect(mockFetch).toHaveBeenCalledWith(
                expect.stringContaining('limit=100'),
                expect.objectContaining({ headers: expect.any(Object) }),
            );
        });
    });

    describe('clearPois', () => {
        it('clears all POI data', () => {
            pois.pois.value = [{ id: '1', name: 'POI', lat: 50, lng: 30 }];
            pois.error.value = 'Some error';

            pois.clearPois();

            expect(pois.pois.value).toEqual([]);
            expect(pois.error.value).toBeNull();
        });
    });
    describe('overlapping requests', () => {
        function deferred<T>() {
            let resolve!: (value: T) => void;
            const promise = new Promise<T>(done => { resolve = done; });
            return { promise, resolve };
        }
        const poi = (id: string): Poi => ({ id, name: id, lat: 50, lng: 30 });
        it('keeps the newest selection when an older response finishes last', async () => {
            const first = deferred<Response>();
            mockFetch.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ ok: true, json: async () => [poi('new')] });
            const stale = pois.fetchTrackPois('old');
            await pois.fetchTrackPois('new');
            first.resolve({ ok: true, json: async () => [poi('old')] } as Response);
            expect(await stale).toEqual([]);
            expect(pois.pois.value).toEqual([poi('new')]);
        });

        it('removes the previous track places while the next selection loads', async () => {
            pois.pois.value = [poi('old')];
            mockFetch.mockResolvedValueOnce({ ok: true, json: async () => [poi('new')] });
            const pending = pois.fetchTrackPois('new');
            expect(pois.pois.value).toEqual([]);
            await pending;
            expect(pois.pois.value).toEqual([poi('new')]);
        });
        it('does not finish loading or expose an error from a superseded request', async () => {
            const first = deferred<Response>();
            const second = deferred<Response>();
            mockFetch.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
            const stale = pois.fetchTrackPois('old');
            const current = pois.fetchPoisInBbox('30,50,31,51');
            first.resolve({ ok: false, status: 500 } as Response);
            await stale;
            expect(pois.loading.value).toBe(true);
            expect(pois.error.value).toBeNull();
            second.resolve({ ok: true, json: async () => ({ pois: [poi('new')], total: 1 }) } as Response);
            await current;
            expect(pois.pois.value).toEqual([poi('new')]);
        });
        it('clear aborts pending requests and prevents late POIs from reappearing', async () => {
            const response = deferred<Response>();
            mockFetch.mockReturnValueOnce(response.promise);
            const pending = pois.fetchTrackPois('old');
            await vi.waitFor(() => expect(mockFetch).toHaveBeenCalled());
            const signal = mockFetch.mock.calls[0]?.[1]?.signal as AbortSignal;
            pois.clearPois();
            expect(signal?.aborted).toBe(true);
            expect(pois.loading.value).toBe(false);
            response.resolve({ ok: true, json: async () => [poi('old')] } as Response);
            await pending;
            expect(pois.pois.value).toEqual([]);
        });
        it('disposing the owner cancels requests and prevents a late commit', async () => {
            const scope = effectScope();
            const owned = scope.run(() => usePois())!;
            const response = deferred<Response>();
            mockFetch.mockReturnValueOnce(response.promise);
            const pending = owned.fetchTrackPois('old');
            scope.stop();
            response.resolve({ ok: true, json: async () => [poi('old')] } as Response);
            await pending;
            expect(owned.pois.value).toEqual([]);
            expect(owned.loading.value).toBe(false);
        });
    });

});
