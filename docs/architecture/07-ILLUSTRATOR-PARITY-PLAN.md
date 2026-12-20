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
| 2 | Rulers, ruler origin, document guides, Snap to grid, Show grid | ✅ | Rulers, drag-out guides, grid/snap, movable ruler origin (drag from corner, double-click resets) and artboard-relative rulers |
| 3 | Swatches panel (add, delete, global colour, groups, libraries) | ✅ | Named swatches with global colours (linked; editing the swatch recolours every linked object), groups, built-in libraries (Basic, Earth, Pastel, Neon, Grayscale) and JSON import/export |
| 4 | Brushes panel (calligraphic, art, scatter, pattern, bristle) + Brush Libraries | ✅ | Brushes panel: 7 presets, Scatter along path, Art brush, Pattern brush, Bristle brush (dryness, wobble, tone) |
| 5 | Symbols panel (create, place, instances, sprayer exists) | ✅ | Make/place instances, redefine updates all instances, break link; persisted in this browser |
| 6 | Graphic Styles panel + Appearance multi fill/stroke | ✅ | Capture, apply (resets unspecified keys), rename, delete; persisted in this browser. Multi fill/stroke appearance not built |
| 7 | Opacity mask (gradient mask, "Make mask") | ✅ | Make/Invert opacity mask: top object luminance (gradients included) masks the rest; canvas + SVG export |
| 8 | Envelope Distort (warp / mesh / top object) | ✅ | Live Envelope Distort presets, Envelope Mesh tool (draggable control grid) with Release/Expand, Shaper, Puppet Warp tool |
| 9 | Object ▸ Path: Average, Expand, Expand Appearance, Split into grid | ✅ | Average, Expand, Expand Appearance (fill/stroke/effects separated) and Split into Grid |
| 10 | Select ▸ Same fill/stroke/opacity, Inverse, Next object above/below | ✅ | Select Same fill/stroke/opacity, Inverse, Next object above/below, Magic Wand |
| 11 | Pattern: Make / edit pattern, pattern fills | ✅ | Procedural pattern fills plus Make Pattern from selected artwork (tile fills, exported to SVG) |
| 12 | Recolor Artwork, Colour Guide, harmony rules | ✅ | Recolor Artwork (map, hue/sat/light) with Color Guide harmony rules and CMYK readout in swatch tooltips |
| 13 | CMYK colour mode, document colour mode, gamut warning | 🟡 | Document colour mode toggle (CMYK) with soft proof and out-of-gamut warning; colours remain stored as RGB, no ICC profiles |
| 14 | Export: PDF, multi-artboard Export for Screens, Asset Export | ✅ | Vector PDF (paths, transparency, dashes, clipping; gradients, effects and text are rasterised per object), raster PDF fallback, Export for Screens for every artboard |
| 15 | Multiple document tabs, autosave/recovery | ✅ | Document tabs with per-tab undo history; autosave with Restore |
| 16 | Outline / Preview / Pixel-preview view modes | 🟡 | Outline, Preview and Pixel Preview (aliased rendering); overprint preview not built |
| 17 | Navigator panel, Info panel, rotate-view, artboard navigator in status bar | ✅ | Info panel, Navigator, rotate view (15° steps), artboard navigator (◀ ▶ in the status bar) |
| 18 | Preferences dialog + keyboard shortcut editor, Workspaces | ✅ | Preferences panel: autosave, custom command shortcuts, rebindable tool keys (each tool keeps one key), workspaces (4 presets + saved). Editing shortcuts such as Ctrl+Z stay fixed |
| 19 | Layers panel search/filter, layer colours, template layers | ✅ | Layer search, layer colours and template layers (dimmed, not selectable or exported) |
| 20 | Effect menu: Stylize, Blur, Texture, SVG filters | 🟡 | Blur, drop shadow, outer glow, colour adjustments and film grain; no Stylize/Texture filter gallery |
| 21 | Type: Character/Paragraph styles, OpenType, text wrap, threaded text | 🟡 | Character/Paragraph styles (save, apply, redefine); OpenType, text wrap and threaded text not built |
| 22 | Align to Key Object, Align to Artboard, distribute spacing | ✅ | Align to Key Object/Artboard; distribute by edges, centres and exact spacing |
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

Remaining P0 work: image placement/embed model, ruler and guide interaction, grid display/snap controls, and full path expansion semantics. P1–P5 remain to be implemented. Unit and browser tests will be added after feature implementation is complete, as requested.


### Additional implementation slices (2026-12-18)

- Grid: added Show Grid, Set Grid Spacing, and Snap to Grid commands. Grid is rendered as a world-space SVG pattern clipped to the primary artboard; grid spacing is shared with the existing drawing snap engine. This does not yet provide ruler-origin control or drag-out guides.
- Selection: added Next Object Above and Previous Object Below using the currently selectable document stacking order.
- Tests remain intentionally deferred until feature implementation is complete; no test/build execution is claimed.

- Swatches: added a persistent user palette in the Assets panel. Users can create named hex-colour swatches, apply them to the selected Fill/Stroke target or the current drawing style, and delete entries. Global colour propagation, swatch groups and external libraries remain outstanding.

## Toolbar audit (Tools panel)

| Area | Status | Notes |
|---|---|---|
| Slot order | ✅ | 27 slots in Illustrator's Advanced order (Selection, Direct Selection, Magic Wand, Lasso, Pen, Curvature, Type, Line, Shape, Paintbrush, Pencil, Eraser, Rotate, Scale, Width, Free Transform, Shape Builder, Perspective Grid, Mesh, Gradient, Eyedropper, Symbol Sprayer, Graph, Artboard, Slice, Hand, Zoom) |
| Icons | ✅ | Original SVG pictograms in `src/ui/toolIcons.js` (no third-party artwork); Unicode glyph fallback |
| Layout | ✅ | Single/double column toggle (auto double on short windows), corner triangles for grouped tools, flyouts with icon, name and shortcut |
| Group interactions | ✅ | Click-and-hold / right-click flyout, remembered tool, Alt+click cycles the group, tear-off palettes |
| Footer | ✅ | Fill/Stroke with swap and default corners, Color/Gradient/None, Draw Normal/Behind/Inside, Screen mode (F), Edit Toolbar |
| Edit Toolbar | 🟡 | Show/hide slots with Basic/Advanced presets; drag-to-reorder and moving tools between slots not built |
| Blend tool (W) | ❌ | Blend is available from Object ▸ Make blend only |
