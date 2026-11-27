import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, type EffectScope } from 'vue';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('../../http-instance', () => ({ http: vi.fn() }));
vi.mock('../useAuth', () => ({ useAuth: () => ({ user: { value: null } }) }));
import { http } from '../../http-instance';
import { useTrackEditor } from '../useTrackEditor';

const preview = () => ({ ok: true, json: async () => ({
    geometry: { type: 'LineString', coordinates: [[30, 50], [32, 52]] },
    waypoints: [[0, 1]], original_points: 3, simplified_points: 2,
    compression_ratio: 0.66, tolerance_used: 1,
}) } as Response);
const elevation = () => ({ ok: true, json: async () => ({ elevation_profile: [{ distance: 0, elevation: 100 }] }) } as Response);
const scopes: EffectScope[] = [];
function createEditor() {
    const scope = effectScope(); scopes.push(scope);
    const editor = scope.run(() => useTrackEditor())!;
    editor.routing.setMode('manual');
    editor.appendTrace([[50, 30], [51, 31], [52, 32]]);
    return { editor, scope };
}

describe('editor preview ownership', () => {
    beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); localStorage.clear(); setActivePinia(createPinia()); });
    afterEach(() => { scopes.splice(0).forEach(scope => scope.stop()); vi.useRealTimers(); });

    it('undoes optimization as one complete geometry change', async () => {
        vi.mocked(http).mockResolvedValue(preview());
        const { editor } = createEditor();
        await editor.previewOptimization(0.5);
        expect(editor.applyOptimizationPreview()).toBe(true);
        editor.handleUndo();
        expect(editor.segments.value[0].points).toEqual([[50, 30], [51, 31], [52, 32]]);
        editor.handleRedo();
        expect(editor.totalPoints.value).toBe(2);
    });

    it('publishes debounced optimizer loading and result to the editor', async () => {
        let resolve!: (value: Response) => void;
        vi.mocked(http).mockImplementation(() => new Promise(done => { resolve = done; }));
        const { editor } = createEditor();
        editor.setOptimizerTargetRatio(0.5);
        await vi.advanceTimersByTimeAsync(500);
        expect(editor.optimizerLoading.value).toBe(true);
        resolve(preview());
        await vi.advanceTimersByTimeAsync(0);
        expect(editor.optimizerPreview.value?.segments[0]).toEqual([[50, 30], [52, 32]]);
        expect(editor.optimizerLoading.value).toBe(false);
    });

    it('discards optimizer results after geometry changes', async () => {
        let resolve!: (value: Response) => void;
        vi.mocked(http).mockImplementation(() => new Promise(done => { resolve = done; }));
        const { editor } = createEditor();
        const pending = editor.previewOptimization();
        editor.appendTrace([[53, 33], [54, 34]]);
        const points = JSON.parse(JSON.stringify(editor.segments.value.map(segment => segment.points)));
        resolve(preview());
        expect(await pending).toBe(false);
        expect(editor.optimizerPreview.value).toBeNull();
        expect(editor.segments.value.map(segment => segment.points)).toEqual(points);
    });

    it('keeps elevation timers independent between editor instances', async () => {
        vi.mocked(http).mockResolvedValue(elevation());
        createEditor(); createEditor();
        await vi.advanceTimersByTimeAsync(600);
        expect(http).toHaveBeenCalledTimes(2);
    });

    it('discards elevation after geometry becomes too short', async () => {
        let resolve!: (value: Response) => void;
        vi.mocked(http).mockImplementation(() => new Promise(done => { resolve = done; }));
        const { editor } = createEditor();
        await vi.advanceTimersByTimeAsync(600);
        editor.handleUndo();
        await vi.advanceTimersByTimeAsync(600);
        resolve(elevation());
        await vi.advanceTimersByTimeAsync(0);
        expect(editor.elevationProfile.value).toEqual([]);
    });

    it('cancels pending previews when the editor scope is disposed', async () => {
        vi.mocked(http).mockResolvedValue(elevation());
        const { editor, scope } = createEditor();
        editor.setOptimizerTargetRatio(0.5);
        scope.stop();
        await vi.advanceTimersByTimeAsync(600);
        expect(http).not.toHaveBeenCalled();
    });

    it('aborts active previews on disposal and ignores late transport completion', async () => {
        const requests: Array<{ signal: AbortSignal; resolve: (response: Response) => void }> = [];
        vi.mocked(http).mockImplementation((_url, options) => new Promise(resolve => {
            requests.push({ signal: options!.signal as AbortSignal, resolve });
        }));
        const { editor, scope } = createEditor();
        editor.setOptimizerTargetRatio(0.5);
        await vi.advanceTimersByTimeAsync(600);
        expect(requests).toHaveLength(2);
        scope.stop();
        expect(requests.every(request => request.signal.aborted)).toBe(true);
        requests[0].resolve(preview());
        requests[1].resolve(elevation());
        await vi.advanceTimersByTimeAsync(0);
        expect(editor.optimizerPreview.value).toBeNull();
        expect(editor.elevationProfile.value).toEqual([]);
    });
});
