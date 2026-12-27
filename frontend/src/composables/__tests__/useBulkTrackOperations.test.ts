import { describe, it, expect, vi } from 'vitest';
import { events } from '../../events';
import { http } from '../../http-instance';
import { nextTick, ref } from 'vue';
import { useBulkTrackOperations } from '../useBulkTrackOperations';
vi.mock('../../http-instance', () => ({ http: vi.fn() }));
describe('bulk selection', () => {
 it('selects only the filtered visible tracks', () => {
  const visible = { id: 'visible', is_public: false };
  const selectedIds = ref<string[]>([]);
  const operations = useBulkTrackOperations({ tracks: ref([visible, { id:'hidden', is_public:false }]), visibleTracks: ref([visible]), selectedIds, allVisibleSelected:ref(false), removeTracks:vi.fn(), confirm:vi.fn() });
  operations.toggleSelectAll();
  expect(selectedIds.value).toEqual(['visible']);
 });
});

describe('selection scope follows the visible set', () => {
 const setup = (ids: string[], visible: { id: string; is_public: boolean }[]) => {
  const tracks = ref([{ id: 'a', is_public: false }, { id: 'b', is_public: false }]);
  const visibleTracks = ref(visible);
  const selectedIds = ref<string[]>(ids);
  const operations = useBulkTrackOperations({ tracks, visibleTracks, selectedIds, allVisibleSelected: ref(false), removeTracks: vi.fn(), confirm: vi.fn() });
  return { visibleTracks, selectedIds, operations };
 };

 it('drops selected tracks that the search filter hides', async () => {
  const { visibleTracks, selectedIds } = setup(['a', 'b'], [{ id: 'a', is_public: false }, { id: 'b', is_public: false }]);
  visibleTracks.value = [{ id: 'a', is_public: false }];
  await nextTick();
  expect(selectedIds.value).toEqual(['a']);
 });

 it('clears the selection when the filter hides every selected track', async () => {
  const { visibleTracks, selectedIds } = setup(['b'], [{ id: 'a', is_public: false }, { id: 'b', is_public: false }]);
  visibleTracks.value = [{ id: 'a', is_public: false }];
  await nextTick();
  expect(selectedIds.value).toEqual([]);
 });

 it('keeps the selection while every selected track stays visible', async () => {
  const { visibleTracks, selectedIds } = setup(['a', 'b'], [{ id: 'a', is_public: false }, { id: 'b', is_public: false }]);
  const before = selectedIds.value;
  visibleTracks.value = [{ id: 'a', is_public: false }, { id: 'b', is_public: false }];
  await nextTick();
  expect(selectedIds.value).toBe(before);
 });

 it('leaves the selection untouched when the caller provides no visible set', async () => {
  const selectedIds = ref<string[]>(['a']);
  useBulkTrackOperations({ tracks: ref([{ id: 'a', is_public: false }]), selectedIds, allVisibleSelected: ref(true), removeTracks: vi.fn(), confirm: vi.fn() });
  selectedIds.value = ['a', 'hidden'];
  await nextTick();
  expect(selectedIds.value).toEqual(['a', 'hidden']);
 });
});

it('retains selection and reports a rejected bulk action', async () => {
 vi.mocked(http).mockResolvedValue({ok:false,status:403} as Response);
 const ids=ref(['one']); const ops=useBulkTrackOperations({tracks:ref([{id:'one',is_public:false}]),selectedIds:ids,allVisibleSelected:ref(true),removeTracks:vi.fn(),confirm:vi.fn().mockResolvedValue(true)});
 await ops.bulkToggleVisibility();
 expect(ids.value).toEqual(['one']); expect(ops.error.value).toContain('Could not');
});

it('sends selected IDs to the current account bulk endpoints',async()=>{
 vi.mocked(http).mockClear();
 vi.mocked(http).mockResolvedValue(new Response(JSON.stringify({updated:[{id:"one",is_public:true}],count:1}),{status:200}));
 const ids=ref(['one']); const remove=vi.fn(); const tracks=ref([{id:'one',is_public:false}]);
 const ops=useBulkTrackOperations({tracks,selectedIds:ids,allVisibleSelected:ref(true),removeTracks:remove,confirm:vi.fn().mockResolvedValue(true)});
 await ops.bulkToggleVisibility();
 expect(http).toHaveBeenCalledWith('/api/account/tracks/bulk/visibility',expect.objectContaining({method:'PATCH',body:JSON.stringify({track_ids:['one']})}));
 expect(tracks.value[0].is_public).toBe(true);
 vi.mocked(http).mockResolvedValue(new Response(JSON.stringify({deleted:['one'],count:1}),{status:200}));
 ids.value=['one']; await ops.bulkDelete();
 expect(http).toHaveBeenCalledWith('/api/account/tracks/bulk',expect.objectContaining({method:'DELETE'}));
 expect(remove).toHaveBeenCalledWith(['one']);
});

it('invalidates only confirmed deletions in the cached map and track cards', async () => {
  vi.mocked(http).mockResolvedValue(Response.json({ deleted: ['one'] }));
  const selectedIds = ref(['one', 'two']);
  const operations = useBulkTrackOperations({
    tracks: ref([]), selectedIds, allVisibleSelected: ref(true),
    removeTracks: vi.fn(), confirm: vi.fn().mockResolvedValue(true),
  });
  const deleted = vi.fn();
  const off = events.on('track-deleted', deleted);
  try {
    await operations.bulkDelete();
    expect(deleted).toHaveBeenCalledExactlyOnceWith({ id: 'one' });
    expect(selectedIds.value).toEqual(['two']);
  } finally { off(); }
});

it('explains mixed visibility changes and publishes nothing when confirmation is cancelled', async () => {
    vi.mocked(http).mockClear();
    const selectedIds = ref(['public', 'private']);
    const confirm = vi.fn().mockResolvedValue(false);
    const operations = useBulkTrackOperations({
        tracks: ref([{ id: 'public', name: 'River', is_public: true }, { id: 'private', name: 'Forest', is_public: false }]),
        selectedIds, allVisibleSelected: ref(true), removeTracks: vi.fn(), confirm,
    });
    await operations.bulkToggleVisibility();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
        message: '1 track will become public and 1 track will become private. Public tracks are visible to anyone.',
        items: ['Forest → Public', 'River → Private'],
    }));
    expect(http).not.toHaveBeenCalled();
    expect(selectedIds.value).toEqual(['public', 'private']);
});

it('selects every shown track from a partial selection', () => {
 const selectedIds=ref(['a']);
 const ops=useBulkTrackOperations({tracks:ref([{id:'a',is_public:false},{id:'b',is_public:false}]),selectedIds,allVisibleSelected:ref(false),removeTracks:vi.fn(),confirm:vi.fn()});
 ops.toggleSelectAll();
 expect(selectedIds.value).toEqual(['a','b']);
});

it('announces confirmed visibility changes and clears the previous result on retry', async () => {
 vi.mocked(http).mockResolvedValueOnce(Response.json({updated:[{id:'one',is_public:true}]}));
 const selectedIds=ref(['one']);
 const ops=useBulkTrackOperations({tracks:ref([{id:'one',is_public:false}]),selectedIds,allVisibleSelected:ref(true),removeTracks:vi.fn(),confirm:vi.fn().mockResolvedValue(true)});
 await ops.bulkToggleVisibility();
 expect(ops.success.value).toBe('Visibility changed for 1 track.');
 selectedIds.value=['one'];
 vi.mocked(http).mockResolvedValueOnce(new Response(null,{status:503}));
 await ops.bulkToggleVisibility();
 expect(ops.success.value).toBeNull();
 expect(ops.error.value).toContain('Could not');
});

it('announces confirmed deletions without reporting a partial result as complete', async () => {
 vi.mocked(http).mockResolvedValueOnce(Response.json({deleted:['one']}));
 const selectedIds=ref(['one','two']);
 const ops=useBulkTrackOperations({tracks:ref([]),selectedIds,allVisibleSelected:ref(true),removeTracks:vi.fn(),confirm:vi.fn().mockResolvedValue(true)});
 await ops.bulkDelete();
 expect(ops.success.value).toBeNull();
 expect(ops.error.value).toContain('Some tracks');
 vi.mocked(http).mockResolvedValueOnce(Response.json({deleted:['two']}));
 await ops.bulkDelete();
 expect(ops.success.value).toBe('1 track deleted.');
});

it('requires confirmation before publishing an entirely private selection', async () => {
 vi.mocked(http).mockClear();
 const confirm=vi.fn().mockResolvedValue(false);
 const selectedIds=ref(['private']);
 const ops=useBulkTrackOperations({tracks:ref([{id:'private',name:'Forest',is_public:false}]),selectedIds,allVisibleSelected:ref(true),removeTracks:vi.fn(),confirm});
 await ops.bulkToggleVisibility();
 expect(confirm).toHaveBeenCalledWith(expect.objectContaining({message:'1 track will become public. Public tracks are visible to anyone.',items:['Forest → Public']}));
 expect(http).not.toHaveBeenCalled();
 expect(selectedIds.value).toEqual(['private']);
});

it('clears an obsolete completion when the user starts a new selection', async () => {
 vi.mocked(http).mockResolvedValueOnce(Response.json({updated:[{id:'one',is_public:false}]}));
 const selectedIds=ref(['one']);
 const ops=useBulkTrackOperations({tracks:ref([{id:'one',is_public:true}]),selectedIds,allVisibleSelected:ref(true),removeTracks:vi.fn(),confirm:vi.fn().mockResolvedValue(true)});
 await ops.bulkToggleVisibility();
 expect(ops.success.value).toBeTruthy();
 ops.toggleSelection('one');
 expect(ops.success.value).toBeNull();
});
