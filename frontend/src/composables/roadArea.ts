import type { Area } from './roadWindows';

export function buildArea(areas: Area[], profile: string, signal: AbortSignal, progress: (pct: number) => void) {
    return new Promise<{ graph: Uint8Array<ArrayBuffer>; nodes: Uint8Array<ArrayBuffer> }>((resolve, reject) => {
        const worker = new Worker(new URL('./roadArea.worker.ts', import.meta.url), { type: 'module' });
        const cancel = () => {
            cleanup();
            reject(new Error('Cancelled'));
        };
        let timer = setTimeout(cancel, 60000);
        function cleanup() {
            clearTimeout(timer);
            signal.removeEventListener('abort', cancel);
            worker.terminate();
        }
        signal.addEventListener('abort', cancel, { once: true });
        worker.onerror = cancel;
        worker.onmessage = ({ data }) => {
            if (typeof data.progress === 'number') {
                progress(data.progress);
                clearTimeout(timer);
                timer = setTimeout(cancel, 60000);
                return;
            }
            cleanup();
            if (data.error) reject(new Error(data.error));
            else resolve(data);
        };
        worker.postMessage({
            areas,
            profile,
            wasmUrl: new URL(import.meta.env.VITE_FAST_PATHS_WASM_URL || '/wasm/fast_paths_wasm.js', location.href)
                .href,
        });
    });
}
