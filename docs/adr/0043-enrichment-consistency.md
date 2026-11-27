# ADR 0043: Guard derived measurements by geometry revision

## Status

Accepted

## Decision

A monotonically increasing geometry revision changes when stored geometry changes. Elevation and slope are invalidated with an editable geometry change and committed together only if both the revision and geometry still match the captured request. Metadata-only edits preserve derived values. The queue bounds accepted work and applies backpressure instead of spawning an unbounded fallback.

## Consequences

Upload latency may increase when the queue is saturated. The queue is in memory: cancellation before admission or a process restart can leave a stored track without enrichment. The existing explicit enrichment endpoint permits retry; durable scheduling is not provided by this decision.
