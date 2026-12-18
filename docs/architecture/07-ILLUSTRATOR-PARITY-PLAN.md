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
All 70 entries in `toolCatalog.js` are `ready` (selection, path, type, shapes, paint, transform/distort, symbols & graphs, navigation). Remaining tool-level gaps: Gradient Mesh editing is basic 🟡, Blend along spine is partial 🟡, Free-form Gradient is now an editable three-point radial blend 🟡, Shaper gesture recognition is partial 🟡, Puppet Warp is single-pin only 🟡, Perspective Selection is basic 🟡.

### Commands and panels
| # | Capability | Status | Notes |
|---|---|---|---|
| 1 | Place images (embed / link), image object, opacity, clip to shape | ✅ | Embedded raster fills (File ▸ Place image…, drag-drop, Place into selection, Cover/Contain/Stretch). Any shape is the crop mask. Linking to external files is not applicable in a browser. |
| 2 | Rulers, ruler origin, document guides, Snap to grid, Show grid | 🟡 | Rulers, configurable world-space ruler origin, drag-out/move/delete/lock/clear guides, Make Guides from selection, guide snapping, grid visibility and snapping; per-artboard ruler origins and richer smart guides remain missing |
| 3 | Swatches panel (add, delete, global colour, groups, libraries) | 🟡 | User-defined named swatches with persistent local palette, apply-to-selection/current-style and delete implemented; global swatches, groups and libraries remain missing |
| 4 | Brushes panel (calligraphic, art, scatter, pattern, bristle) + Brush Libraries | 🟡 | Functional round/calligraphic/tapered/pressure and deterministic vector Scatter brush presets with a persistent local preset library; raster art, bristle and pattern-path brushes remain missing |
| 5 | Symbols panel (create, place, instances, sprayer exists) | 🟡 | Persistent local definitions and independent editable instances; linked propagation and shared libraries remain missing |
| 6 | Graphic Styles panel + Appearance multi fill/stroke | 🟡 | Persistent local appearance presets with apply-to-selection; multi-fill/multi-stroke stacks and shared libraries remain missing |
| 7 | Opacity mask (gradient mask, "Make mask") | 🟡 | Editable linear/radial mask descriptors with preset application, endpoint opacity and angle controls; intermediate stop editing and nested masks remain missing |
| 8 | Envelope Distort (warp / mesh / top object) | 🟡 | Four-corner bilinear envelope, single-pin Puppet Warp-lite and Shaper gesture recognition (ellipse/rectangle/freeform path); editable multi-row mesh, multi-pin rigs, overlap splitting and top-object envelope remain outstanding |
| 9 | Object ▸ Path: Average, Expand, Expand Appearance, Split into grid | 🟡 | Average anchors, rectangle/ellipse primitive expansion and rectangle Split into Grid implemented; Expand Appearance and complex-grid splitting remain missing |
| 10 | Select ▸ Same fill/stroke/opacity, Inverse, Next object above/below | 🟡 | Select Same Fill/Stroke/Opacity, Inverse, Next Object Above and Previous Object Below implemented; advanced key-object/selection-similarity modes remain missing |
| 11 | Pattern: Make / edit pattern, pattern fills | 🟡 | Dot, stripe, crosshatch and checker vector pattern fills with editable colour, tile size and angle; editable tile geometry and pattern libraries remain missing |
| 12 | Recolor Artwork, Colour Guide, harmony rules | 🟡 | Selection-aware hue shift across solid fills, strokes, gradient stops, mesh vertices and pattern colours; per-colour mapping and harmony suggestions remain missing |
| 13 | CMYK colour mode, document colour mode, gamut warning | 🟡 | View-only generic CMYK proof approximation; source/export remain RGB and ICC profiles/gamut warning are not implemented |
| 14 | Export: PDF, multi-artboard Export for Screens, Asset Export | 🟡 | Browser print-to-PDF and multi-artboard SVG/PNG export; dedicated PDF controls, export profiles, ZIP packaging and Asset Export remain missing |
| 15 | Multiple document tabs, autosave/recovery | 🟡 | Tab document snapshots, active tab and dirty state persist in localStorage; tab undo/redo stacks reset on reload, while active-document recovery remains separately capped at 4 MB |
| 16 | Outline / Preview / Pixel-preview view modes | 🟡 | Preview, Outline, browser crisp-edge Pixel Preview and chrome-free Presentation Mode; true raster pixel preview remains missing |
| 17 | Navigator panel, Info panel, rotate-view, artboard navigator in status bar | 🟡 | Live Navigator thumbnail with click-to-centre, selection bounds Info readout and status-bar artboard selector; rotate-view remains missing |
| 18 | Preferences dialog + keyboard shortcut editor, Workspaces | 🟡 | Persistent Preferences and editable shortcuts for Save/Undo/Redo/Palette/Rulers/Guides; named workspaces and full command shortcut mapping remain missing |
| 19 | Layers panel search/filter, layer colours, template layers | 🟡 | Live name/type/locked/visible filters, layer colour chips and template layers (visible, non-selectable, excluded from SVG/PDF export); richer filters and template printing overrides remain outstanding |
| 20 | Effect menu: Stylize, Blur, Texture, SVG filters | 🟡 | Blur and drop shadow are available as appearance effects; additional stylize, texture and SVG filter effects remain missing |
| 21 | Type: Character/Paragraph styles, OpenType, text wrap, threaded text | 🟡 | Basic editable text objects exist; character/paragraph styles, OpenType controls, text wrap and threaded text remain missing |
| 22 | Align to Key Object, Align to Artboard, distribute spacing | 🟡 | Key-object alignment and basic distribute commands exist; align-to-artboard and distribute-spacing controls remain missing |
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


### Blend along spine (2026-12-18)

- Make Blend accepts two closed endpoint shapes plus an optional third open path. The spine bends intermediate shapes along its sampled polyline in one undoable operation.
- Curved-spine flattening, tangent-aligned rotation and live/editable blend controls remain outstanding.


### Shaper Tool (2026-12-18)

- Added a gesture-based Shaper Tool. Closed gestures are classified as ellipses or near-rectangular shapes when confidence thresholds are met; other closed gestures become editable closed paths and open gestures remain editable paths.
- Recognition is a geometric heuristic, not full Illustrator Shaper intersection splitting or region merging.


### Layer colours and template layers (2026-12-18)

- Added a per-layer colour control and Template toggle. Template layers remain visible on canvas, are excluded from normal selection and SVG/PDF export, and cannot remain the active drawing layer. Both changes are document-history tracked.
- Template-layer semantics currently apply at the layer level; per-layer locking and printing/export overrides remain outstanding.


### Presentation mode (2026-12-18)

- Added a chrome-free presentation mode that hides the menu, tool rail, inspector, document tabs and status bar, expands the canvas, and optionally requests browser fullscreen. Escape or the on-canvas exit control returns to editing.


### Status-bar artboard navigation (2026-12-18)

- Added a status-bar artboard selector that zooms and pans to the chosen artboard. Documents without explicit artboard arrays expose their document bounds as a single Artboard 1 entry.


### Shaper Tool — gesture recognition (2026-12-18)

- Freehand gestures are classified as rectangles or ellipses when simplified geometry is sufficiently regular; other gestures become editable smoothed paths or open strokes. Creation uses the current appearance and one undo step.
- Scribble-to-delete, overlap splitting and advanced gesture reconstruction remain outstanding.


- Layer locking follow-up: added a persistent document-level layer lock. Locked layers remain visible/exportable but cannot be selected or receive new artwork; locking the active layer moves the drawing target to the next available unlocked layer.


### Freeform Gradient — multi-point fill (2026-12-18)

- Added a Freeform gradient type with three independently coloured radial colour fields over a base colour. The gradient stop colour editor updates the corresponding point colours; the descriptor is validated, recolourable and exported as SVG pattern/gradient definitions.
- Arbitrary point add/remove/drag controls and true mesh-gradient interpolation remain outstanding; this is a radial-field approximation rather than Illustrator's native freeform gradient engine.


### Scatter Brush (2026-12-18)

- Added a deterministic vector Scatter Paintbrush preset with adjustable scatter radius and spacing. Each stroke generates a grouped set of editable vector marks in one undo step; settings are included in saved local brush presets.
- Raster art brushes, bristle brushes and pattern-path brushes remain outstanding.


### Opacity Mask controls (2026-12-18)

- Added Start opacity, End opacity and Angle controls for the selected opacity mask. Changes update the endpoint stops while preserving any intermediate stop data; presets and Clear mask remain available.
- Arbitrary stop insertion/removal and nested masks remain outstanding.


### Persistent document tabs (2026-12-18)

- Persist up to 12 open document snapshots, labels, active tab, selection, active layer and dirty flags in localStorage. The active tab is flushed on the browser's beforeunload event; the existing active-document autosave remains the crash-recovery fallback.
- Undo/redo history is intentionally not serialized across reloads; each restored tab starts with a fresh history stack.


### Pattern fill editing (2026-12-18)

- Added per-selection pattern colour, tile size and angle controls for the existing dot/stripe/crosshatch/checker vector pattern fills. Values are document appearance data and export through SVG patterns.
- Custom tile geometry, multi-object pattern authoring and pattern libraries remain outstanding.


### Freeform gradient point editing (2026-12-18)

- Added point-level colour, X/Y position and radius controls, plus add/remove point actions (2–8 points). Point positions/radii are normalized to the artwork bounds; each update is a single undoable appearance change.
- Interpolation remains a layered radial-field approximation rather than a true native freeform mesh.
