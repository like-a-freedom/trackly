# ADR 0045: Keep editor track categories optional

## Status

Accepted.

## Context

`POST /api/tracks/create` accepts an omitted category list or `categories: []`. The editor also PATCHes metadata after creating or updating geometry, so rejecting an empty list in that PATCH caused a valid uncategorized track to report an incomplete save.

## Decision

`PATCH /api/tracks/{id}/categories` accepts `categories: []` to clear all categories and returns that empty list in its successful response. Nonempty lists replace all categories. Ownership verification, category count and byte limits, and rejection of blank entries still apply. The PATCH category list remains required; omission is not an implicit clear.

The multipart upload workflow retains its existing category requirement. This change only aligns editor creation and category replacement; it needs no schema migration or new request fields.

## Consequences

Existing clients sending nonempty categories keep their behavior. Editor users may save without selecting a category. A partially completed save retains its created track ID and local draft; retry sends only unconfirmed or changed field writes, then checks the saved geometry, metadata and places before clearing the current draft. A separate recovery draft awaiting the user's decision is preserved.
