# Track editor

Mode: Operate. Follow the [editor specification](../../docs/specs/editor.md) and shared Trackly controls.

## Direction contract

THESIS: The map is the editor. A first click starts a route and all details remain editable throughout.
OWN-WORLD: White controls with fine borders, dark type, blue actions and a white casing around the track keep geographic detail legible. Use real Leaflet tiles and system type.
STORY: Draw, switch routing by activity, place stops, edit points or metadata, explore the elevation profile and save in any order allowed by the geometry. A manual leg can interrupt automatic routing without changing the next leg. Rebuilding the active segment requires confirmation and supports Undo.
FIRST VIEWPORT: Keep Back, title, save state, Undo, Redo and Save reachable. Expose activity and drawing tool directly on the map. Show Points, Details and Tools in one optional left pane and elevation below the map. On a phone, use one open panel at a time.
FORM: User-selected combination of [map, editable details and linked profile](../../docs/specs/interface.md), implemented in Vue and Leaflet. The user identified nakarte.me as the reference for drawing quickly. No raster design comp or generated illustration.
QUALITY BAR: One click starts the route. Switching activity leaves previous geometry intact. The elevation cursor identifies the matching position on the map. At 320 px a person can still reach Save, change activity and add the next point. All three metrics stay on one row for the five-anchor desktop example.
FINISH: Check drawing, profile and panels at desktop and phone widths with the [interaction regressions](../../frontend/e2e/design-mitigation.spec.ts).

## Evidence limits

The built Vue client, local Rust API, isolated PostGIS and real regional WASM road packs were exercised in Chromium and mobile WebKit emulation. Layout checks also use fixtures. The included road packs cover Dmitrov–Pravdinsky only. Physical devices, VoiceOver and user timings remain unverified.
