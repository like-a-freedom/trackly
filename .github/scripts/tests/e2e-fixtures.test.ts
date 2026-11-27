import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';

const ids = [
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
];
const stored = new Set<string>();
const owners = new Map<string, string>();
const uploadedBodies = new Set<string>();
const deleted: string[] = [];
const foreignId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
let hasForeignTracks = false;
let uploadCount = 0;
const originalBackendUrl = process.env.BACKEND_URL;
let rejectUpload = false;
let server: Server;
let setupTestTracks: () => Promise<Record<string, string>>;
let cleanupTestTracks: (ids: string[]) => Promise<void>;

beforeAll(async () => {
    server = createServer(async (request, response) => {
        const url = new URL(request.url!, 'http://localhost');
        if (request.method === 'GET') {
            const features = hasForeignTracks ? [{ properties: { id: foreignId }, geometry: { type: 'MultiLineString', coordinates: [[[1, 1], [1.001, 1.001]]] } }] : [];
            response.end(JSON.stringify(url.pathname.endsWith('/search') ? [] : url.pathname === `/api/tracks/${foreignId}` ? { id: foreignId, segment_gaps: [] } : { type: 'FeatureCollection', features }));
            return;
        }
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const body = Buffer.concat(chunks);
        if (request.method === 'POST' && url.pathname === '/api/tracks/upload' && !rejectUpload) {
            try {
                const upload = new Request(url, { method: 'POST', headers: { 'content-type': request.headers['content-type']! }, body });
                const form = await upload.formData();
                const session = String(form.get('session_id'));
                const file = form.get('file');
                if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(session) || !(file instanceof Blob) || !(await file.text()).includes('<gpx')) {
                    response.writeHead(400).end(JSON.stringify({ error: 'invalid upload' }));
                    return;
                }
                const geometry = [...(await (file as Blob).text()).matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)"/g)].map(match => [Number(match[1]), Number(match[2])]);
                const digest = createHash('sha256').update(JSON.stringify(geometry)).digest('hex');
                if (uploadedBodies.has(digest)) {
                    response.writeHead(409).end(JSON.stringify({ error: 'duplicate track' }));
                    return;
                }
                uploadedBodies.add(digest);
                const id = ids[uploadCount++];
                stored.add(id);
                owners.set(id, session);
                response.writeHead(201).end(JSON.stringify({ id, url: `/track/${id}` }));
                return;
            } catch {
                response.writeHead(400).end(JSON.stringify({ error: 'invalid multipart' }));
                return;
            }
        }
        if (request.method === 'DELETE') {
            const input = JSON.parse(body.toString());
            const id = url.pathname.split('/').at(-1)!;
            deleted.push(id);
            if (owners.get(id) === input.session_id) stored.delete(id);
            response.end('{}');
            return;
        }
        response.writeHead(400).end(JSON.stringify({ error: 'upload rejected' }));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('HTTP fixture did not bind');
    process.env.BACKEND_URL = `http://127.0.0.1:${address.port}`;
    ({ setupTestTracks, cleanupTestTracks } = await import('../../../frontend/e2e/setup-real-tracks'));
});
beforeEach(() => {
    stored.clear();
    owners.clear();
    uploadedBodies.clear();
    deleted.length = 0;
    uploadCount = 0;
    hasForeignTracks = false;
    rejectUpload = false;
});
afterAll(async () => {
    if (originalBackendUrl === undefined) delete process.env.BACKEND_URL;
    else process.env.BACKEND_URL = originalBackendUrl;
    server.close();
    await once(server, 'close');
});

describe('E2E fixture setup', () => {
    it('uploads real GPX files into an empty backend and cleans up its tracks', async () => {
        const tracks = await setupTestTracks();
        expect(tracks).toEqual({ 'test-track-e2e': ids[0], 'test-track-multi': ids[1], 'test-track-single': ids[2] });
        expect(stored.size).toBe(3);
        await cleanupTestTracks(Object.values(tracks));
        expect(stored.size).toBe(0);
    });

    it('creates independent fixtures despite foreign tracks and cleans only the requested batch', async () => {
        hasForeignTracks = true;
        stored.add(foreignId);
        const first = await setupTestTracks();
        const second = await setupTestTracks();
        expect(Object.values(first)).toEqual(ids.slice(0, 3));
        expect(Object.values(second)).toEqual(ids.slice(3, 6));
        await cleanupTestTracks([...Object.values(first), foreignId]);
        expect([...stored]).toEqual([foreignId, ...ids.slice(3, 6)]);
        expect(deleted).toEqual(ids.slice(0, 3));
        await cleanupTestTracks(Object.values(second));
        expect([...stored]).toEqual([foreignId]);
    });

    it('ships a multi fixture with two retained clusters separated by over 500 metres', () => {
        const gpx = readFileSync(new URL('../../../frontend/e2e/fixtures/gpx/e2e-multi.gpx', import.meta.url), 'utf8');
        const points = [...gpx.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)"/g)].map(match => [Number(match[1]), Number(match[2])]);
        const distances = points.slice(1).map((point, index) => {
            const previous = points[index];
            const radians = Math.PI / 180;
            const latitude = (point[0] - previous[0]) * radians;
            const longitude = (point[1] - previous[1]) * radians;
            const haversine = Math.sin(latitude / 2) ** 2 + Math.cos(point[0] * radians) * Math.cos(previous[0] * radians) * Math.sin(longitude / 2) ** 2;
            return 12742000 * Math.asin(Math.sqrt(haversine));
        });
        expect(distances).toHaveLength(3);
        expect(distances[0]).toBeLessThan(500);
        expect(distances[1]).toBeGreaterThan(500);
        expect(distances[2]).toBeLessThan(500);
    });

    it('rejects setup when required fixtures cannot be created', async () => {
        rejectUpload = true;
        await expect(setupTestTracks()).rejects.toThrow(/fixture/i);
    });
});
