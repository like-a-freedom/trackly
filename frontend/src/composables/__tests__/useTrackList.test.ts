import { describe, expect, it, vi } from 'vitest';
import { http } from '../../http-instance';
import { useTrackList } from '../useTrackList';

vi.mock('../../http-instance', () => ({ http: vi.fn() }));

describe('useTrackList search scope', () => {
    it('retains the server total while more tracks are loaded and removes deleted tracks from the count', async () => {
        vi.mocked(http)
            .mockResolvedValueOnce(
                new Response(JSON.stringify({ tracks: [{ id: 'a', name: 'River' }], total: 3 })),
            )
            .mockResolvedValueOnce(
                new Response(JSON.stringify({ tracks: [{ id: 'b', name: 'Mountain' }], total: 3 })),
            )
            .mockResolvedValueOnce(
                new Response(JSON.stringify({ tracks: [{ id: 'c', name: 'Forest' }], total: 2 })),
            );
        const list = useTrackList({ limit: 1 });
        await list.loadTracks();
        expect(list.total.value).toBe(3);
        expect(list.hasMore.value).toBe(true);
        await list.loadMore();
        expect(list.total.value - list.tracks.value.length).toBe(1);
        list.removeTracks(['a', 'unknown']);
        expect(list.total.value).toBe(2);
        expect(list.total.value - list.tracks.value.length).toBe(1);
        await list.loadMore();
        expect(http).toHaveBeenLastCalledWith('/api/account/tracks?offset=1&limit=1', { method: 'GET' });
        expect(list.hasMore.value).toBe(false);
    });
});
