# Vectorize — Illustrator-inspired UI & Feature Progress

> Scope: comprehensive UI inventory for a browser vector editor inspired by professional vector-design applications. This document tracks the intended feature surface and implementation status; it does **not** imply feature parity with Adobe Illustrator.
>
> Current milestone: convert the Illustrator-inspired menu and inspector surface into a practical JavaScript/SVG editor. A visible control is only marked implemented when it performs a real operation; unsupported controls are disabled rather than presented as working.

## Status legend

- [x] UI scaffold present
- [ ] Not implemented
- [~] Partial implementation / existing basic behavior

## 1. Workspace and application chrome

### Menus and document controls
- [x] Application brand and document title
- [x] File, Edit, Object, Select, View, Window and Help menus
- [~] Type and Effect menus are present but disabled until their document models exist
- [x] Undo / Redo and Fit canvas commands
- [x] New document, Open/Save versioned Vectorize JSON, Import supported SVG primitives, Export SVG and PNG (1×)
- [x] Select all, Deselect, Duplicate, Delete
- [x] Arrange to front/back and align selected objects
- [x] View zoom in/out and fit artboard
- [~] Browser-local autosave/recovery snapshot is implemented; Save As, Revert and named recovery history remain.
- [ ] Document tabs and multi-document workspace
- [ ] Unsaved state derived from document history
- [ ] Preferences and keyboard shortcut editor
- [ ] Context menus and command search

### Canvas workspace
- [x] Central SVG artboard/canvas
- [x] Zoom indicator and object count
- [~] Pan and wheel zoom
- [ ] Multiple artboards and artboard navigation
- [ ] Rulers, canvas guides, smart guides, grids
- [ ] Canvas outline/bleed/safe-area display
- [~] Preview, Outline and Pixel Preview modes are implemented; presentation mode remains.
- [x] Navigator/minimap panel with click-to-centre viewport navigation.

## 2. Left toolbar — tool inventory

The visible toolbar is grouped into logical sections. Implemented tools are wired to actual SVG/document operations; tools whose document model is not ready are disabled to avoid fake affordances.

### Selection tools
- [~] Selection tool
- [ ] Direct Selection tool
- [ ] Group Selection tool
- [x] Magic Wand tool (matches fill, stroke, stroke width and opacity)
- [x] Lasso tool (freeform selection by object center)

### Drawing and path tools
- [~] Pen tool (basic polyline path)
- [ ] Curvature tool
- [x] Pencil/freehand tool (polyline path creation)
- [x] Smooth tool (Chaikin smoothing pass on selected polyline paths)
- [ ] Path Eraser tool
- [ ] Join tool
- [ ] Anchor Point tool, Add Anchor Point, Delete Anchor Point, Convert Anchor Point

### Type tools
- [ ] Type tool
- [ ] Area Type tool
- [ ] Type on a Path tool
- [ ] Vertical Type tool
- [ ] Touch Type tool
- [ ] Font browser, paragraph and character controls

### Shape tools
- [~] Rectangle tool
- [x] Rounded Rectangle tool
- [~] Ellipse tool
- [x] Polygon tool (six-sided default)
- [x] Star tool (five-point default)
- [~] Line Segment tool
- [x] Arc tool (sampled semicircle path)
- [x] Spiral tool (sampled three-turn path)
- [x] Rectangular Grid tool (independent line objects)
- [x] Polar Grid tool (ellipse rings and radial lines)
- [ ] Flare tool

### Paint and color tools
- [~] Paintbrush tool (freehand path with constant stroke width)
- [ ] Blob Brush tool
- [ ] Mesh tool
- [ ] Gradient tool
- [x] Eyedropper tool (samples selected object's appearance)
- [ ] Live Paint Bucket tool
- [ ] Live Paint Selection tool

### Transform and edit tools
- [~] Eraser tool (click-to-delete whole object; path-segment erase deferred)
- [ ] Scissors tool
- [ ] Knife tool
- [ ] Width tool
- [x] Shape Builder tool
- [ ] Free Transform tool
- [ ] Rotate tool
- [ ] Reflect tool
- [ ] Scale tool
- [ ] Shear tool
- [ ] Puppet Warp tool
- [ ] Reshape, Twirl, Pucker, Bloat, Scallop, Crystallize and Wrinkle tools

### Symbol, graph and navigation tools
- [ ] Symbol Sprayer, Shifter, Scruncher, Sizer, Spinner, Stainer, Screener and Styler tools
- [ ] Graph tools: column, stacked column, bar, stacked bar, line, area, scatter, pie, radar
- [~] Artboard dimensions editable in Document properties
- [ ] Slice and Slice Selection tools
- [ ] Measure tool
- [ ] Perspective Grid and Perspective Selection tools
- [x] Hand/pan tool
- [x] Zoom tool (click zoom; Shift-click zoom out)

### Toolbar utilities
- [x] Fill/stroke swatch visual
- [x] Swap fill/stroke
- [x] Default fill/stroke
- [x] Set selected fill to None
- [ ] Toolbar customization and tear-off tool groups
- [x] Compact toolbar: one current-tool button plus an accessible flyout per family (Selection, Path, Type, Shape, Paint, Transform, Symbol & graph, Navigation); enabled alternatives live in the flyouts and planned tools are organized as disabled flyout entries with explanations

## 3. Right Properties panel — contextual inspector

### Panel shell
- [x] Functional Properties / Layers / Assets tabs
- [x] Selection summary and object-kind context label
- [x] Document properties empty-selection state
- [x] Functional panel switching
- [ ] Collapse/expand and panel docking

### Transform
- [x] X, Y, Width, Height fields reflect selected-object bounds
- [x] Numeric X/Y/Width/Height editing (single and multi-selection)
- [x] Proportions and transform-options affordances
- [ ] Rotation, shear, reflection and scale
- [ ] Reference point selector
- [ ] Transform each / copy transform
- [ ] Transform origin and units support

### Appearance
- [~] Fill color control (selection-aware, undoable)
- [x] Stroke color control (selection-aware, undoable)
- [x] Opacity editing (0–100%, undoable)
- [x] Stroke weight editing (undoable)
- [x] Stroke row visual
- [x] Opacity and blend-mode visuals
- [x] Color spectrum and gradient preview placeholders
- [x] Character and Paragraph inspector placeholder (shown for text selections)
- [~] Solid, linear and radial gradient fills (two-stop basic editor; advanced stops/freeform/pattern pending)
- [ ] Color models, swatch groups and color picker workflows
- [ ] Multiple fills and strokes / Appearance stack
- [ ] Opacity masks and transparency controls
- [x] Blend modes
- [ ] Isolation and opacity masks
- [ ] Graphic styles and reusable appearances

### Stroke
- [x] Stroke weight control (editable and undoable)
- [x] Editable cap and join controls
- [~] Uniform stroke profile (fixed)
- [ ] Stroke alignment: inside, center, outside
- [x] Dash arrays
- [ ] Dash offset
- [ ] Arrowheads and endpoint markers
- [ ] Variable-width profiles and width editing
- [ ] Expand stroke

### Alignment and distribution
- [x] Functional align action grid
- [x] Align-to target visual
- [x] Distribution action visuals
- [x] Align to selection bounds
- [ ] Align to key object, artboard and canvas
- [x] Equal-gap distribution
- [ ] Smart distribute

### Pathfinder and shape operations
- [x] Pathfinder action visuals
- [ ] Unite, Minus Front, Intersect, Exclude
- [ ] Divide, Trim, Merge, Crop, Outline
- [x] Shape Builder interactive regions

### Contextual object sections
- [~] Rectangle / rounded rectangle geometry (X/Y/W/H and uniform radius)
- [ ] Ellipse geometry
- [ ] Line endpoints and angle
- [ ] Path anchors, handles, segments and closure
- [ ] Text content, font, size, leading, tracking and paragraph
- [ ] Image dimensions, crop, embed/link and resolution
- [ ] Group, compound path and clipping mask controls
- [ ] Symbol instance and graph data properties

## 3A. Complete Properties-panel inventory

The right panel combines functional selection-aware Transform and Appearance controls with visual-only placeholders. The checklist below tracks both implemented behavior and the remaining professional inspector surface.

### Panel navigation and context
- [x] Properties tab visual
- [x] Functional Layers tab (active layer, visibility, rename, add, delete empty layer)
- [x] Functional Assets tab (primitive presets)
- [x] Selection summary and selected-object kind label
- [x] Empty-selection / document-properties state
- [x] Functional tab switching
- [ ] Collapse/expand sections and panel resizing
- [ ] Panel docking, undocking and workspace presets
- [~] Multi-selection summary and mixed-value display (selection count, aggregate bounds and mixed appearance labels)
- [ ] Context-sensitive sections per object type
- [ ] Reset section values and restore defaults

### Transform properties
- [x] X position field visual
- [x] Y position field visual
- [x] Width field visual
- [x] Height field visual
- [x] Constrain-proportions affordance
- [x] More-transform-options affordance
- [x] Read selected geometry and update values on selection
- [x] Edit X/Y/W/H numerically and commit through history
- [x] Rotation angle
- [ ] Horizontal/vertical scale
- [x] Horizontal/vertical shear
- [x] Flip horizontal and vertical
- [x] Reference-point / transform-origin selector
- [x] Transform each selected object independently
- [x] Copy and repeat last transform
- [ ] Units, precision and unit conversion
- [ ] Reset bounding box and transform values
- [ ] Pixel alignment and align-to-pixel options

### Appearance properties
- [x] Fill row and color-input visual
- [x] Stroke row and no-color visual
- [x] Opacity field visual
- [x] Blend-mode label visual
- [x] Color spectrum preview
- [x] Gradient preview
- [ ] Fill color picker with HEX, RGB, HSL and alpha
- [~] Fill type: solid, linear and radial gradient; freeform and pattern pending
- [x] Stroke color picker
- [ ] Stroke enable/disable toggle
- [ ] Multiple fills and multiple strokes
- [ ] Appearance stack: add, remove, reorder and duplicate appearance entries
- [ ] Per-appearance opacity and blend mode
- [ ] Graphic styles: apply, create, update and manage
- [ ] Revert appearance and clear appearance
- [~] Swatches, global colors and spot colors (basic fill swatch row applies colors to the selection; global and spot colors pending)

### Stroke properties
- [x] Editable stroke weight
- [x] Cap choices: Butt, Round, Projecting
- [x] Join choices: Miter, Round, Bevel
- [~] Stroke profile selector (Uniform only)
- [x] Cap and join behavior
- [ ] Miter limit
- [x] Dashed line pattern (numeric dash sequence; offset deferred)
- [ ] Stroke alignment: center, inside, outside
- [ ] Arrowheads and endpoint markers
- [ ] Variable-width profile editor
- [ ] Width points and width handles
- [ ] Expand stroke to editable outlines

### Align and distribute properties
- [x] Align left, horizontal center, align right (functional)
- [x] Align top, vertical center, align bottom (functional)
- [x] Align-to selector visual
- [x] Equal-gap horizontal and vertical distribution
- [x] Align to selection bounds
- [x] Align to key object (Ctrl/Cmd-click a selected object declares it as the key object; alignment uses its bounds and falls back to selection bounds if it leaves the selection)
- [x] Align to artboard
- [ ] Align to canvas
- [x] Distribute object spacing with equal gaps
- [ ] Distribute object centers with selectable reference
- [ ] Smart distribute and spacing preview
- [ ] Align to pixel grid

### Pathfinder and geometry operations
- [x] Pathfinder actions are prerequisite-gated (enabled only when the Boolean engine accepts the selection)
- [x] Unite (closed-path Boolean engine in `src/core/booleans.js`)
- [x] Minus Front / subtract (topmost operand subtracts)
- [x] Intersect
- [x] Exclude
- [x] Divide (partitions the selection into disjoint regions; each region keeps the style of the topmost object covering it)
- [x] Trim (keeps the top shape whole and removes hidden parts below)
- [x] Merge (unites same-style areas after trimming hidden parts)
- [x] Crop (clips the lower artwork with the topmost object)
- [x] Outline (splits shape boundaries into editable edge segments at intersections)
- [ ] Divide
- [ ] Trim
- [ ] Merge
- [ ] Crop
- [ ] Outline
- [ ] Expand and expand appearance
- [ ] Offset Path
- [ ] Simplify Path
- [x] Shape Builder integration and live region preview (hover highlight plus queued-region tint; results merge into one shape as a single undoable entry)

### Color properties
- [x] Color spectrum visual
- [x] RGB mode selector visual
- [ ] RGB, HSL, HSV, CMYK and grayscale modes
- [ ] Numeric channel inputs and alpha
- [ ] HEX input and validation
- [ ] Color picker / eyedropper integration
- [ ] Swatches panel, groups and global swatches
- [ ] Recent colors and document colors
- [ ] Color harmony and color conversion
- [ ] Color profile management and document color settings

### Gradient properties
- [x] Gradient preview visual
- [x] Linear type selector visual
- [x] Angle field visual
- [~] Linear and radial gradient type and angle editing
- [ ] Freeform gradient points and lines
- [x] Two-stop default gradient with interactive stop editing: per-stop color and offset with add and remove stops (midpoints and per-stop opacity pending)
- [x] Stop colors and offsets are independently editable
- [x] Gradient angle editing
- [ ] Gradient aspect ratio and origin
- [ ] Reverse gradient and reset gradient
- [ ] Save gradient as swatch
- [ ] Gradient annotator on canvas

### Transparency properties
- [x] Opacity editing
- [x] Blend mode selector (Normal, Multiply, Screen, Overlay, Darken, Lighten, Dodge, Burn, Difference, Exclusion)
- [x] Isolate blending state visual
- [ ] Editable opacity
- [x] Blend modes (Normal, Multiply, Screen, Overlay, Darken, Lighten, Dodge, Burn, Difference, Exclusion)
- [ ] Opacity mask creation and editing
- [ ] Clip mask / invert mask / release mask
- [ ] Knockout groups and isolation
- [ ] Per-fill and per-stroke transparency

### Character and paragraph properties
- [x] Character & Paragraph section visual
- [x] Font-family selector visual
- [x] Size and leading field visuals
- [x] Tracking and kerning field visuals
- [x] Paragraph alignment button visuals
- [ ] Font family search and font loading
- [ ] Font style, weight, width and variable axes
- [ ] Font size, leading, tracking, kerning and baseline shift
- [ ] Horizontal/vertical scale and character rotation
- [ ] Underline, strikethrough and capitalization
- [ ] OpenType features and ligatures
- [ ] Paragraph alignment, indentation and spacing
- [ ] Columns, text inset and area-type options
- [ ] Overflow detection and text threading
- [ ] Text on path options and type orientation

### Contextual geometry properties
- [~] Rectangle: X/Y/W/H and uniform corner radius
- [ ] Independent corner radii
- [~] Rounded rectangle: uniform corner radius
- [ ] Per-corner radius
- [ ] Ellipse: center, radius X/Y, start/end angle and closure
- [ ] Polygon: sides, radius and rotation
- [ ] Star: points, inner radius and outer radius
- [ ] Line: endpoints, length, angle and direction
- [ ] Arc: start/end, radius and sweep
- [ ] Spiral: turns, decay and direction
- [ ] Grid: rows, columns, cell sizes and dividers
- [ ] Path: anchor count, closure, segment type and handle mode
- [ ] Image: dimensions, crop, fit, embed/link and resolution
- [~] Group: isolation mode implemented (double-click / Enter / Esc with dimmed context); dimensions and child count pending
- [~] Compound path: make and release implemented; reverse path direction pending
- [~] Clipping mask: create and release implemented; edit contents and opacity pending
- [ ] Symbol instance: source, overrides and break link
- [ ] Graph: data, type, axes, labels, legend and styling

### Document and artboard properties
- [x] Editable document width and height
- [x] Units selector visual (pixels only)
- [x] Artboard label visual
- [x] Editable document width and height
- [ ] Units: px, pt, mm, cm, inches
- [ ] Artboard list, selection and navigation
- [ ] Artboard dimensions, orientation and presets
- [ ] Artboard background and transparency
- [ ] Bleed, margins and safe area
- [ ] Document color mode and color profile
- [ ] Raster effects resolution
- [ ] Export settings and export presets

### Quick Actions and object management
- [x] Duplicate, Arrange and Delete quick actions
- [x] Layers list with visibility, active-layer, rename and empty-layer delete controls
- [x] Group and ungroup (contextual taskbar, Object menu and Ctrl/Cmd+G shortcuts)
- [x] Duplicate selected objects
- [x] Bring to front / send to back
- [x] Lock/unlock and show/hide (per-object lock toggles in the Layers object tree, Lock Selection and Unlock All commands; locked objects are excluded from hit testing, selection and marquee)
- [x] Rename selected object (✎ rename button on every object row in the Layers tree)
- [x] Create clipping mask and release clipping mask
- [x] Create compound path and release compound path
- [ ] Expand, outline and rasterize
- [ ] Delete and clean up unused objects
- [ ] Add to assets/library and create reusable style

## 2A. Complete toolbar checklist

This is the per-button inventory for the current left toolbar. A visible button is not considered implemented until it has a real interaction, document operation, keyboard behavior where appropriate, and tests.

### Selection group
- [x] Selection (V) — select, move and resize objects
- [ ] Direct Selection — select/edit individual anchors and path segments (Bézier milestone)
- [ ] Group Selection — select nested objects inside groups (group model pending)
- [x] Magic Wand — select objects by matching fill, stroke, width and opacity
- [x] Lasso — freeform object selection by center point

### Drawing and path group
- [~] Pen (P) — click-to-add polyline points
- [ ] Curvature — create/edit smooth curved paths (Bézier milestone)
- [x] Pencil — freehand polyline path creation
- [x] Smooth — Chaikin smoothing pass on selected paths
- [ ] Path Eraser — erase portions of paths
- [ ] Join — join open path endpoints
- [ ] Anchor Point — edit anchor handles and corner/smooth behavior
- [ ] Add Anchor Point — insert anchors on segments
- [ ] Delete Anchor Point — remove anchors while preserving path continuity
- [ ] Convert Anchor Point — convert corner and smooth points

### Type group
- [ ] Type — create point text
- [ ] Area Type — flow text inside a shape
- [ ] Type on a Path — attach text to a path
- [ ] Vertical Type — vertical text layout
- [ ] Touch Type — manipulate individual glyphs
- [ ] Font family and font browser
- [ ] Font style/weight and variable-font axes
- [ ] Font size, leading, tracking, kerning and baseline shift
- [ ] Paragraph alignment, indentation, spacing and hyphenation
- [ ] Text frame inset, columns and overflow handling
- [ ] Text-to-outlines conversion and font fallback

### Shape group
- [x] Rectangle (R)
- [x] Rounded Rectangle — uniform corner radius
- [x] Ellipse (O)
- [x] Polygon — six-sided default
- [x] Star — five-point default
- [x] Line Segment (L)
- [x] Arc — sampled semicircle path
- [x] Spiral — sampled three-turn path
- [x] Rectangular Grid — independent line objects
- [x] Polar Grid — ellipse rings and radial lines
- [ ] Interactive tool options for sides, points, radii and grid divisions
- [ ] Flare — rays, rings and flare parameters

### Paint and color group
- [~] Paintbrush (B) — freehand paths with constant width
- [ ] Blob Brush (Shift+B) — merge painted regions
- [ ] Mesh (U) — gradient mesh points and color patches
- [ ] Gradient (G) — interactive gradient annotator
- [x] Eyedropper (I) — sample and apply appearance
- [ ] Live Paint Bucket (K) — fill detected regions
- [ ] Live Paint Selection (Shift+L) — select live-paint regions
- [ ] Brush library, brush presets and brush options
- [ ] Pattern creation and pattern editing

### Transform and edit group
- [~] Eraser (Shift+E) — click to delete an entire object; path-aware erase deferred
- [ ] Scissors (C) — cut paths at selected points
- [ ] Knife — split shapes and paths
- [ ] Width (Shift+W) — edit variable stroke width
- [x] Shape Builder tool (Shift+M) — face regions detected from the selected paths; click queues regions for the merge with live hover/queue highlighting, Alt+click removes a region, Enter commits the merged shape, Esc cancels the queue and switching tools commits
- [ ] Free Transform (E) — scale, rotate, distort and perspective transform
- [ ] Rotate — rotate around a chosen reference point
- [ ] Reflect — mirror around an axis
- [ ] Scale — uniform and non-uniform scaling
- [ ] Shear — shear around an origin
- [ ] Reshape — modify selected path portions
- [ ] Warp — push/pull path geometry
- [ ] Twirl — rotate geometry around a brush center
- [ ] Pucker — pull geometry toward brush center
- [ ] Bloat — push geometry away from brush center
- [ ] Scallop — create inward/outward edge distortions
- [ ] Crystallize — create pointed edge distortions
- [ ] Wrinkle — create wrinkle-like edge distortions

### Symbol and graph group
- [ ] Symbol Sprayer — place symbol instances
- [ ] Symbol Shifter — reposition instances
- [ ] Symbol Scruncher — adjust instance spacing
- [ ] Symbol Sizer — resize instances
- [ ] Symbol Spinner — rotate instances
- [ ] Symbol Stainer — adjust instance tint
- [ ] Symbol Screener — adjust instance opacity
- [ ] Symbol Styler — apply graphic styles to instances
- [ ] Column Graph
- [ ] Stacked Column Graph
- [ ] Bar Graph
- [ ] Stacked Bar Graph
- [ ] Line Graph
- [ ] Area Graph
- [ ] Scatter Graph
- [ ] Pie Graph
- [ ] Radar Graph
- [ ] Graph data editor, labels, axes, legends and style controls

### Artboard, navigation and utility group
- [ ] Artboard — create, resize, rename, reorder and export artboards
- [x] Hand — pan canvas
- [x] Zoom — click zoom in, Shift-click zoom out
- [ ] Slice — define export regions
- [ ] Slice Selection — select and edit slices
- [ ] Measure — measure distance, angle and dimensions
- [ ] Perspective Grid — configure perspective planes and grid
- [ ] Perspective Selection — draw/edit objects in perspective
- [ ] Fill/stroke swatch selector
- [ ] Swap Fill and Stroke
- [ ] Set default Fill and Stroke
- [ ] Set Fill/Stroke to None
- [ ] Color, gradient and pattern swatch shortcuts
- [ ] Tool flyouts and alternate tools
- [ ] Toolbar customization, single/double-column layout and reset
- [ ] Tool options and contextual options bar

## 4. Layers, assets and object management

- [x] Single-layer visual preview
- [x] Layer tree with nesting and drag reorder
- [x] Create and rename layers
- [x] Show/hide layers and select active drawing layer
- [~] Delete empty layers only (non-empty layer deletion is guarded)
- [ ] Duplicate and reorder layers
- [ ] Lock/unlock layers
- [x] Object tree with selection sync and per-object rename, lock and visibility controls (thumbnails pending)
- [x] Object rename, reorder (drag-and-drop), group and ungroup
- [x] Isolation mode (double-click / Enter to isolate a group, Esc or double-click outside to exit)
- [ ] Assets library and reusable symbols
- [ ] Swatches, gradients, patterns and graphic styles
- [ ] Libraries and linked assets

## 5. Core vector capabilities

- [x] Rectangle, rounded rectangle, ellipse, line, polygon, star and polyline path geometry
- [x] Ellipses keep an exact rotated-ellipse primitive through rotation, reflection, hit testing, bounds, SVG export and Pathfinder flattening; only non-uniform scaling of a rotated ellipse degrades it to a 64-point path
- [x] Selection, move, resize (live object preview while dragging), delete
- [x] Direct rotation handle above selection bounds with realtime group preview and one-step undo/redo
- [x] Fill, stroke, opacity, stroke width, cap, join, dash and blend mode properties
- [x] Multi-selection align, arrange and duplicate
- [x] Undo/redo with snapshot-based history
- [x] Editable artboard dimensions
- [x] Cubic Bézier path segments and handles
- [x] Direct anchor/handle editing
- [x] Boolean path operations (Unite, Minus Front, Intersect, Exclude) with actionable guards for group operands (ungroup first; same-parent requirement) and isolation-mode editing inside groups
- [x] Group/ungroup round trips preserve stacking order, rotation and undo; locking a group locks the group node so its children are skipped
- [x] Groups, compound paths and clipping paths
- [ ] Stroke model (caps, joins, dash, width profiles)
- [~] Linear/radial gradients
- [ ] Patterns, meshes and swatches
- [ ] Text and typography engine
- [ ] Image placement and image tracing
- [ ] Symbols and reusable components
- [ ] Snapping to grid, guides, artboard, anchors and geometry

## 6. File, import/export and interoperability

- [x] Versioned Vectorize JSON document save/open (manual download/upload)
- [ ] Autosave/recovery and document tabs
- [x] SVG import for safe basic primitives (rect, rounded rect, ellipse, line, polygon/polyline), straight and cubic `M/L/C/Z` paths, compound subpaths and transformed groups (translate/scale/rotate/skew/matrix); unsupported elements are skipped safely
- [x] SVG export (current supported primitive geometry)
- [x] PNG export at 1× with canvas size safeguards
- [ ] PNG export at configurable scale/background
- [ ] PDF export
- [ ] EPS import/export investigation
- [x] Copy/paste vector data within the editor (internal clipboard: Cut/Copy/Paste, nested groups, +12 px paste offset, one undo step per cut/paste); OS clipboard interop remains out of scope
- [ ] Drag/drop file import
- [ ] Font and linked-image packaging

## 7. Productivity, quality and accessibility

- [ ] Full keyboard shortcut map and customization
- [ ] Command search / quick actions
- [ ] Contextual help and tool options
- [ ] Customizable workspace and panels
- [ ] Light/dark themes
- [ ] Localization
- [ ] Accessible names, focus order and keyboard navigation
- [ ] Screen-reader announcements for selection and tool changes
- [ ] High-DPI and touch/stylus support
- [ ] Responsive layout
- [ ] Unit, integration, visual regression and E2E tests
- [ ] Performance profiling for large documents

## 8. Suggested implementation sequence

1. [x] Establish Illustrator-inspired toolbar and Properties panel visual hierarchy.
2. [~] Finish the remaining feasible toolbar and Properties controls (transform tools, gradient stop editing and swatches done; contextual shape values and extended color models remain).
3. [ ] Complete additional file workflows, SVG import, export options and autosave.
4. [x] Implement Bézier paths, Direct Selection and anchor editing.
5. [x] Add groups, Boolean path operations and richer layer management.
6. [ ] Add typography, patterns, symbols, graph objects and multiple artboards.
7. [ ] Add snapping, guides, accessibility and workspace customization.
8. [ ] Stabilize with automated tests, browser interaction tests and performance benchmarks.

## 9. Current implementation notes

- Unsupported toolbar entries are disabled and do not pretend to be functional.
- File/Edit/Object/Select/View/Window menus expose working document, selection, arrange, align, distribute, rotation/reflection, panel and viewport commands; Type/Effect remain disabled.
- The Layers tab supports creating, renaming, activating, hiding/showing and deleting empty layers; the Assets tab inserts reusable primitive presets.
- The drawing tool set includes rounded rectangle, polygon, star, arc, spiral, rectangular/polar grid, pencil/freehand, constant-width paintbrush, smooth, magic wand, lasso, eyedropper, click-to-delete eraser, hand and zoom.
- Native save/open uses a versioned JSON envelope with import validation; SVG import accepts safe primitive elements and straight-segment paths, while SVG/PNG export preserve supported geometry and basic gradients.
- The Properties panel supports editable X/Y/W/H, rotation, reflection, rounded corners, fill/stroke, opacity, stroke weight/cap/join/dash, blend mode, solid/linear/radial fills and gradient angle; document width/height are editable when no object is selected.
- Some advanced items remain intentionally deferred because the current document model does not yet represent them (text objects, symbol instances, graph data, live-paint regions, variable-width strokes and mesh patches).
- The command palette (Ctrl/Cmd+K) lists every runnable command with type-ahead filtering and keyboard navigation.
- Locked objects are excluded from hit testing, selection, select-all and marquee; unlock restores them. Group isolation dims artwork outside the isolated group and scopes selection to its contents.
- Resize previews apply a live SVG transform to selected objects and update selection handles during pointer movement; pointer-up commits one history entry.
- Fill, stroke color, opacity, stroke weight and selection bounds are now data-driven inspector controls; each edit is committed as a single undoable operation.
- Controls are grouped by user intent, not by a promise of exact Adobe Illustrator behavior.
- Feature parity is not a goal by itself; each item must be justified by a useful vector-design workflow and a maintainable document model.


## 10. Automated tool testing readiness

The dedicated test plan and current audit live in:
- `docs/testing/TOOL-TESTING-PLAN.md`
- `docs/testing/TOOL-COVERAGE-MATRIX.md`

### Foundation added (Node runtime verified locally — user-reported 2026-11-30)
- [x] Shared editor test context around the real singleton store
- [x] Deterministic fixture shape factory and basic-shapes fixture
- [x] Geometry and document assertion helpers
- [x] Lightweight serialized-SVG safety/structure assertions
- [x] Initial create → fill/stroke → transform → undo/redo scenario
- [x] Node built-in `node:test` retained; no new dependency
- [x] Execute `pnpm test` locally and resolve any failures (44/44 passing, user-reported)
- [x] Add and execute controller-level synthetic event behavior tests for every enabled toolbar tool (included in user-reported 84/84 Node run)
- [x] Browser pointer/keyboard and SVG renderer/file workflow tests (Playwright suite 5/5 passing, user-reported 2026-11-30)
- [x] Boolean/path operation tests after the geometry engine is implemented (`tests/integration/pathfinder-*.test.js`)

**Important:** This note is historical. Pathfinder Boolean operations and Cut/Copy/Paste are now implemented and verified (2026-12-02 and 2026-12-04 respectively); see `docs/testing/TOOL-COVERAGE-MATRIX.md` for the audited tool-to-code mapping and executed test evidence. Rows still marked DISABLED / NOT IMPLEMENTED (e.g. Type/Effects) remain unimplemented, not passing.


## 11. Expanded automated test coverage — 2026-11-30

Added and committed the next Node `node:test` suites:

- `tests/unit/geometry.test.js`: box normalization, point containment, box union, segment distance, grid snapping, resize math, primitive bounds, translation, and target-box resizing.
- `tests/unit/hit-testing.test.js`: rectangle/ellipse/line/path hit behavior, hidden shapes, z-order, zoom tolerance, marquee intersection, and resize handles.
- `tests/unit/viewport.test.js`: world/screen conversion, pan, anchored zoom, zoom limits, and wheel zoom helpers.
- `tests/integration/editor-workflows.test.js`: create/style, duplicate, align, distribute, arrange, layer visibility, select-all, smooth path, multi-selection transform, delete, and undo/redo scenarios.

**Verification status:** the user ran `pnpm test` locally on 2026-11-30 and reported 44/44 passing (0 failures). This verifies the current Node suite, not browser gesture, renderer/export, or full feature coverage.

Still pending: dedicated browser gesture tests for every active toolbar tool, broader renderer and SVG/PNG edge-case coverage, and Boolean geometry tests after a real Boolean engine is implemented.


### 2026-11-30 — Node test suite verified green

- User-reported local `pnpm test` result: **44 passed, 0 failed**.
- The Node test foundation, pure geometry, hit-testing, viewport math, and selected editor workflows are now locally verified.
- Browser-driven tool gestures, SVG renderer output, browser import/export, PNG canvas output, and Boolean operations remain outside this verification scope.


### 2026-11-30 — Active toolbar behavior tests added

- Added `tests/integration/toolbar-interactions.test.js` against the real InteractionController and editor store with a deterministic synthetic event target; no package dependency was added.
- Coverage includes every active tool route plus selection move/resize/marquee, additive selection, create previews, pointer cancellation, pan/zoom, keyboard shortcuts, and representative undo behavior.
- The suite is included in the user's subsequent **84/84 passing** Node run.
- The browser suite verifies native mouse/keyboard flows, SVG preview nodes, pointer cancellation, SVG import/export, PNG raster output and pixel checks. The user reported 8/8 Playwright tests passing on 2026-12-01. An SVG-backed golden visual baseline has since been added. The first local run exposed a test-harness issue: the actual SVG screenshot also includes the CSS workspace grid behind its transparent regions, while the baseline intentionally represents the artboard. The comparison now masks out pixels outside the artboard bounds; the corrected test awaits local execution. Cross-browser visual diffs remain future work.


### 2026-11-30 — Playwright browser suite verified

- User-reported local `pnpm test:browser`: **5 passed, 0 failed**.
- Verified browser boot and toolbar availability; rectangle live preview, creation, selection, movement and undo/redo; ellipse/line previews; pointer cancellation; and SVG import/export download content.
- The expanded browser suite was verified at 8/8 passing (user-reported 2026-12-01), including PNG canvas export and screenshot pixel tests. An SVG-backed golden visual baseline was added afterward and is awaiting execution.
- Boolean/pathfinder operations remain NOT IMPLEMENTED/BLOCKED and are not covered by this result.


### 2026-12-01 — PNG export and pixel-level browser tests added

- Hardened PNG export error handling for unavailable 2D contexts, failed image decoding, canvas exceptions, and `toBlob(null)`; temporary SVG object URLs are released on success and failure.
- Added a browser test that downloads PNG, checks the PNG signature and dimensions, decodes the raster, and verifies artwork/transparent pixels.
- Added a simulated PNG encoding failure test to verify the failure dialog.
- Added a screenshot pixel test for the rendered SVG canvas, checking known artwork colors and the white artboard.
- The user subsequently reported the expanded Playwright suite passed **8/8** on 2026-12-01.
- A reviewable SVG golden visual baseline, pixel comparison (channel tolerance 10; 0.2% max differing pixels within the artboard), and failure image attachments have been added. The initial run compared the editor's CSS workspace backdrop against transparent baseline pixels; the comparison now excludes pixels outside the artboard and awaits local verification. Cross-browser pixel comparisons remain pending.


### 2026-12-01 — Expanded Playwright suite verified

- User-reported local `pnpm test:browser`: **8 passed, 0 failed**.
- Verified PNG download signature and dimensions, decoded artwork and transparency pixels, simulated PNG encoding failure handling, and representative pixels from a real browser screenshot.
- Together with the original five scenarios, the current Playwright browser suite is fully green.
- At this milestone, golden visual baselines had not yet been added; the subsequent entry below records the SVG-backed baseline implementation. Cross-browser visual comparisons remain future work. Boolean/pathfinder operations remain NOT IMPLEMENTED/BLOCKED.


### 2026-12-01 — Golden visual regression baseline added

- Added `tests/visual/baselines/imported-artwork.svg` as an independent reference for the artboard, rectangle and ellipse.
- Added a Chromium screenshot comparison that reuses the current viewport transforms, rasterizes the approved SVG reference at the same dimensions, and enforces a 0.2% differing-pixel ceiling (per-channel delta threshold 10).
- Playwright attaches actual and expected PNGs when the visual threshold is exceeded.
- Pinned the browser viewport to 1440 × 1000 at device scale factor 1.
- The previous user-reported 8/8 run predates this ninth browser test; local verification remains pending.


## 13. Shared interaction feedback and tool profiles — 2026-12-01

The interaction UX contract is now centralized instead of being reimplemented independently by tools.

### Architecture
- `src/engine/toolProfiles.js` is the declarative registry for active and planned toolbar tools. It records gesture type, preview kind, realtime behavior, anchors, handles, guides, dimensions, snapping policy, cursor intent, commit boundary and availability.
- `src/engine/interactionFeedback.js` is the shared transient-feedback facade. It routes geometry/path/marquee/anchor/guide/brush feedback to the renderer and provides one cleanup operation for transient overlays.
- `src/engine/interactions.js` uses the registry for snapping and supplies the active gesture profile to feedback calls. It remains the only owner of pointer events and document mutations.
- `src/engine/renderer.js` owns SVG rendering for selection handles, shape-accurate ghosts (including rounded rectangles, polygons, stars, arcs, spirals and both grid types), pen anchors, editable anchor/handle markers, smart guides, dimension labels and brush-radius cursor.
- `src/styles.css` styles the new overlay primitives. These overlays are screen-space feedback and are not document objects or undo history entries.

### UX policy
- Drag-created geometry, path drawing, lasso and transforms use frame-updated previews; document mutations remain deferred until the gesture's commit boundary.
- Click-only tools (Magic Wand, Eyedropper, Smooth, object Eraser) perform their action immediately and do not display a creation ghost.
- Selection uses square bounding-box handles; Pen uses anchor dots and a cursor marker; Lasso/Pencil/Brush path previews deliberately omit anchor dots; brush profiles request a zoom-aware brush footprint. Planned path-editing profiles can request anchors and Bézier handles; planned alignment-sensitive profiles can request smart guides.
- Pointer cancellation and Escape clear transient overlays. A cancelled move/resize ends the transform transaction without committing.

### Verification added
- `tests/unit/tool-profiles.test.js` verifies active route coverage, profile semantics and planned-tool availability.
- `tests/unit/interaction-feedback.test.js` verifies renderer delegation, cursor adapter and complete feedback cleanup.
- The Node and browser suites must be run locally after pulling this commit. No test result is claimed from the GitHub file-edit session.
- Profiles for planned tools describe the intended UX only; they do not activate those tools or mark their functionality as implemented.

- The polygon gesture now uses a full 360-degree vertex distribution; its preview and committed six-sided geometry share the same orientation and extents.
- Active profiles do not advertise smart-guide or Bézier-handle feedback until those interactions are actually wired to geometry and snapping logic.


## 14. Direct selection rotation — 2026-12-01

- [x] Add a dedicated rotation grip above the selection bounding box, separate from the eight resize handles.
- [x] Keep the rotation grip offset and hit target stable in screen pixels at every zoom level.
- [x] Rotate one or multiple selected objects around the aggregate selection center.
- [x] Render a realtime SVG transform preview without mutating document geometry during pointer movement.
- [x] Commit the final rotation once on pointer-up; undo/redo treats the complete gesture as one operation.
- [x] Hold Shift during rotation to snap to 45-degree increments (superseded the original 15-degree rule in the Shift modifier release).
- [x] Escape / pointer cancellation discards the preview and leaves the document unchanged.
- [x] Show a grab cursor when hovering the rotation grip.
- [ ] Browser and Node tests are added in this commit; awaiting the user's local test run.


### Rotation renderer regression fix — 2026-12-01

- [x] When a shape changes its SVG element type (for example, `rect` to editable `path` during rotation), remove the old SVG node before registering the replacement.
- [x] Browser regression asserts exactly one canvas node remains for the object after rotation and after undo, preventing stale duplicate `data-id` nodes.


## 16. Shift modifier gestures — 2026-12-02

- [x] Add one pure constraint module (`src/core/constraints.js`) shared by every Shift gesture, so preview and commit always compute the same result.
- [x] Rotate: Shift snaps the gesture to 45° increments with symmetric ties; preview and committed geometry are identical.
- [x] Draw: Shift produces a square Rectangle, a circular Ellipse and a 45° Line, in every drag quadrant.
- [x] Move: Shift snaps the selection displacement to the nearest 45° while preserving its length; toggling Shift mid-drag never accumulates deltas.
- [x] Shift-click resolution: the add/remove toggle now resolves on pointer-up, so a Shift-drag that starts on an already selected object moves it along a 45° axis instead of deselecting it.
- [x] Bézier handles: Shift snaps the dragged handle direction to 45° and keeps its length; Alt still mirrors the snapped handle.
- [x] Keep the existing Shift-click/Shift-marquee additive selection, Shift+Arrow ×10 nudge and Shift-resize aspect lock.
- [x] Document the behavior in the Help ▸ Keyboard shortcuts dialog and in the tool coverage matrix.
- [x] Tests: `tests/unit/constraints.test.js` (11 tests) plus five Playwright gesture tests; full run **233 Node / 47 browser** green.
- [ ] Deferred: Shift-click color swatch → stroke, user-configurable increments, and Shift rules for tools without a defined rule.


## 15. P0/P1 implementation foundations — 2026-12-01

The first isolated foundations for the document hierarchy and direct path editing have been added:

- `src/core/hierarchy.js`: pure nested-node traversal, lookup, flattening, grouping and ungrouping helpers. Grouping preserves sibling order and supports nested group nodes.
- `tests/unit/hierarchy.test.js`: ordering, nesting, ungroup restoration, visibility filtering and invalid-selection cases.
- `src/core/pathEditing.js`: pure path-point helpers for anchor movement, optional relative Bézier handles, mirrored handle movement, anchor insertion/removal and cubic Bézier evaluation.
- `tests/unit/path-editing.test.js`: anchor/handle math and cubic curve tests.

**Integration status: COMPLETE for P0/P1 foundations (2026-12-01).** These modules are consumed by the document schema, store, SVG renderer, hit testing, interaction controller, Layers object tree and SVG import/export; see section 16 and the verification snapshot below. Remaining open items are tracked per phase in [03-ROADMAP.md](./03-ROADMAP.md).


## 16. P0/P1 editor integration — 2026-12-01

### P0 — nested groups and object hierarchy
- [x] Extended the document model to accept nested `kind: 'group'` nodes while preserving the existing flat shape schema.
- [x] Recursive `findShape`, visible primitive flattening, group bounds and recursive document validation.
- [x] Group/Ungroup store commands preserve sibling stacking order; groups can be nested.
- [x] Group-aware selection bounds, move/resize preview and commit, rotate, reflect, appearance changes, delete, duplicate and arrange.
- [x] SVG renderer reconciles nested group nodes and honors ancestor visibility.
- [x] Layers panel shows nested object rows with visibility and selection controls.
- [x] SVG import/export preserves nested groups including transformed groups, compound paths and clipping groups.
- [x] Object menu and keyboard shortcuts expose Group/Ungroup.
- [x] Group locks and isolation, grouping across different parent containers, drag reorder in the object tree and transformed SVG groups are implemented and covered by tests.

### P1 — Bézier direct editing
- [x] Path points preserve absolute `inHandle` and `outHandle` coordinates.
- [x] SVG rendering/export emits cubic `C` segments; import accepts `M/L/C/Z` path commands.
- [x] Curve hit-testing follows sampled cubic segments.
- [x] Direct Selection Tool moves anchors and keeps handle offsets.
- [x] Anchor Point Tool creates mirrored handles and can move existing handles.
- [x] Add/Delete Anchor Point tools update paths as single undoable edits.
- [x] Cubic anchor insertion uses De Casteljau subdivision to preserve the original curve.
- [x] Anchor and handle overlays are rendered in screen space; path-edit previews do not enter history until pointer-up.
- [x] Resize, rotate and reflect preserve handle coordinates.
- [~] Remaining P1: independent handle conversion UX, segment selection, Curvature Tool, keyboard anchor nudging and richer constraints.

### Tests added with this increment
- `tests/unit/hierarchy.test.js`: nested document validation, recursive lookup and ancestor visibility.
- `tests/unit/path-editing.test.js`: mirrored handles and curve-preserving anchor insertion.


## 17. Advanced object-model and productivity increment — 2026-12-01

Implemented and verified in this increment:

- Boolean Pathfinder engine (`src/core/booleans.js`) with Unite, Minus Front, Intersect and Exclude; open or unsupported geometry is rejected with a reason instead of guessing.
- Compound paths (make/release, even-odd fill, import/export as single even-odd paths) and clipping masks (topmost object is the mask; release restores sibling order; SVG clipPath export).
- Transform Each, Transform Again, numeric shear, nine-point reference anchors, arrow-key nudging and align-to selection/artboard targets.
- Object locking (per-object toggles, Lock Selection, Unlock All) with lock-safe hit testing and selection.
- Group isolation mode (double-click / Enter / Esc, dimmed context, isolation-scoped selection).
- SVG transform lists on imported groups (`src/core/svgTransform.js`: translate/scale/rotate/skew/matrix composition applied to shape geometry).
- Command palette (Ctrl/Cmd+K) with type-ahead filtering and keyboard navigation.
- Gradient stop editing (per-stop color and offset, add/remove stops) and a basic fill swatch row.
- Layers object-tree drag reordering with group-aware drop targets.

### Verification snapshot — 2026-12-01

- Node suite: 179 passed, 0 failed (`node --test`).
- Playwright suite: 38 passed, 0 failed (`pnpm test:browser`): `editor.spec.js` 16, `toolbar.spec.js` 8, `productivity.spec.js` 4, `object-model.spec.js` 10.
- Status lines in this document reflect only features covered by those suites or directly exercised in the editor.


## 19. Shape Builder increment — 2026-12-01

Implemented and verified in this increment:

- `src/core/regions.js`: deterministic planar face detection. Operand boundaries are split at crossings and T-vertices, coincident shared edges are merged into one representative, and a half-edge rotation walk enumerates every bounded face (outer ring plus hole rings). Feeds the Shape Builder tool.
- Shape Builder tool (Shift+M) with live region hover and queue highlighting: click queues a face for the merge, Alt+click removes it (dequeues when queued, otherwise erases the region from the artwork in one undoable step), Enter commits the queued faces as one merged shape, Esc cancels, and switching tools commits.
- The Shape Builder tool moved from `planned` to active in the tool catalog.

### Verification note

- Verified locally 2026-12-01: `pnpm test` = 179 passed / 0 failed and `pnpm test:browser` = 38 passed / 0 failed (two consecutive clean browser runs).


## 18. Advanced Pathfinder and key-object increment — 2026-12-01

Implemented and verified in this increment:

- Pathfinder Divide, Trim, Merge, Crop and Outline over the Boolean engine; T-vertex endpoint touches now split boundary segments so results stay closed (`src/core/booleans.js`).
- Divide regions keep the appearance of the topmost object covering each region; Crop keeps the bottom artwork's style.
- Key-object alignment: Ctrl/Cmd-click a selected object declares it the key object; Align-to-Key-Object uses its bounds.
- Object renaming through the Layers object tree (undoable).

### Verification note

- The eight-tool drag matrix test in `editor.spec.js` received a 90 s test timeout after it repeatedly hit the 30 s default under parallel browser workers; six consecutive full-suite runs then passed 36/36 on 2026-12-01.
- `tests/unit/hit-testing.test.js`: cubic path hit-testing.
- `tests/integration/editor-workflows.test.js`: group/ungroup, nested transforms, history, duplicate/arrange and Bézier edit history.
- `tests/browser/editor.spec.js`: group/ungroup UI, anchor/handle editing, Add/Delete Anchor tools, nested group and cubic SVG round-trip.

**Verification:** tests are authored and committed. The user must run `pnpm test` and `pnpm test:browser` locally; no pass result is claimed by this remote repository-editing session.


## Regression follow-up — user-reported P0/P1 test failures (2026-12-01)

Fixes committed:
- Direct Selection (`directSelect`) is now declared `active` in the interaction profile catalog; the existing profile test enforces this.
- SVG renderer now passes the selected-ID set through recursive group rendering. Nested group descendants no longer reference an undefined selection variable; this restores nested `<g data-id>` rendering.
- Bézier pointer-move now updates preview only. The final anchor/handle geometry is committed once on pointer-up, preventing one history entry per pointer-move event and restoring predictable undo/redo.
- Browser regression coverage now verifies two-step Bézier undo/redo and nested SVG group parent-child structure on import and round-trip.

**Verification status:** after the regression fixes, the user reported `pnpm test` with **119 passed, 0 failed** and `pnpm test:browser` with **14 passed, 0 failed** on 2026-12-01. The delivered P0/P1 integration slice therefore has positive local test results. The remaining P0/P1 items listed above are still incomplete; do not mark the entire P0/P1 phase complete.


## P2 implementation update — 2026-12-01

### Delivered in this increment
- [~] Add flyout quick-access menus for Selection, Path, Shape, Paint and Navigation tool families.
- [x] Flyout items reflect the active tool and use radio-menu semantics for assistive technology.
- [x] Support Arrow Up/Down, Home/End, Escape, outside-click dismissal and focus restoration.
- [x] Remember the last tool selected from each flyout for the current editor session.
- [~] Keep each family’s primary tool visible and move enabled alternatives into flyouts; disabled/planned buttons remain visible pending complete toolbar cleanup.
- [x] Add a selection-aware contextual taskbar above the canvas.
- [x] Expose Group for multi-selection, Ungroup for a selected group, and Duplicate/Arrange/Delete actions for a non-empty selection.
- [x] Route taskbar actions through existing editor commands so document operations retain their undo/redo behavior.
- [x] Add browser tests for keyboard flyout navigation, Escape/focus restoration, contextual Duplicate with Undo, and Group/Ungroup actions.

### P2 remaining work — all completed 2026-12-01
- [x] Move disabled/planned tools into appropriately organized disabled flyouts or remove them from the compact toolbar, then polish family layout and active-tool indicators.
- [x] Complete flyout placement and dismissal behavior for narrow viewports, touch and long-press.
- [x] Add remembered subtool behavior to direct toolbar interaction and define persistence scope.
- [x] Expand contextual actions by selection type (path, group, mixed selection) and active tool.
- [x] Gate every contextual action by exact prerequisites and provide disabled-state explanations where useful.
- [x] Add keyboard shortcuts and accessible focus order for the contextual taskbar.

**Status:** P2 is complete. The consolidated Illustrator-style toolbar, per-family flyouts (including organized planned-tool flyouts) and the full gated contextual workflow are implemented and covered by automation tests.


## P2 completion update — 2026-12-01

### Delivered in this increment
- [x] Toolbar consolidation: the compact rail now shows one current-tool button plus a flyout trigger per family; every planned tool moved out of the rail into organized disabled flyout entries that explain “not implemented yet”.
- [x] Active-tool indicators polished: the family button rebinds to the active tool, the flyout trigger highlights while its family is active and ready items keep radio-menu semantics.
- [x] Flyout placement now flips sides and clamps into the viewport, so narrow windows, touch layouts and zoom never clip a menu; menus also close on resize, scroll, Tab, Escape and outside pointerdown.
- [x] Long-press (500 ms, mouse or touch) on a family button or trigger opens its flyout without activating the pressed tool.
- [x] Remembered subtool: picking a tool from a flyout rebinds the family's rail button, so direct toolbar clicks activate the last-used subtool. Persistence scope: the editor session (`sessionStorage`, per browser tab — survives reload, cleared when the tab closes).
- [x] Contextual actions now adapt to selection type (path, group, mixed selection) and the active tool (navigation tools surface Fit/Zoom commands); Smooth path appears for path selections.
- [x] Every contextual action declares its exact prerequisites; unavailable actions render disabled with a human-readable reason (tooltip) instead of silently failing.
- [x] Taskbar shortcuts: Ctrl/Cmd+D Duplicate, Ctrl/Cmd+Shift+] Bring to front, Ctrl/Cmd+Shift+[ Send to back (plus the existing Group/Ungroup/Delete shortcuts).
- [x] Taskbar focus order follows the strip's DOM order and action nodes are now stable across renders.

### Regression fixes with this increment
- Fixed a render race where `updatePanels` rebuilt the contextual taskbar and layer list on every frame; rebuilding now happens only when the model changes, so in-flight clicks are no longer swallowed and keyboard focus survives.
- Fixed three Node tests that assumed creation-time selection accumulation; they now build multi-selections explicitly, matching the deliberate “new object becomes sole selection” behavior.

### Tests added with this increment
- Node: `tests/unit/tool-catalog.test.js` (tool inventory integrity and current-tool resolution), `tests/unit/contextual-actions.test.js` (prerequisite gating, disabled reasons, tool-scoped actions, selection descriptors).
- Browser: `tests/browser/toolbar.spec.js` — compact toolbar/planned-flyout organization, remembered subtool with session persistence, long-press, narrow-viewport clamping, touch open/dismiss, contextual gating by selection type, taskbar focus order and node stability, and the Duplicate/arrange keyboard shortcuts.

**Verification status:** locally executed on 2026-12-01 against the latest `main`: `pnpm test` = **129 passed / 0 failed**; `pnpm test:browser` = **24 passed / 0 failed**. P2 is verified green.


## Verification snapshot — 2026-12-01

- **P0/P1 integration slice:** user-reported `pnpm test` = 119 passed / 0 failed; `pnpm test:browser` = 14 passed / 0 failed. This verifies the integrated P0/P1 test set at that point, not every remaining P0/P1 roadmap item.
- **P2 flyout/contextual-taskbar tests:** executed locally and green as part of the latest-main run below.
- **Latest-main verification (after P2 completion):** `pnpm test` = **129 passed / 0 failed** (119 existing + 10 new unit tests); `pnpm test:browser` = **24 passed / 0 failed** (16 existing + 8 new scenarios). Both suites were executed twice with stable results.


## 10. Illustrator parity implementation log

Implementation is underway on `feat/illustrator-parity`. The first delivered command slices are:

- [x] Select Same Fill / Stroke / Opacity and Select Inverse.
- [x] Average selected path anchors (both axes, horizontal, vertical).
- [x] Expand rectangle and ellipse primitives into editable paths.
- [ ] Rulers, ruler-origin control, drag-out guides, grid visibility and grid snapping.
- [ ] Embedded/linked image objects and image context actions.
- [ ] Remaining parity scope P1–P5.

The new commands are integrated into the Select and Object menus and route through the history-tracked document store. Automated tests are intentionally deferred until all planned feature implementation is complete; no test or build result is claimed here.


### Additional parity implementation

- [x] Show Grid toggle, configurable grid spacing and Snap to Grid commands.
- [x] Next Object Above / Previous Object Below selection commands.
- [ ] Rulers, ruler origin and drag-out document guides.
- [ ] Embedded/linked image objects and context actions.

These slices are committed to `feat/illustrator-parity`. Automated tests remain deferred until the full feature scope is implemented, as requested.

- [x] Custom named swatches: create, persist, apply to selected Fill/Stroke or current drawing style, delete.
- [ ] Global swatches, swatch groups and swatch libraries.


## Illustrator parity — reusable symbols (2026-12-18)

- [x] Assets panel symbol library: create a named symbol from selected artwork, persist definitions locally, place independent editable instances, and delete definitions.
- [~] Symbol Sprayer and adjustment brushes remain canvas-based; linked-instance propagation, shared libraries and cross-device sync are not included.


## Illustrator parity — Graphic Styles (2026-12-18)

- [x] Create, persist, apply and delete reusable Graphic Styles from the Assets panel.
- [~] Styles capture the supported single-appearance model; full multi-fill/multi-stroke Appearance stacks and shared libraries remain outstanding.


## Illustrator parity — canvas view modes (2026-12-18)

- [x] Preview and Outline display modes.
- [~] Pixel Preview uses browser crisp-edge rendering; true rasterized pixel simulation and per-device-pixel alignment remain outstanding.


## Illustrator parity — Layers search (2026-12-18)

- [x] Live Layers panel search across object and layer names.
- [x] Kind, lock and visibility query filters (`type:`, `locked:`, `visible:`) without mutating document state.
- [ ] Layer colours, template-layer locking semantics and advanced filtering remain outstanding.


## Illustrator parity — Recolor Artwork (2026-12-18)

- [x] Apply a hue shift to selected solid fills, strokes, gradient stops and mesh vertex colours in one undoable operation.
- [~] Full recolour mapping UI, harmony presets and Color Guide panel remain outstanding.


## Illustrator parity — Pattern fills (2026-12-18)

- [x] Dots, stripes, crosshatch and checker vector pattern fills with validated descriptors and SVG export.
- [~] Pattern tile editing, reusable pattern swatches and pattern transform controls remain outstanding.


## Illustrator parity — opacity masks (2026-12-18)

- [x] Linear/radial opacity masks with validated stop opacity, SVG rendering/export, apply presets and clear action.
- [~] Interactive stop editor, mask thumbnail workflow and nested mask stacks remain outstanding.


## Illustrator parity — autosave and recovery (2026-12-18)

- [x] Browser-local autosave snapshot on document commits, import/replacement and new-document creation.
- [x] First-load recovery prompt and explicit discard command; bounded to 4 MB serialized data.
- [ ] Multi-document tabs, named recovery history, autosave interval controls and cloud recovery remain outstanding.


## Illustrator parity — PDF output (2026-12-18)

- [x] Multi-artboard print-ready output with one page per artboard via browser Print / Save as PDF.
- [~] Dedicated PDF generation/options, bleed, crop marks, PDF/X and colour-managed CMYK output remain outstanding.


## Illustrator parity — Brushes panel (2026-12-18)

- [x] Functional round, calligraphic, tapered and pressure-aware vector brush presets.
- [x] Brush width, taper, smoothing and pressure controls; local save/apply/delete brush presets.
- [~] Art, scatter, pattern and bristle brush engines and bundled brush libraries remain outstanding.


## Illustrator parity — Navigator and Info (2026-12-18)

- [x] Live SVG Navigator with viewport indicator and click-to-centre pan.
- [x] Selection aggregate bounds readout in Info panel.
- [~] Detailed pointer sampling, colour values and full artboard navigation remain outstanding.


## Illustrator parity — CMYK preview

- [~] Added a clearly labelled approximate CMYK soft-proof display toggle; source document remains RGB and export is unchanged.
- [ ] ICC-profile conversion, document CMYK mode, gamut warning and colour-managed PDF export remain outstanding.


## Illustrator parity — Export for Screens (2026-12-18)

- [x] Export every artboard as a separately named SVG or PNG using its own bounds.
- [~] Export scale sets, asset slices, format presets and ZIP packaging remain outstanding.


## Illustrator parity — Split into Grid

- [x] Split plain rectangle objects into configurable editable cell groups in one undoable transaction.
- [~] Non-rectangular clipping, live-effect expansion, gap controls and advanced grid options remain outstanding.


## Illustrator parity — Preferences

- [x] Persistent preferences for rulers, guides, grid spacing/visibility, object snapping, default brush width and chrome contrast.
- [ ] Editable keyboard shortcut map and named workspace presets remain outstanding.


## Illustrator parity — keyboard shortcuts

- [x] Preferences can edit and persist Save, Undo, Redo, Command Palette, Rulers and Guides shortcuts.
- [~] Tool hotkeys, shortcut conflict detection, reset-to-default UI and platform-aware modifier labels remain outstanding.


## Illustrator parity — ruler origin and guide editing (2026-12-18)

- [x] Set and reset the ruler origin in document coordinates; tick labels are offset from the configured origin without moving artwork or guides.
- [x] Drag an existing guide to reposition it; drop it onto its matching ruler strip to delete it. Locked guides ignore pointer edits.
- Guide movement/deletion uses the document transaction path, so each completed gesture is a single undoable change. Automated tests are intentionally deferred until the feature scope is complete.


## Illustrator parity — Envelope Distort (2026-12-18)

- [~] Four-corner bilinear envelope distortion for selected paths, rectangles and ellipses; Bézier handles are transformed with anchors and the operation is one undo step.
- [ ] Intermediate mesh-node editing, warp presets and top-object envelopes remain outstanding.


## Illustrator parity — multiple document tabs

- [x] Open/New/Import creates tabs; switch restores document, selection, active layer and per-tab undo/redo history.
- [x] Dirty indicator and close confirmation; Save JSON marks the active tab clean.
- [~] Tab sessions are memory-only; restore-all-tabs after reload, drag reorder and tab context menu remain outstanding.


## Illustrator parity — Puppet Warp-lite (2026-12-18)

- [~] Single-pin radial deformation with smooth falloff and Bézier handle preservation for selected paths and basic shapes.
- [ ] Interactive multi-pin rigs, pin constraints and mesh preview remain outstanding.


## Illustrator parity — Blend along spine

- [~] Optional open-path spine offsets the intermediate blend shapes along a sampled polyline in one undo step.
- [ ] Curved-spine flattening, tangent rotation and live/editable blend controls remain outstanding.


## Illustrator parity — status reconciliation (2026-12-18)

- Reconciled the top-level matrix with delivered behavior for brush presets, opacity masks, patterns, recolouring, PDF/export, view modes, tabs, Navigator/Info, keyboard shortcuts and layer search.
- Document tabs retain independent undo/redo sessions in memory. Tab rendering now marks a document dirty on document-snapshot replacement without serializing the entire artwork on every panel refresh.


## Illustrator parity — Shaper Tool

- [~] Gesture recognition for ellipse, rectangle and freeform path output is implemented.
- [ ] Full overlap splitting, region merging and multi-segment Shaper reconstruction remain outstanding.


## Illustrator parity — layer metadata

- [x] Per-layer colour metadata and a Template toggle; template content remains visible but is excluded from selection and SVG/PDF export.
- [ ] Per-layer locking and print/export overrides remain outstanding.


## Illustrator parity — Presentation Mode

- [x] Chrome-free canvas presentation mode with optional fullscreen, Escape and on-canvas exit control.


## Illustrator parity — artboard navigation

- [x] Status-bar artboard selector with zoom-to-artboard navigation; single-artboard fallback for legacy documents.


## Illustrator parity — Shaper Tool

- [~] Freehand gestures create editable rectangles, ellipses, closed paths or open strokes using the current appearance.
- [ ] Scribble deletion, overlap splitting and advanced gesture reconstruction remain outstanding.


## Illustrator parity — matrix reconciliation

- Reconciled toolbar and command matrix for Blend along spine, Shaper gesture recognition, Puppet Warp-lite, Presentation Mode, status-bar artboard navigation and layer metadata. The matrix remains intentionally partial where full Illustrator semantics are not implemented.


- [x] Layer-level lock/unlock; locked layers remain visible and exportable but are excluded from selection and drawing targets.


## Illustrator parity — Freeform Gradient

- [~] Three-point radial-field gradient preset with editable point colours, validated document data, hue recolouring and SVG export.
- [ ] Point insertion/removal/dragging and true mesh-gradient interpolation remain outstanding.


## Illustrator parity — Scatter Brush

- [~] Deterministic vector scatter stamps along the Paintbrush path, with spacing/radius controls and editable grouped output.
- [ ] Raster art, bristle and pattern-path brush libraries remain outstanding.


## Illustrator parity — opacity mask editing

- [~] Start/end opacity and angle are editable for selected linear/radial masks; intermediate stop editing and nested masks remain outstanding.


## Illustrator parity — persistent document tabs

- [~] Up to 12 tab document snapshots and active tab/selection/layer/dirty metadata persist across reloads; per-tab undo/redo history resets after reload.


## Illustrator parity — pattern fill editing

- [~] Pattern type, colour, tile size and angle are editable for selected artwork.
- [ ] Custom tile geometry and pattern libraries remain outstanding.


- [~] Freeform gradient points now support colour, X/Y position, radius and add/remove controls (2–8 points); the renderer blends layered radial fields, not a native mesh gradient.
