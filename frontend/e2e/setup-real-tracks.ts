/**
 * Setup real tracks in the backend for E2E tests
 * This replaces synthetic fixtures with real API calls
 */

import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:8080';

interface TrackInfo {
  id: string;
  name: string;
}

/**
 * Upload a GPX file to the backend and return track ID
 */
async function uploadGpxFile(filePath: string, trackName: string, sessionId: string, latitudeOffset: number): Promise<TrackInfo> {
  // Keep each suite's geometry distinct while preserving segment distances.
  const gpxContent = readFileSync(filePath, 'utf8').replace(/lat="(-?\d+(?:\.\d+)?)"/g, (_, latitude: string) => `lat="${(Number(latitude) + latitudeOffset).toFixed(12)}"`);

  const form = new FormData();
  form.append('file', new Blob([gpxContent], { type: 'application/gpx+xml' }), `${trackName}.gpx`);
  form.append('categories', 'e2e-test');
  form.append('session_id', sessionId);
  form.append('name', trackName);

  for (let att = 1; att <= 6; att++) {
    const response = await fetch(`${BACKEND_URL}/api/tracks/upload`, {
      method: 'POST',
      body: form
    });

    if (response.ok) {
      const data = await response.json();
      return { id: data.id || data.track_id, name: trackName };
    }

    const errorText = await response.text();
    console.warn('Upload attempt', att, 'failed:', response.status, errorText);

    // Handle cooldown / rate limit
    if (response.status === 429) {
      const m = typeof errorText === 'string' && errorText.match && errorText.match(/Please, wait (\d+) seconds/);
      if (m) {
        const sec = Number(m[1]) || 1;
        console.warn('Server requested wait', sec, 'seconds — sleeping');
        await new Promise(r => setTimeout(r, (sec + 1) * 1000));
        continue;
      }
      const retry = response.headers.get('retry-after');
      if (retry) {
        const sec = Number(retry) || 1;
        console.warn('Retry-After header present, sleeping', sec, 'seconds');
        await new Promise(r => setTimeout(r, (sec + 1) * 1000));
        continue;
      }
      await new Promise(r => setTimeout(r, 1000 * att));
      continue;
    }

    if (response.status >= 500) {
      await new Promise(r => setTimeout(r, 1000 * att));
      continue;
    }

    throw new Error(`Failed to upload GPX: ${response.status} ${response.statusText}\n${errorText}`);
  }

  throw new Error('Failed to upload GPX after retries');
}

/**
 * Create test tracks from fixture data
 * Returns mapping of fixture name to real track ID
 */
const FIXTURE_MAP: Array<{ key: string; name: string; path: string }> = [
  { key: 'test-track-e2e', name: 'E2E Base Track', path: './fixtures/gpx/e2e-base.gpx' },
  { key: 'test-track-multi', name: 'E2E Multi Track', path: './fixtures/gpx/e2e-multi.gpx' },
  { key: 'test-track-single', name: 'E2E Single Track', path: './fixtures/gpx/e2e-single.gpx' }
];

// Keep track of uploads we created so we can clean them up later
const uploadedByTest = new Map<string, string>();

export async function setupTestTracks(): Promise<Record<string, string>> {
  const tracks: Record<string, string> = {};
  const sessionId = randomUUID();
  const latitudeOffset = Number.parseInt(sessionId.replaceAll('-', '').slice(0, 12), 16) / 0xffffffffffff * 0.01;
  try {
    for (const fixture of FIXTURE_MAP) {
      const file = fileURLToPath(new URL(fixture.path, import.meta.url));
      const uploaded = await uploadGpxFile(file, fixture.name, sessionId, latitudeOffset);
      if (!uploaded.id) throw new Error(`Could not create required fixture: ${fixture.name}`);
      tracks[fixture.key] = uploaded.id;
      uploadedByTest.set(uploaded.id, sessionId);
    }
    return tracks;
  } catch (error) {
    await cleanupTestTracks(Object.values(tracks));
    throw new Error('Could not create required E2E fixtures', { cause: error });
  }
}

export async function cleanupTestTracks(trackIds: string[]): Promise<void> {
  // Delete only tracks we uploaded during setup
  try {
    for (const id of trackIds) {
      const sessionId = uploadedByTest.get(id);
      if (!sessionId) continue;
      try {
        const res = await fetch(`${BACKEND_URL}/api/tracks/${id}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'delete', session_id: sessionId })
        });
        if (res.ok) {
          uploadedByTest.delete(id);
          console.log('Deleted uploaded test track:', id);
        } else {
          console.warn('Failed to delete uploaded test track:', id, res.status);
        }
      } catch (err) {
        console.warn('Failed to delete uploaded test track:', id, err);
      }
    }
  } catch (err) {
    console.warn('cleanupTestTracks error:', err);
  }
}

/**
 * Cleanup test tracks after tests complete
 */

