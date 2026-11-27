# ADR 0042: Preserve the server draft API for compatibility

## Status

Accepted pending a product decision on retirement.

## Context

The editor saves in-progress work locally and publishes completed tracks directly. The server also accepts `is_draft` and exposes an owner-authorized publish endpoint. Existing databases may contain server drafts, and the API may have clients outside this repository.

## Decision

Keep the existing server draft and publish contract for compatibility. Do not add a second draft workflow to the editor or remove existing records. A PostGIS integration test exercises publishing by an owner and rejection of another session. The local editor draft and recovery flow remains unchanged.

## Consequences

This API is a compatibility surface rather than a feature exposed in the current UI. Removing it or adding UI for server drafts requires a product decision and a migration path for existing records.
