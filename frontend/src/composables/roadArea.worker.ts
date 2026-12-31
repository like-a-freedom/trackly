import { openDB } from 'idb';
import { splitArea, type Area } from './roadWindows';

const primary = 'https://overpass-api.de/api/interpreter';
const backup = 'https://maps.mail.ru/osm/tools/overpass/api/interpreter';
const limit = 12 * 1024 * 1024;

async function request(source: string, area: Area, signal: AbortSignal) {
    const query = encodeURIComponent(`[out:json][timeout:20];way["highway"](${area});out body geom qt;`);
    const response = await fetch(source + '?data=' + query, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal,
    });
    if (response.status === 413) return null;
    if (!response.ok || !response.body) throw new Error('Road download failed');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '',
        size = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
            await reader.cancel();
            return null;
        }
        text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const result = JSON.parse(text);
    if (/out of memory/i.test(result.remark)) return null;
    if (!Array.isArray(result.elements) || 'remark' in result) throw new Error('Incomplete extract');
    return text;
}

// Start the backup immediately on failure, or after a slow single-area request.
// For a corridor, two windows are already in flight so only retry on failure.
async function download(area: Area, single: boolean) {
    if (!single) {
        try {
            return await request(primary, area, AbortSignal.timeout(22000));
        } catch {
            return request(backup, area, AbortSignal.timeout(22000));
        }
    }
    const controller = new AbortController();
    const signal = controller.signal;
    const timeout = setTimeout(() => controller.abort(), 45000);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const first = request(primary, area, signal);
        const startBackup = new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 2200);
            first.catch(() => resolve());
        });
        return await Promise.any([first, startBackup.then(() => request(backup, area, signal))]);
    } finally {
        clearTimeout(timer);
        clearTimeout(timeout);
        controller.abort();
    }
}

self.onmessage = async ({
    data: { areas, profile, wasmUrl },
}: MessageEvent<{ areas: Area[]; profile: string; wasmUrl: string }>) => {
    try {
        const [db, wasm] = await Promise.all([
            openDB('trackly-road-areas', 2, {
                upgrade(db, version, _nextVersion, tx) {
                    const store = version === 0 ? db.createObjectStore('areas') : tx.objectStore('areas');
                    store.createIndex('by-time', 'time');
                },
            }).catch(() => null),
            import(/* @vite-ignore */ wasmUrl),
        ]);
        await wasm.default();
        const network = new wasm.RoadNetwork(profile);
        let done = 0;
        async function ingest(area: Area) {
            const key = area.join(',');
            const cached = await db?.get('areas', key).catch(() => null);
            const fresh = cached && Date.now() - cached.time < 7 * 86400000;
            const text = fresh ? cached.text : await download(area, areas.length === 1);
            // A null cache entry remembers a split, not an empty road network.
            if (text === null) {
                const halves = splitArea(area);
                if (!halves) throw new Error('Area too dense');
                await ingest(halves[0]);
                await ingest(halves[1]);
            } else {
                network.add(text);
            }
            if (text !== null) self.postMessage({ progress: Math.floor((90 * done) / areas.length) });
            if (db && !fresh) {
                try {
                    const tx = db.transaction('areas', 'readwrite');
                    await tx.store.put({ text, time: Date.now() }, key);
                    const oldest = await tx.store.index('by-time').getAllKeys();
                    for (const expired of oldest.slice(0, -12)) await tx.store.delete(expired);
                    await tx.done;
                } catch {
                    /* Routing also works when storage is full. */
                }
            }
        }
        let next = 0;
        async function consume() {
            while (next < areas.length) {
                await ingest(areas[next++]);
                done++;
                self.postMessage({ progress: Math.floor((90 * done) / areas.length) });
            }
        }
        await Promise.all([consume(), consume()]);
        const pack = network.pack();
        const graph = pack.graph,
            nodes = pack.nodes;
        pack.free();
        self.postMessage({ graph, nodes }, { transfer: [graph.buffer, nodes.buffer] });
    } catch (error) {
        const message = String(error);
        const reason = message.includes('No routing network')
            ? 'empty'
            : message.includes('Area too dense')
              ? 'dense'
              : 'failed';
        self.postMessage({ error: reason });
    }
};
