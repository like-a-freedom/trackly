# ADR 0044: Make forwarding-header trust explicit

## Status

Accepted

## Context

OAuth login rate limiting and suspicious-activity checks used the first client-supplied
`X-Forwarded-For` value. The development backend is reachable directly, and Caddy forwarded
incoming identity headers unchanged. An arbitrary value could evade per-IP limits or fail
PostgreSQL's `inet` conversion.

## Decision

Use the socket peer address by default. Axum attaches connection information to requests.
Only `TRUST_PROXY_HEADERS=true` enables forwarding headers, and accepted values must parse as
IP addresses. Invalid or absent header values fall back to the socket peer.

Caddy overwrites `X-Forwarded-For` and `X-Real-IP` with its immediate connection peer instead
of preserving client-supplied identity. All Compose variants pass the explicit configuration,
defaulting to `false`.

Enable trust only when every request reaches the backend through a controlled proxy that
sanitizes these headers and direct access to the backend is blocked. The flag trusts headers
globally; it is not a proxy CIDR allowlist.

## Consequences

With the safe default, users behind a proxy share that proxy's login rate-limit bucket and
IP-based activity history. Deployments that need per-client limits must deliberately enable
trust and enforce the network boundary. Production Compose does not publish the backend's
port; the development mapping remains useful for local work and must not be publicly exposed
when trust is enabled.

When another proxy sits in front of Caddy, Caddy reports that proxy's address. A deployment
must configure and verify its outer proxy trust separately before relying on end-user IPs.

Unit regressions cover spoofed/invalid headers and peer fallback. A Docker test exercises the
real Caddy boundary with spoofed headers, and Compose configuration tests check the default
and explicit opt-in in all three variants.
