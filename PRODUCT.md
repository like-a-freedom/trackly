# Trackly

<!-- impeccable:product-schema 1 -->

## Platform

web

## Product Purpose

Store GPS tracks, find and assess them on a map, import GPX/KML recordings, construct routes, and obtain a permanent link to a saved result.

## Users

People storing recorded GPS tracks and planning routes. Anonymous session owners and authenticated account owners can manage their own tracks. Other visitors can inspect accessible tracks.

## Capabilities and Constraints

Vue, Leaflet, Rust/Axum, PostgreSQL/PostGIS. Preserve geometry, segments, waypoints, POI, supported categories, recorded series, routing, Undo/Redo and export. Recorded measurements and planned estimates have different meanings. Ownership is enforced by the API. Feature flags control auth and editor availability. Automatic routing requires a supported region and a loaded road network.

## Brand Commitments

Trackly. Drawing starts directly on the map. Route details can change at any point. A working pane and a linked elevation profile share the screen on desktop. A phone shows one expanded panel at a time. English is the current interface language.

## Evidence on Hand

See the [interaction specification](docs/specs/interface.md), [editor](docs/specs/editor.md), [track formats and permissions](docs/specs/tracks.md) and [authentication](docs/specs/auth.md).

## Product Principles

- One owner for editable content; contextual tools follow the selected object.
- Preserve work and communicate the exact saved revision.
- Keep the map usable on a small phone.
- Make errors, missing data and permissions explicit.
- Preserve recorded data when planning a derived route.
