# ADR 0010: Drop Shallow Wrapper Structs

> Актуализация · 25 декабря 2026. Решение сохраняет исторические имена. Классификатор затем удалён по [ADR 0014](0014-yagni-auto-classification.md) и [ADR 0025](0025-complete-auto-classification-removal.md); актуальная загрузка — `backend/src/track_upload.rs`, а не `services/track_upload.rs`.

## Status
Accepted

## Context
Four structs held no state and delegated to free functions:
- `GpxExportService` (unit struct, zero fields)
- `TrackClassifier` (unit struct, zero fields)
- `PoiDeduplicationService` (unit struct, zero fields)
- `TrackUploadService` (held `pool: Arc<PgPool>`)

Each struct added one layer of indirection with no benefit.

## Decision
Convert all four to free functions. `GpxExportService` → `gpx_export::{generate_gpx, sanitize_filename}`. `TrackClassifier` → `classify_track()`. `PoiDeduplicationService` → `poi_deduplication::{link_pois_to_track, ...}`. `TrackUploadService` → `track_upload::upload_track(pool, request)`.

## Consequences
- Callers gain locality (one fewer hop)
- `pool` parameter threaded through `upload_track` (previously stored in struct)
- No behavior change
