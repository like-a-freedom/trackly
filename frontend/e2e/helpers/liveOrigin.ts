/** Live tests create and delete fixtures. Never infer the target from a developer's LAN. */
function getLiveOrigin(): string {
    const target = process.env.TRACKLY_LAN_URL;
    if (!target) throw new Error('Set TRACKLY_LAN_URL to an isolated Trackly test server.');
    const url = new URL(target);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new Error('TRACKLY_LAN_URL must be an HTTP(S) URL without credentials, query or fragment.');
    }
    return url.href.replace(/\/?$/, '/');
}

export const liveOrigin = getLiveOrigin();
