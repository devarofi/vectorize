# Illustrator Parity — Screen Analysis and Plan

> Status: **Implementation in progress** (2026-12-18). Source: a screenshot of Adobe Illustrator 28 (flat landscape illustration, Color / Swatches / Color Guide / Brushes / Layers docks, a third-party plugin panel, a "Place and link / Place and embed" context menu) plus the menu bar. Companion to `04-ILLUSTRATOR-FEATURE-PROGRESS.md` (older, partly stale) — this file is the current source of truth.
>
> Rules kept: no Adobe logos, icon artwork, fonts or proprietary assets; only behaviour is imitated. Image Trace stays out of scope (it would turn arbitrary existing artwork into vectors).

## 1. What the screenshot shows

### Visible
| Area | Items seen |
|---|---|
| Menu bar | File, Edit, Object, Type, Select, Effect, View, Window, Help; Share, search, workspace switcher |
| Control bar (no selection) | Fill, Stroke, Stroke weight, variable-width profile, Brush definition ("5 pt. Round"), Opacity, Style, Document Setup, Preferences, arrange/align menu |
| Document tab | file name, zoom %, **colour mode "CMYK/Preview"**, close button |
| Toolbar (left) | Selection, Direct Selection, Pen, Curvature, Rectangle, Paintbrush, Type, Rotate, Eraser, Scale/Free Transform, Gradient, Eyedropper, Blend, Live Paint, Artboard, Zoom, Hand, fill/stroke chips, colour/gradient/none, draw modes, screen modes, "Edit toolbar" |
| Docks (right) | Color, Swatches / Libraries, Color Guide, Brushes / Stroke / Symbols, Layers (search + filter), collapsed icon strip: Properties, Libraries, Appearance, Gradient, Transparency, Transform, Align, Pathfinder, Export |
| Status bar | zoom, **rotate-view angle**, **artboard navigator**, current tool |
| Context menu on a linked image | Place and link, Place and embed, Replace, Open in Illustrator, Save local |
| Artwork | layered flat illustration built from gradient fills, blends and overlapping shapes |

### Not visible but part of the product (from the menus)
Object ▸ Transform / Arrange / Group / Lock / Expand / Path (Join, Average, Outline, Offset, Simplify, Divide) / Blend / Envelope Distort / Live Paint / Clipping Mask / Compound Path / Artboards / Pattern / Graph; Type ▸ Font, Glyphs, Threaded text, Create Outlines; Select ▸ Same…, Inverse, Next/Previous object, Save selection; Effect ▸ 3D, Distort, Stylize (drop shadow, feather, glow), Blur, Texture, SVG filters; View ▸ Outline mode, Overprint, Rulers, Guides, Grid, Smart Guides, Snap to point/pixel, Pixel Preview, New view; Window ▸ ~60 panels (Navigator, Info, Appearance, Graphic Styles, Symbols, Swatch Libraries, Asset Export, Actions, Variables, Image Trace…); File ▸ Place, Save for Web, Export for Screens, Package, Document Colour Mode, Scripts.

## 2. Parity matrix (Vectorize on 2026-12-18)

Legend: ✅ done · 🟡 partial · ❌ missing

### Toolbar — 100 % of Illustrator's tool *families* are present
All 70 entries in `toolCatalog.js` are `ready` (selection, path, type, shapes, paint, transform/distort, symbols & graphs, navigation). Remaining tool-level gaps: Gradient Mesh editing is basic 🟡, Blend tool with spine ❌, Free-form Gradient ❌, Shaper ❌, Puppet Warp ❌, Perspective Selection is basic 🟡.

### Commands and panels
| # | Capability | Status | Notes |
|---|---|---|---|
| 1 | Place images (embed / link), image object, opacity, clip to shape | ✅ | Embedded raster fills (File ▸ Place image…, drag-drop, Place into selection, Cover/Contain/Stretch). Any shape is the crop mask. Linking to external files is not applicable in a browser. |
| 2 | Rulers, ruler origin, document guides, Snap to grid, Show grid | 🟡 | Rulers (Ctrl+R), drag-out guides, move/delete/lock/clear guides, Make Guides from selection, snapping of drawing and moves to guides, grid visibility and snapping implemented; movable ruler origin and per-artboard rulers remain missing |
| 3 | Swatches panel (add, delete, global colour, groups, libraries) | 🟡 | User-defined named swatches with persistent local palette, apply-to-selection/current-style and delete implemented; global swatches, groups and libraries remain missing |
| 4 | Brushes panel (calligraphic, art, scatter, pattern, bristle) + Brush Libraries | ❌ | only width/taper options |
| 5 | Symbols panel (create, place, instances, sprayer exists) | 🟡 | |
| 6 | Graphic Styles panel + Appearance multi fill/stroke | 🟡 | |
| 7 | Opacity mask (gradient mask, "Make mask") | ❌ | |
| 8 | Envelope Distort (warp / mesh / top object) | 🟡 | Four-corner bilinear envelope and one-pin radial Puppet Warp approximation for selected paths/rectangles/ellipses; editable multi-row mesh and top-object envelope remain outstanding |
| 9 | Object ▸ Path: Average, Expand, Expand Appearance, Split into grid | 🟡 | Average anchors and primitive Expand (rectangle/ellipse) implemented; Expand Appearance and Split into Grid remain missing |
| 10 | Select ▸ Same fill/stroke/opacity, Inverse, Next object above/below | 🟡 | Magic Wand only |
| 11 | Pattern: Make / edit pattern, pattern fills | ❌ | |
| 12 | Recolor Artwork, Colour Guide, harmony rules | ❌ | |
| 13 | CMYK colour mode, document colour mode, gamut warning | ❌ | RGB only |
| 14 | Export: PDF, multi-artboard Export for Screens, Asset Export | 🟡 | SVG + PNG 1× only |
| 15 | Multiple document tabs, autosave/recovery | ❌ | |
| 16 | Outline / Preview / Pixel-preview view modes | ❌ | |
| 17 | Navigator panel, Info panel, rotate-view, artboard navigator in status bar | ❌ | |
| 18 | Preferences dialog + keyboard shortcut editor, Workspaces | ❌ | |
| 19 | Layers panel search/filter, layer colours, template layers | 🟡 | |
| 20 | Effect menu: Stylize, Blur, Texture, SVG filters | 🟡 | blur and drop shadow only |
| 21 | Type: Character/Paragraph styles, OpenType, text wrap, threaded text | 🟡 | |
| 22 | Align to Key Object, Align to Artboard, distribute spacing | 🟡 | |
| 23 | 3D & Materials, Image Trace, Generative features | ❌ | out of scope (3D) / by policy (Trace, generative) |

## 3. Phased plan

Every item ships as its own commit on `feat/illustrator-parity`, with a unit test for pure geometry and a Playwright test for the UI path; full suites must stay green before a merge.

| Phase | Items | Rationale |
|---|---|---|
| **P0 – Foundations (this sprint)** | #1 Place image (embed), #2 Rulers + guides + grid snap, #10 Select ▸ Same / Inverse, #9 Average + Expand | Biggest daily-use gaps; unblock reference-driven work |
| **P1 – Colour & assets** | #3 Swatches panel, #5 Symbols panel, #6 Graphic styles, #12 Recolor | Illustrations in the screenshot rely on swatches and global colour |
| **P2 – Painting realism** | #4 Brushes panel + libraries (art/scatter/pattern), #7 Opacity masks, #11 Patterns, Freeform gradient, Blend along spine | Fur, foliage and texture work |
| **P3 – Distortion** | #8 Envelope Distort, Puppet Warp-lite, Shaper | |
| **P4 – Output** | #14 PDF + Export for Screens, #13 CMYK soft-proof (display transform only), #16 view modes | |
| **P5 – Workspace** | #15 tabs + autosave, #17 Navigator/Info, #18 Preferences + shortcut editor, #19 layer search | |

## 4. Acceptance
- Behaviour matches the Illustrator manual's description of each command (modifier keys, defaults, undo as one step).
- Disabled controls remain disabled with a reason until implemented — no fake affordances.
- Docs `04-…` are updated per phase; this file records the status column.


## 5. Implementation log

The following work has landed on `feat/illustrator-parity`. This log records code delivery only; it does not imply that the full phase acceptance gates have passed.

| Slice | Delivered behavior | Status |
|---|---|---|
| Select Same / Inverse | Select Same Fill, Stroke and Opacity; Inverse selection; respects currently selectable objects (visible, unlocked, active isolation scope). Gradient fills compare by their full descriptor. | Implemented; tests pending |
| Path Average / Expand | Average all anchors of selected path-like objects on both/horizontal/vertical axes; expand rectangle and ellipse primitives into editable paths. | Implemented; tests pending |

Remaining parity gaps include full Illustrator Expand Appearance semantics, per-artboard ruler origins, and advanced brush, distortion, colour-management and workspace features. Unit and browser tests will be added after feature implementation is complete, as requested.


### Additional implementation slices (2026-12-18)

- Grid: added Show Grid, Set Grid Spacing, and Snap to Grid commands. Grid is rendered as a world-space SVG pattern clipped to the primary artboard; grid spacing is shared with the existing drawing snap engine.
- Rulers/guides: added a configurable world-space ruler origin, with set/reset commands. Existing guides can now be dragged to reposition them and dropped back onto their ruler to delete; guide locking prevents edits. Guide movement is one undoable document transaction.
- Selection: added Next Object Above and Previous Object Below using the currently selectable document stacking order.
- Tests remain intentionally deferred until feature implementation is complete; no test/build execution is claimed.

- Swatches: added a persistent user palette in the Assets panel. Users can create named hex-colour swatches, apply them to the selected Fill/Stroke target or the current drawing style, and delete entries. Global colour propagation, swatch groups and external libraries remain outstanding.


### Symbol library implementation (2026-12-18)

- Added a persistent local symbol library to the Assets panel: create a named definition from the current selection, place independent instances at the artboard centre, and delete definitions.
- Placed instances are normal editable document groups with regenerated descendant IDs and one undoable Add operation; editing one instance does not mutate the saved definition or sibling instances.
- Definitions are browser-local (`localStorage`), bounded to 100, and validated before rendering. This is not a cloud/shared library or linked-instance propagation.
- Existing Symbol Sprayer and seven symbol-adjustment brushes remain available as separate canvas tools.


### Graphic Styles implementation (2026-12-18)

- Added a persistent local Graphic Styles library to Assets. A style can be created from the first selected object's supported appearance and applied to the current selection in one undoable appearance update.
- Stored fields include fill/stroke, stroke geometry, opacity, blend mode, gradient, blur and shadow. Embedded image payloads are deliberately excluded to avoid duplicating large raster data into the style library.
- Definitions are browser-local and limited to 100. Multi-fill/multi-stroke Appearance stacks and cloud libraries remain outstanding.


### Canvas view modes (2026-12-18)

- Added Preview, Outline and Pixel Preview commands under View. The selected mode is view-only state and does not create document-history entries.
- Outline mode suppresses object fills and renders object geometry as strokes. Pixel Preview currently uses browser SVG crisp-edge/pixelated rendering and is an approximation, not Illustrator's rasterized pixel preview.


### Layers search and filters (2026-12-18)

- Added live search over layer and object names plus filters `type:<kind>`, `locked:true|false` and `visible:true|false`.
- Filtering is presentation-only and does not alter document visibility, locking, selection or export. Layer headers remain visible when a descendant matches.
- Layer colours and template-layer semantics remain outstanding.


### Recolor Artwork implementation (2026-12-18)

- Added a selection-aware hue-shift recolour operation that updates solid fills, strokes, gradient stops and mesh vertex colours while preserving each colour's saturation and lightness.
- The entire selection recolours in one undoable document transaction. This is a hue-shift workflow; full per-colour mapping, harmony rules, spot/global colours and Color Guide suggestions remain outstanding.


### Pattern fills (2026-12-18)

- Added editable vector pattern fills: dots, diagonal stripes, crosshatch and checker tiles. Pattern descriptors are validated as document appearance data, rendered as SVG patterns and preserved in SVG export.
- Assets panel presets apply the selected pattern to selected artwork in one undoable style update. Pattern editing, pattern swatch libraries, seamless tile authoring and object-specific scale/rotation controls remain outstanding.


### Opacity masks (2026-12-18)

- Added editable linear and radial opacity-mask descriptors with 2–16 opacity stops, validated in the document model and rendered/exported as SVG masks.
- Assets panel presets create left/right linear fades or a radial fade, and Clear Mask removes the mask. Applying a mask to the current selection is one undoable appearance update.
- Mask stop editing, clipping-mask interaction, opacity-mask thumbnail controls and nested multi-mask stacks remain outstanding.


### Autosave and recovery (2026-12-18)

- Added a browser-local recovery snapshot written from the central document commit path, including undo/redo commits, document replacement and new-document creation.
- On first editor load, a valid snapshot prompts the user to restore. File → Discard recovery snapshot removes it explicitly.
- Snapshots are capped at 4 MB serialized size; oversized documents keep the previous valid recovery point rather than overwriting it. This is a single-document recovery mechanism, not multi-document tabs or cloud sync.


### PDF output (2026-12-18)

- Added File → Print / Save PDF. It opens a print-ready multi-page document with one page per artboard and invokes the browser print dialog, where the user can choose Save as PDF.
- This uses the browser's print/PDF pipeline rather than a bundled PDF writer; page sizing and colour management therefore depend on browser and print settings. Dedicated PDF options, bleed/marks and CMYK output remain outstanding.


### Brushes panel (2026-12-18)

- Added functional Paintbrush presets (Round, Calligraphic, Tapered, Pressure) backed by the existing width-profile/taper/pressure engine, plus editable width/taper/smoothing/pressure settings.
- Users can save, apply and delete up to 64 browser-local brush presets. This library configures vector stroke behaviour; raster art/scatter brushes, bristle simulation, brush artwork libraries and pattern-brush path tiling remain outstanding.


### Navigator and Info panels (2026-12-18)

- Added a live Navigator thumbnail rendered from the current document SVG, with a viewport rectangle and click-to-centre navigation.
- Added an Info readout for the current selection's aggregate X/Y/width/height bounds. These are read-only view panels; precise pointer-coordinate sampling and per-object colour/measurement readouts remain outstanding.

- Navigator follow-up: the artwork thumbnail is regenerated only when the document snapshot changes; viewport movement updates only the viewport rectangle. Click coordinates are converted through the SVG screen matrix so letterboxed thumbnails centre accurately.


### CMYK soft-proof display (2026-12-18)

- Added a view-only CMYK proof approximation toggle. It leaves the source document and exported RGB colour values unchanged and labels the document tab accordingly.
- The current display transform is a generic saturation/contrast approximation, not a device/profile-specific CMYK conversion or gamut warning. A real ICC-profile soft-proof engine remains outstanding.


### Export for Screens (2026-12-18)

- Added multi-artboard SVG and PNG export actions. Each artboard is exported using its own bounds and a filename suffix derived from its artboard name; PNG retains the existing megapixel/dimension guard.
- Browser multiple-download permissions may be required for documents with several artboards. Export profiles, scale multipliers, formats beyond SVG/PNG and ZIP packaging remain outstanding.


### Split into Grid (2026-12-18)

- Added Object → Split into Grid for selected plain rectangles. Rows and columns are configurable (1–50 each, 400 cells maximum); the result is one editable group of independent rectangle cells and a single undo step.
- Complex fills (gradient, image, pattern, opacity mask), non-rectangular geometry and per-cell gap/guide controls are intentionally rejected rather than silently changing appearance.

- Follow-up correctness: applying a saved Graphic Style now clears incompatible prior fill modes unless the saved style explicitly includes them; solid custom swatches clear gradient/image/pattern fills. Recolor Artwork also hue-shifts pattern foreground/background colours.
- Navigator artwork generation is deferred while the Assets page is hidden and refreshed when Assets opens; viewport-only updates continue to reuse the thumbnail.


### Preferences (2026-12-18)

- Added a Preferences dialog for grid spacing/visibility, ruler and guide visibility, object snapping, default brush width and chrome contrast. Settings persist in browser-local storage and are restored when the editor opens.
- The keyboard shortcut editor and named workspace presets are still outstanding; shortcuts remain the existing documented defaults.


### Keyboard shortcut editor (2026-12-18)

- Extended Preferences with editable application shortcuts for Save, Undo, Redo, Command Palette, Toggle Rulers and Toggle Guides. Shortcut strings accept modifier combinations such as `Ctrl+Shift+K`; settings persist locally.
- Toolbar tool hotkeys remain fixed to their documented tool definitions and are not yet editable from Preferences. Conflict detection and platform-specific Cmd/Control display are also outstanding.


### Envelope Distort — four-corner mesh slice (2026-12-18)

- Added Object → Envelope Distort with a four-corner bilinear deformation shared across the selected artwork bounds. It preserves editable path anchors, Bézier handles, object IDs and appearance, and commits as one undo step.
- This is the initial 2×2 envelope implementation; editable intermediate mesh nodes, warp presets and top-object envelopes remain outstanding. Tests are deferred as requested.


### Multiple document tabs (2026-12-18)

- Added in-memory document tabs with independent document snapshots and undo/redo stacks. New, Open JSON and Import SVG create tabs; tab switching restores each document's selection, active layer and undo/redo history; close prompts when the tab is dirty.
- Save JSON marks the active tab clean. Tab sessions are memory-only and do not survive a page reload; the active document still uses the separate local autosave recovery snapshot.


### Puppet Warp-lite — single pin (2026-12-18)

- Added Object → Puppet Warp Pin. A pin coordinate, influence radius and X/Y displacement deform selected path/rectangle/ellipse geometry with a smooth radial falloff; anchors and Bézier handles move together in one undoable operation.
- This is a single-pin deformation command, not a full interactive pin rig; multiple pins, pin constraints, mesh preview and per-pin editing remain outstanding.


### Blend along spine (2026-12-18)

- Make Blend accepts two closed endpoint shapes plus an optional third open path. The open path bends the interpolated intermediate shapes along its polyline while preserving endpoint appearances and grouping the result in one undoable operation.
- Spine curvature currently follows anchor-to-anchor segments; tangent-aligned rotation, editable blend steps and live spine editing remain outstanding.
