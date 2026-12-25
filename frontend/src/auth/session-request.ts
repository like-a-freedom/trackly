/** Mutations of the same-origin session cookie must observe the previous Set-Cookie,
 * including when two tabs restore a session at the same time. */
export function sessionRequest(url: string, init: RequestInit): Promise<Response> {
    const send = () => fetch(url, init);
    return navigator.locks?.request ? navigator.locks.request('trackly-session', send) : send();
}
