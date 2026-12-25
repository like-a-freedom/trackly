const API_BASE = '';

interface MigrationResult {
    tracks_migrated: number;
    pois_migrated: number;
}

/**
 * Migrate anonymous session tracks to user account.
 *
 * @param accessToken - Current access token
 * @param sessionId - Anonymous session ID to migrate from
 * @returns Object with counts of migrated tracks and POIs
 */
export async function migrateSessionTracks(accessToken: string, sessionId: string): Promise<MigrationResult> {
    if (!accessToken || !sessionId) {
        return { tracks_migrated: 0, pois_migrated: 0 };
    }

    const response = await fetch(`${API_BASE}/api/auth/migrate-session-tracks`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ session_id: sessionId })
    });
    if (!response.ok) throw new Error('Could not link guest tracks');

    const data = await response.json();
    const tracks = data.tracks_migrated ?? data.migrated_count;
    const pois = data.pois_migrated ?? 0;
    if (!Number.isSafeInteger(tracks) || tracks < 0 || !Number.isSafeInteger(pois) || pois < 0) {
        throw new Error('Invalid track linking response');
    }
    return { tracks_migrated: tracks, pois_migrated: pois };
}
