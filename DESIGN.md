---
name: Trackly
description: A calm, structured workspace for GPS tracks and route planning.
colors:
  ink: "#17283d"
  muted: "#52647a"
  surface: "#ffffff"
  canvas: "#f3f6fa"
  line: "#d6dfe9"
  action: "#245bd7"
  action-hover: "#194aa5"
  active: "#0d47a1"
  soft: "#eff6ff"
  success: "#15703e"
  warning: "#8a5600"
  danger: "#c62828"
  focus-ring: "#10151c"
typography:
  metadata:
    fontFamily: 'system-ui, sans-serif'
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.25
  body:
    fontFamily: 'system-ui, sans-serif'
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.55
  title:
    fontFamily: 'system-ui, sans-serif'
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.25
  track-title:
    fontFamily: 'system-ui, sans-serif'
    fontSize: "1.4063rem"
    fontWeight: 600
    lineHeight: 1.25
  editor-title:
    fontFamily: 'system-ui, sans-serif'
    fontSize: "1.75rem"
    fontWeight: 600
    lineHeight: 1.25
rounded:
  control: "8px"
  tool: "4px"
  top-bar-button: "12px"
  pill: "999px"
spacing:
  compact: "4px"
  small: "8px"
  field: "12px"
  panel: "16px"
components:
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
    height: "44px"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
    height: "44px"
  field-shared:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
    height: "44px"
  tool-active:
    backgroundColor: "{colors.action}"
    textColor: "{colors.surface}"
    rounded: "{rounded.tool}"
    size: "44px"
  field-coordinate:
    rounded: "{rounded.tool}"
    padding: "0 12px"
    height: "44px"
  task-pane:
    backgroundColor: "{colors.surface}"
    padding: "16px"
    width: "clamp(318px, 26vw, 374px)"
---

# Design System: Trackly

## Overview

**Creative North Star: "The Map Workspace"**

Trackly uses white working surfaces, cool neutrals, dark ink and blue actions. Geography provides the visual content; controls provide a quiet structure around it. System typography keeps the interface familiar and compact.

The map, track viewer, account and sign-in share the editor’s surfaces, control sizes, type scale and focus treatment. These screens retain their existing layouts and interaction patterns. The [interaction specification](docs/specs/interface.md) covers compact controls, keyboard behavior and recovery.

**Key Characteristics:**
- Calm neutral surfaces with a functional blue accent.
- Compact, readable system typography.
- Contextual editing with clear selected states.
- Borders for structure; restrained shadows over geography.

## Colors

The palette separates working surfaces from map imagery with cool neutral borders and a single action hue.

### Primary
- **Action Blue** (`action`): new primary actions, selected drawing tools and active task tabs.
- **Deep Action Blue** (`action-hover`, `active`): shared map-control interaction states.
- **Pale Action Wash** (`soft`): tool hover, instructions and existing metric chips.

### Neutral
- **Dark Ink** (`ink`): primary control text.
- **Muted Slate** (`muted`): secondary text and inactive task tabs.
- **White Surface** (`surface`): task panes and controls.
- **Cool Canvas** (`canvas`): application workspace backdrop.
- **Quiet Line** (`line`): divisions between working regions and field borders.
- **Dark Focus** (`focus-ring`): keyboard focus outline on shared controls.

Success, warning and danger tokens communicate status, rather than additional brand accents. Existing status chips have local tonal treatments. Preserve their semantic meaning without presenting those local colors as a second shared palette.

**The Functional Accent Rule.** Use blue for actions and selection; let the map supply decorative color.

## Typography

The new foundation declares `system-ui, sans-serif`. The application body currently retains its explicit native stack (`-apple-system`, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif); there is no downloaded brand font.

The frontmatter records the shared role scale from the shared style tokens: metadata, body, panel title, track tooltip title and a reserved editor-title size. Normal, medium and bold weights are 400, 500 and 600; snug multi-line values use line-height 1.4. These roles guide new work. Some existing editor components still use local sizes, including 12px compact metrics. The reserved editor-title token does not mean a large heading currently renders in the editor.

Mobile text fields use a 16px minimum in the shared responsive foundation. Prefer sentence case and concise labels; retain descriptive text for unfamiliar operations.

## Layout

Shared spacing follows the small steps documented in the frontmatter. Components use compact internal gaps and more generous pane padding. Layout remains specific to each surface.

[The editor](.impeccable/surfaces/track-editor.md) opens directly on the map. Back, editable title, status, history and Save stay available. Activity and drawing method sit on the map. The route summary opens a linked elevation profile below it. On a map canvas at least 1060px wide the collapsed summary floats at the lower left and tools align to the lower right.

Points, Details and Tools share one optional left pane, 318–374px wide on desktop. Below 760px the header occupies its own row and the pane usually opens below the map, up to 50dvh or 460px. When height falls to 520px or less, widths from 560px to 759px use a narrower side pane. Below 560px wide at that height, an open pane takes the available space so inputs remain usable with the keyboard open. On phones the pane and expanded profile are mutually exclusive. Preserve map attribution and keep the drawing controls reachable. The activity and method selectors use native controls at every width.

Track details use a full-width bottom panel with independently scrolling content. Allow half the viewport height with a minimum of 200px when expanded. The map retains the full viewport width. The title and actions share a row when space permits and wrap on narrow screens. Keep the action buttons visible even for long names. At 900px and above the summary sits beside the profile in a centered area up to 1600px wide. Keep the header sticky until a long title is expanded. On phones put distance and duration before the chart and secondary metrics below it.

The home map uses 44px tools with an 8px gap and a 16px edge inset, reduced to 12px on narrow screens or coarse pointers. Include safe-area insets. Keep hints clear of nearby buttons. Filters and import preserve access to the zoom column and use one scroll region each, a sticky heading and a bottom shadow while more content is available.

Map search uses a light Spotlight palette up to 640px wide. Start with one white row, a search icon, a borderless field and Esc (Cancel on touch or narrow screens). Keep the top edge fixed as results appear. Mark the active row in blue and keep it visible as the user moves with the arrow keys. Escape returns focus to the trigger. In track details, Escape first cancels an active inline edit. Account rows keep selection, title and visibility as separate actions. Allow two lines for names on smaller screens.

## Elevation & Depth

Use opaque white surfaces and thin neutral borders over map imagery. Map tools, the editor heading and floating panels share one shadow. Hover changes the surface and icon colors while the shadow stays steady. Modal content uses a 40% ink scrim. Spotlight uses a soft shadow without an outer stroke, 14px corners, a 24% ink scrim and 3px of background blur. When reduced transparency is requested, use the standard scrim and skip the blur.

**The Structural Depth Rule.** Use elevation to separate controls from geography or to identify an overlay; do not add decorative shadows to every section.

## Shapes

Floating map tools and panels use 12px corners. Nested controls and fields use the 8px control radius. Coordinate inputs keep their tighter corners. The edge of a structural pane remains straight where it meets the map.

## Components

### Buttons

Shared primary actions use blue, secondary actions use white with neutral borders, and destructive actions use the danger color. Their shared corners use the control radius. Primary hover deepens the blue; secondary hover uses the canvas; destructive hover uses its local darker red. Disabled shared actions replace accent fills with neutral backgrounds and muted text, and use a not-allowed cursor. Coordinate actions still use their tighter local controls. Tool buttons use dark ink on a transparent surface; selection fills them blue with white icons. Disabled tool icons become muted and disabled coordinate actions reduce opacity. Keep the 44px touch dimensions on these new controls. The top-bar Save and More actions now include the shared primary and secondary classes. Existing unlayered component rules coexist with these layered declarations; the frontmatter describes the shared primitive rather than certifying every resulting computed style.

### Inputs / Fields

The shared field primitive uses a surface background, neutral border, control radius, 16px text, muted placeholder and an action-colored caret. It spans its container; disabled fields use canvas and muted text. Coordinate fields are native numeric inputs with a thin neutral border, tight corners and horizontal inset. Native validation and explicit labels remain visible. The shared foundation increases mobile form controls to a minimum 44px height and 16px text. Metadata fields now include the shared field class alongside inspector-local styles.

### Navigation

Task tabs divide available pane width equally. A blue bottom rule, blue text and heavier weight identify the selected tab. Map tools expose their accessible names and selected state. Native menus provide activity and method labels. Preserve focus visibility rather than relying on color alone. Auto-routing displays the manifest coverage name when available. Requests outside its declared bounds receive an explicit coverage message with manual-mode guidance; do not imply worldwide routing. On an unsuccessful sign-in, explain the next action without showing provider diagnostics. Keep account settings out of the signed-out state.

### Chips / Containers

The editor summary groups distance, estimated time and ascent with a separate control for the elevation profile. Keep values with their units and give the control room even for four-digit climbs. The task pane uses a white background, a thin dividing border and internally scrollable content.

## Do's and Don'ts

### Do:
- **Do** use the shared neutral and action tokens for new workspace controls.
- **Do** keep keyboard focus visible and respect reduced-motion preferences.
- **Do** preserve readable mobile fields and 44px touch controls where established.
- **Do** distinguish recorded measurements from planning estimates in labels.
- **Do** check the relevant surface contract before changing its composition.

### Don't:
- **Don't** add decorative color or imagery that competes with geography.
- **Don't** duplicate editing controls across competing panes in the editor.
- **Don't** hide adjacent map tools behind panels or hints.
- **Don't** replace visible state, labels or status copy with color alone.

### Disclosure motion

All mounted or display-toggled overlay surfaces use `ui-reveal`: import,
filters, search, Details, account/editor menus, context menus, dialogs,
inspector disclosures, editor tabs and notifications. Native details use the
same entry keyframes. Motion is a 180ms opacity fade with `--ease-out`, owned
by the outer surface; no scaling or movement of anchored controls. Reduced
motion disables entry animations. Existing Vue transitions retain removal
and focus lifecycle; their shared overlays use the same opacity timing.

### Request failures

Place failure feedback beside the relevant control. The import form uses `ErrorNotice`.
Use a contextual title, a short explanation and a concrete next action. Keep the
user's input and allow an explicit retry; never automatically retry an upload.
The upload form focuses its error notice after failure so it stays reachable
inside the scrolling panel. Do not also publish the same failure as a global toast.

`readApiError` maps HTTP responses to safe `ApiError` messages. Never render raw
response bodies, JSON envelopes, HTML, SQL or browser exception messages. Known
file/category validation errors receive specific guidance; unknown failures use
safe fallback copy. The collapsed “Technical details” disclosure contains only
the HTTP status, request method/path and optional error reference. Backend 500
responses carry `error_id` and `x-error-id`; the same reference is logged with the
underlying cause. These fields help support investigate without exposing internals.


### Data availability and numeric filters

This is the canonical policy for map filters, track details, charts and editor statistics.

- Omit optional metrics, chart modes and filter options when underlying data is absent. Omit headings with no visible content. Do not substitute zero, `N/A` or repeated “(no data)” labels for missing optional measurements.
- Finite zero is meaningful when the measurement was recorded (for example pause time or flat terrain). Domain validity still applies: missing timing must not appear as `0s`.
- A numeric filter always has a usable slider, including when just one track is available or every track has the same value. Length and elevation gain domains start at zero and extend to the observed maximum (at least 1 km / 1 m for an all-zero dataset). Slope includes zero and the observed signed extremes (at least 1% maximum). These bounds define selectable thresholds, not fabricated measurements. Never replace a filter with an unexplained read-only metric.
- Preserve filter controls, available domains and selections when filtering returns no matches. Filtered responses must not clamp the user's selection or redefine capability availability. Keep Reset reachable.
- Loading preserves current content with a loading indicator; failed requests use the shared request-error pattern and recovery. Neither state is “no data”.
- Disable an action only for a temporary, actionable prerequisite, such as saving in progress. Explain the prerequisite when not obvious. Deployment-disabled features are omitted.
- Empty editable fields remain available to owners through an Add action. Required form fields remain visible and validate inline; missing read-only optional fields are omitted.
- Entirely empty maps use the no-tracks state; empty filtered results provide adjustment/reset guidance. Avoid nested scrolling in filter category lists; the containing panel owns viewport overflow.

Implementation: `domain/metricAvailability.ts` checks finite numeric presence; presentation components apply domain validity and omit empty sections. Filter availability persists once observed for the lifetime of the map control.

Research: [NN/g dropdown guidelines](https://www.nngroup.com/articles/drop-down-menus/) warn against disappearing interdependent options and favor spatial consistency. [Carbon empty states](https://www.carbondesignsystem.com/building-blocks/core/patterns/empty-states) distinguishes missing data, user-action results and system failures. Hiding initially irrelevant optional metrics is Trackly's contextual decision, not a universal rule to hide disabled controls.

## Inline errors

Use [ErrorNotice](frontend/src/components/ErrorNotice.vue) for errors near fields, actions and panels. Keep the message in the normal ink color. Use the danger color for the small alert icon. Wrap long names and references within the panel. Add a surface only when the message floats over the map or needs its own diagnostic block. Keep retry actions reachable at 320 px and with the keyboard open. See the [interface contract](docs/specs/interface.md#ошибки).
