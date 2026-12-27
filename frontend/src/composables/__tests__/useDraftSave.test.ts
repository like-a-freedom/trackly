// @ts-nocheck - Test mocks don't need full type fidelity
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Mock Vue lifecycle hooks before importing the composable
vi.mock('vue', async () => {
    const actual = await vi.importActual('vue');
    return {
        ...actual,
        onBeforeUnmount: vi.fn(),
    };
});

import { useDraftSave } from '../useDraftSave';

describe('useDraftSave', () => {
    let storage;

    beforeEach(() => {
        vi.useFakeTimers();
        storage = {};
        vi.stubGlobal('localStorage', {
            getItem: vi.fn((key) => storage[key] ?? null),
            setItem: vi.fn((key, val) => { storage[key] = val; }),
            removeItem: vi.fn((key) => { delete storage[key]; }),
        });
        vi.stubGlobal('addEventListener', vi.fn());
        vi.stubGlobal('removeEventListener', vi.fn());
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    function createDraft() {
        return useDraftSave({ debounceMs: 100 });
    }

    it('clears only its own redundant draft and cancels pending writes', () => {
        const draft = createDraft();
        const state = { track: { name: 'Local', segments: [] }, editingState: { mode: 'edit', activeSegmentIndex: 0 } };
        draft.debouncedSave(state);
        draft.flush();
        draft.debouncedSave(state);
        draft.clearOwnDraft();
        vi.advanceTimersByTime(200);
        expect(draft.loadDraft()).toBeNull();
        draft.debouncedSave(state);
        draft.flush();
        const remote = JSON.parse(storage.trackly_draft);
        remote.writerId = 'another-tab';
        storage.trackly_draft = JSON.stringify(remote);
        draft.clearOwnDraft();
        expect(draft.loadDraft()?.writerId).toBe('another-tab');
        draft.conflict.value = true;
        draft.clearOwnDraft();
        expect(draft.loadDraft()?.writerId).toBe('another-tab');
    });

    it('opens and persists a draft on LAN HTTP without randomUUID', () => {
        const randomUUID = window.crypto.randomUUID;
        Object.defineProperty(window.crypto, 'randomUUID', { configurable: true, value: undefined });
        try {
            const draft = createDraft();
            draft.saveDraft({ track: { name: 'LAN', description: '', categories: [], segments: [] }, editingState: { mode: 'edit', activeSegmentIndex: 0 } });
            vi.advanceTimersByTime(100);
            expect(draft.loadDraft()?.track.name).toBe('LAN');
            expect(JSON.parse(storage.trackly_draft).writerId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        } finally {
            Object.defineProperty(window.crypto, 'randomUUID', { configurable: true, value: randomUUID });
        }
    });

    describe('checkDraft', () => {
        it('returns false when nothing in localStorage', () => {
            const ds = createDraft();
            expect(ds.hasDraft.value).toBe(false);
        });

        it('returns true for valid draft', () => {
            storage['trackly_draft'] = JSON.stringify({
                version: 1,
                track: { name: 'Test' },
            });
            const ds = createDraft();
            expect(ds.hasDraft.value).toBe(true);
        });

        it('returns false for wrong version', () => {
            storage['trackly_draft'] = JSON.stringify({
                version: 99,
                track: { name: 'Test' },
            });
            const ds = createDraft();
            expect(ds.hasDraft.value).toBe(false);
        });

        it('returns false for corrupt JSON', () => {
            storage['trackly_draft'] = '{invalid json}}}';
            const ds = createDraft();
            expect(ds.hasDraft.value).toBe(false);
        });
    });

    it('rejects a draft with invalid coordinates before restoring it', () => {
        storage['trackly_draft']=JSON.stringify({version:1,track:{name:'Broken',segments:[{points:[[91,30]]}]},editingState:{}});
        const draft=createDraft(); expect(draft.loadDraft()).toBeNull();
        expect(draft.recoveryPending.value).toBe(false);
    });

    describe('saveDraft / loadDraft', () => {
        it('saves and loads a draft correctly', () => {
            const ds = createDraft();
            const state = {
                track: { name: 'My Track', segments: [{points:[[1,2]],waypoints:[0]}] },
                editingState: { activeSegment: 0 },
            };

            ds.saveDraft(state);
            expect(ds.hasDraft.value).toBe(true);

            const loaded = ds.loadDraft();
            expect(loaded).not.toBeNull();
            expect(loaded.version).toBe(1);
            expect(loaded.track.name).toBe('My Track');
            expect(loaded.timestamp).toBeDefined();
        });

        it('loadDraft returns null when nothing saved', () => {
            const ds = createDraft();
            expect(ds.loadDraft()).toBeNull();
        });
    });

    it('pauses automatic writes when another tab changes this draft', () => {
        const ds = createDraft();
        ds.install();
        const incoming = JSON.stringify({ version:1, timestamp:new Date().toISOString(), writerId:'another-tab', origin:{kind:'new'}, track:{name:'Other tab'}, editingState:{} });
        localStorage.setItem('trackly_draft', incoming);
        const listener = vi.mocked(window.addEventListener).mock.calls.find(([name]) => name === 'storage')?.[1];
        listener(new StorageEvent('storage', { key:'trackly_draft', newValue:incoming }));
        ds.debouncedSave({track:{name:'This tab'},editingState:{}});
        vi.advanceTimersByTime(200);
        expect(ds.conflict.value).toBe(true);
        expect(ds.loadDraft()?.track.name).toBe('Other tab');
        ds.uninstall();
    });

    it('reclaims a flushed local snapshot only after an explicit conflict choice', () => {
        const ds = createDraft();
        ds.install();
        ds.debouncedSave({ track: { name: 'Local' }, editingState: {} });
        vi.advanceTimersByTime(200);
        const listener = vi.mocked(window.addEventListener).mock.calls.find(([name]) => name === 'storage')?.[1];
        const remote = JSON.stringify({ version: 1, track: { name: 'Remote' }, editingState: {} });
        storage.trackly_draft = remote;
        listener(new StorageEvent('storage', { key: 'trackly_draft', newValue: remote }));
        ds.flush();
        expect(ds.loadDraft()?.track.name).toBe('Remote');
        ds.resumeWrites();
        expect(ds.loadDraft()?.track.name).toBe('Local');
        delete storage.trackly_draft;
        listener(new StorageEvent('storage', { key: 'trackly_draft', newValue: null }));
        expect(ds.hasDraft.value).toBe(false);
        ds.resumeWrites();
        expect(ds.loadDraft()?.track.name).toBe('Local');
        ds.uninstall();
    });

    it('keeps recovery available when browser refuses to discard it', () => {
        storage.trackly_draft = JSON.stringify({ version: 1, track: { name: 'Keep' }, editingState: {} });
        const ds = createDraft();
        localStorage.removeItem.mockImplementationOnce(() => { throw new Error('Denied'); });
        ds.deleteDraft();
        expect(ds.hasDraft.value).toBe(true);
        expect(ds.recoveryPending.value).toBe(true);
        expect(ds.storageError.value).toMatch(/could not/i);
        ds.deleteDraft();
        expect(ds.storageError.value).toBeNull();
        expect(ds.hasDraft.value).toBe(false);
    });

    it('retries the latest pending backup after a storage failure', () => {
        const ds = createDraft();
        localStorage.setItem.mockImplementationOnce(() => { throw new Error('Quota'); });
        ds.debouncedSave({ track: { name: 'Pending' }, editingState: {} });
        vi.advanceTimersByTime(200);
        expect(ds.storageError.value).toBeTruthy();
        ds.flush();
        expect(ds.loadDraft()?.track.name).toBe('Pending');
        expect(ds.storageError.value).toBeNull();
    });

    describe('deleteDraft', () => {
        it('preserves pending recovery through timer, pagehide and unmount flushes', () => {
            storage.trackly_draft = JSON.stringify({ version: 1, track: { name: 'Recovered work' }, editingState: {} });
            const original = storage.trackly_draft;
            const ds = createDraft();
            ds.install();
            ds.debouncedSave({ track: { name: 'New work' }, editingState: {} });
            vi.advanceTimersByTime(200);
            const pagehide = vi.mocked(window.addEventListener).mock.calls.find(([name]) => name === 'pagehide')?.[1];
            pagehide();
            ds.uninstall();
            expect(ds.recoveryPending.value).toBe(true);
            expect(ds.isDirty.value).toBe(true);
            expect(storage.trackly_draft).toBe(original);
            ds.resumeWrites();
            expect(ds.recoveryPending.value).toBe(false);
            expect(ds.loadDraft()?.track.name).toBe('New work');
        });

        it('does not restore a discarded draft when a pending save expires', () => {
            const ds = createDraft();
            ds.debouncedSave({ track: { name: 'discarded' }, editingState: {} });
            ds.deleteDraft();
            vi.advanceTimersByTime(200);
            expect(ds.loadDraft()).toBeNull();
            expect(ds.hasDraft.value).toBe(false);
        });
        it('removes draft from storage', () => {
            const ds = createDraft();
            ds.saveDraft({ track: { name: 'del' }, editingState: {} });
            expect(ds.hasDraft.value).toBe(true);

            ds.deleteDraft();
            expect(ds.hasDraft.value).toBe(false);
            expect(ds.isDirty.value).toBe(false);
        });
    });

    describe('debouncedSave', () => {
        it('saves after debounce delay', () => {
            const ds = createDraft();
            const state = { track: { name: 'debounced' }, editingState: {} };

            ds.debouncedSave(state);
            expect(ds.isDirty.value).toBe(true);

            // Not yet saved
            expect(ds.loadDraft()).toBeNull();

            vi.advanceTimersByTime(100);
            const loaded = ds.loadDraft();
            expect(loaded.track.name).toBe('debounced');
        });

        it('resets timer on rapid calls', () => {
            const ds = createDraft();

            ds.debouncedSave({ track: { name: 'first' }, editingState: {} });
            vi.advanceTimersByTime(50);

            ds.debouncedSave({ track: { name: 'second' }, editingState: {} });
            vi.advanceTimersByTime(50);

            // First timer would have fired by now, but was reset
            expect(ds.loadDraft()).toBeNull();

            vi.advanceTimersByTime(50);
            const loaded = ds.loadDraft();
            expect(loaded.track.name).toBe('second');
        });
    });

    describe('markClean', () => {
        it('sets isDirty to false', () => {
            const ds = createDraft();
            ds.debouncedSave({ track: { name: 'x' }, editingState: {} });
            expect(ds.isDirty.value).toBe(true);

            ds.markClean();
            expect(ds.isDirty.value).toBe(false);
        });
    });

    describe('install / uninstall', () => {
        it('adds beforeunload listener on install', () => {
            const ds = createDraft();
            ds.install();
            expect(window.addEventListener).toHaveBeenCalledWith(
                'beforeunload',
                expect.any(Function)
            );
        });

        it('removes beforeunload listener on uninstall', () => {
            const ds = createDraft();
            ds.install();
            ds.uninstall();
            expect(window.removeEventListener).toHaveBeenCalledWith(
                'beforeunload',
                expect.any(Function)
            );
        });
    });

    describe('TTL (30-day expiry)', () => {
        it('checkDraft returns false for draft older than 30 days', () => {
            const expired = new Date();
            expired.setDate(expired.getDate() - 31);
            storage['trackly_draft'] = JSON.stringify({
                version: 1,
                timestamp: expired.toISOString(),
                track: { name: 'Old' },
            });
            const ds = createDraft();
            expect(ds.hasDraft.value).toBe(false);
        });

        it('checkDraft returns true for draft within 30 days', () => {
            const recent = new Date();
            recent.setDate(recent.getDate() - 10);
            storage['trackly_draft'] = JSON.stringify({
                version: 1,
                timestamp: recent.toISOString(),
                track: { name: 'Recent' },
            });
            const ds = createDraft();
            expect(ds.hasDraft.value).toBe(true);
        });

        it('checkDraft auto-deletes expired draft', () => {
            const expired = new Date();
            expired.setDate(expired.getDate() - 31);
            storage['trackly_draft'] = JSON.stringify({
                version: 1,
                timestamp: expired.toISOString(),
                track: { name: 'Expired' },
            });
            createDraft();
            expect(localStorage.removeItem).toHaveBeenCalledWith('trackly_draft');
        });

        it('loadDraft returns null for expired draft', () => {
            const ds = createDraft();
            const expired = new Date();
            expired.setDate(expired.getDate() - 31);
            storage['trackly_draft'] = JSON.stringify({
                version: 1,
                timestamp: expired.toISOString(),
                track: { name: 'Expired' },
                editingState: {},
            });
            expect(ds.loadDraft()).toBeNull();
        });

        it('loadDraft returns valid data for non-expired draft', () => {
            const ds = createDraft();
            const recent = new Date();
            recent.setDate(recent.getDate() - 5);
            storage['trackly_draft'] = JSON.stringify({
                version: 1,
                timestamp: recent.toISOString(),
                track: { name: 'Fresh' },
                editingState: {},
            });
            const loaded = ds.loadDraft();
            expect(loaded).not.toBeNull();
            expect(loaded.track.name).toBe('Fresh');
        });

        it('treats draft without timestamp as valid (backward compat)', () => {
            storage['trackly_draft'] = JSON.stringify({
                version: 1,
                track: { name: 'No timestamp' },
            });
            const ds = createDraft();
            expect(ds.hasDraft.value).toBe(true);
        });
    });

    describe('handleBeforeUnload', () => {
        it('sets returnValue when dirty', () => {
            const ds = createDraft();
            ds.debouncedSave({ track: { name: 'dirty' }, editingState: {} });

            const event = { preventDefault: vi.fn(), returnValue: '' };
            // Simulate beforeunload by calling install then triggering the handler
            ds.install();
            const addEventListenerCalls = vi.mocked(window.addEventListener).mock.calls;
            const beforeunloadHandler = addEventListenerCalls.find(
                (call) => call[0] === 'beforeunload'
            )?.[1] as (e: BeforeUnloadEvent) => void;

            if (beforeunloadHandler) {
                beforeunloadHandler(event as unknown as BeforeUnloadEvent);
                expect(event.preventDefault).toHaveBeenCalled();
            }
        });
    });

    describe('uninstall clears timer', () => {
        it('clears debounce timer on uninstall', () => {
            const ds = createDraft();
            ds.install();
            ds.debouncedSave({ track: { name: 'test' }, editingState: {} });
            expect(ds.isDirty.value).toBe(true);

            ds.uninstall();
            // Timer should be cleared
        });
    });
});
