# Vectorize — Tool Test Coverage Matrix

> Audit baseline: 2026-11-30
> Branch: `main`
> Purpose: map each enabled user-facing tool/command to its implementation layer and required test coverage. This is an audit map, not a claim that every listed test already exists.

## Status legend

- **IMPLEMENTED / TEST PENDING** — tool is active; dedicated behavioral test still needs to be added.
- **PARTIAL / TEST PENDING** — only the stated subset is implemented.
- **DISABLED / NOT IMPLEMENTED** — UI affordance is disabled or the feature has no implementation.
- **FOUNDATION COVERED** — reusable test infrastructure or an initial scenario exists; full feature coverage is not implied.
- **PARTIALLY TESTED** — meaningful pure-logic/store behavior is covered, but gesture/browser or edge-case coverage remains.
- **CONTROLLER TEST VERIFIED (user-reported 84/84)** — controller-level synthetic event suite passed in the user's local Node run.
- **BROWSER TEST VERIFIED (user-reported 5/5)** — Playwright + Chromium browser suite passed in the user's local run.

## 1. Enabled toolbar tools

| UI tool | Active tool ID / interaction route | Current implementation | Required test target | Status |
|---|---|---|---|---|
| Selection | `select` | `InteractionController`: hit test, click select, move, resize, marquee | click, additive toggle, deselect, topmost hit, move, resize, cancel, history | CONTROLLER TEST VERIFIED (user-reported 84/84) (click, additive toggle, move, resize, marquee, cancel, history) |
| Magic Wand | `magicWand` | Interaction controller matches fill, stroke, stroke width, opacity | exact match, partial mismatch, hidden layer, no hit, additive selection | CONTROLLER TEST VERIFIED (user-reported 84/84) (exact appearance match) |
| Lasso | `lasso` | Interaction controller selects visible objects whose centers fall in polygon | inside/outside, boundary, open/short lasso, additive mode | CONTROLLER TEST VERIFIED (user-reported 84/84) (freeform center-in-polygon selection) |
| Pen | `pen` | Click-to-add polyline points; Enter/double-click/close-to-first finishes | anchor order, finish, close, Escape cancel, minimum points | CONTROLLER TEST VERIFIED (user-reported 84/84) (anchor order, Enter/Escape, close-to-first) |
| Pencil | `pencil` | Freehand pointer samples create open path | sample filtering, minimum points, style, cancel, document validity | CONTROLLER TEST VERIFIED (user-reported 84/84) (pointer sampling and path creation) |
| Smooth | `smooth` | Store Chaikin pass on selected polyline paths | endpoints, point count, open/closed paths, unsupported selections, undo/redo | CONTROLLER TEST VERIFIED (user-reported 84/84) (gesture dispatch and undo) |
| Rectangle | `rect` | Drag creates normalized rectangle | normal/reverse drag, exact dimensions, minimum-size rejection, history | CONTROLLER TEST VERIFIED (user-reported 84/84) (reverse drag, ghost, minimum size) |
| Rounded Rectangle | `roundRect` | Rectangle with default proportional corner radius | bounds, radius, style, drag direction | CONTROLLER TEST VERIFIED (user-reported 84/84) (radius and bounds) |
| Ellipse | `ellipse` | Drag creates ellipse from bounding box | center/radii, circle constraint behavior, reverse drag, degenerate input | CONTROLLER TEST VERIFIED (user-reported 84/84) (center/radii and drag) |
| Polygon | `polygon` | Six-sided closed polyline path | vertex count, bounds, closed geometry, deterministic orientation | CONTROLLER TEST VERIFIED (user-reported 84/84) (six vertices and closure) |
| Star | `star` | Five-point star represented as closed polyline path | ten alternating vertices, inner/outer radii, closure | CONTROLLER TEST VERIFIED (user-reported 84/84) (ten vertices and closure) |
| Line | `line` | Drag creates two-point line | endpoints, reverse direction, minimum length, stroke-only appearance | CONTROLLER TEST VERIFIED (user-reported 84/84) (line-specific ghost and endpoints) |
| Arc | `arc` | 33-point sampled semicircle path | sample count, endpoints, bounds, open path | CONTROLLER TEST VERIFIED (user-reported 84/84) (33-point open path) |
| Spiral | `spiral` | 97-point sampled three-turn path | point count, start/end, monotonic radial progression, bounds | CONTROLLER TEST VERIFIED (user-reported 84/84) (97-point open path) |
| Rectangular Grid | `rectGrid` | One gesture creates 10 line objects (five vertical + five horizontal) | exact count, shared bounds, single history transaction | CONTROLLER TEST VERIFIED (user-reported 84/84) (10 line objects) |
| Polar Grid | `polarGrid` | One gesture creates four ellipse rings + 12 radial lines | exact count, ring bounds, radial endpoints, single history transaction | CONTROLLER TEST VERIFIED (user-reported 84/84) (4 rings + 12 radial lines) |
| Paintbrush | `brush` | Freehand path with fixed 5-unit stroke width | point sampling, width, stroke, cancellation | CONTROLLER TEST VERIFIED (user-reported 84/84) (5-unit stroke width) |
| Eyedropper | `eyedropper` | Samples fill/stroke and other style fields from hit object | source selection, style copy, no hit, target multi-selection | CONTROLLER TEST VERIFIED (user-reported 84/84) (style copied to selection) |
| Eraser | `eraser` | Deletes the hit object; not segment erasing | topmost hit, delete selection, no hit, undo/redo | CONTROLLER TEST VERIFIED (user-reported 84/84) (topmost object deletion) |
| Hand | `hand` | Pointer drag pans viewport | pan delta, world/screen mapping, pointer cancel | CONTROLLER TEST VERIFIED (user-reported 84/84) (hand drag and Space-drag) |
| Zoom | `zoom` | Click zoom-in; Shift-click zoom-out | anchor preservation, zoom bounds, reverse zoom | CONTROLLER TEST VERIFIED (user-reported 84/84) (click zoom and wheel zoom) |

### Disabled toolbar tools

Direct Selection, Group Selection, Curvature, Path Eraser, Join, Anchor Point/Add/Delete/Convert, all Type tools, Flare, Blob Brush, Mesh, Gradient annotator, Live Paint, Scissors, Knife, Width, Shape Builder, Free Transform, dedicated Rotate/Reflect/Scale/Shear tools, warp/distortion family, Symbol tools, Graph tools, Slice tools, Measure, and Perspective tools are disabled or have no corresponding active tool route. Track them as **DISABLED / NOT IMPLEMENTED** until real behavior exists.

## 2. Enabled menu, inspector, and store commands

| Feature / command | Implementation entry point | Required tests | Status |
|---|---|---|---|
| New document | `store.newDocument` | clears shapes, selection, history; creates visible active layer | FOUNDATION COVERED (context reset) |
| Open Vectorize JSON | import handler + `store.replaceDocument` | valid versioned/raw payload, invalid schema, selection/history reset | PARTIAL / TEST PENDING |
| Import SVG | `importSvgDocument` in `src/main.js` | supported primitives, malformed input, unsafe elements, skipped count | PARTIAL / TEST PENDING |
| Save JSON | File menu serialization | version wrapper, valid JSON, round-trip normalization | TEST PENDING |
| Export SVG | `exportSvg` in `src/main.js` | valid markup, shape geometry/style/gradient output, safe output | TEST PENDING |
| Export PNG | `exportPng` in `src/main.js` | raster dimensions, render completion, export errors | BROWSER TEST REQUIRED |
| Undo / Redo | `HistoryManager`, `store.undo/redo` | exact snapshots, stack bounds, redo invalidation, no-op behavior | EXISTING STORE TESTS; expand |
| Select all / Deselect | `store.selectAll/clearSelection` | visible objects only, hidden layer/object exclusion | TEST PENDING |
| Duplicate / Delete | `store.duplicateSelected/deleteSelected` | fresh IDs, offset, same layer/style, selection, history | EXISTING STORE TESTS; expand |
| Arrange front/back | `store.arrangeSelected` | relative order, per-layer ordering, undo/redo | EXISTING STORE TESTS; expand |
| Align / Distribute | `store.alignSelected/distributeSelected` | all six align modes, equal gaps, mixed sizes, fewer than 2/3 objects | EXISTING STORE TESTS; expand |
| Rotate / Reflect | `store.rotateSelectedBy/reflectSelected` | point geometry, bounds, fill/stroke preservation, undo/redo | EXISTING STORE TESTS; expand |
| Fill / Stroke / Opacity | `store.patchSelectedStyle` | each style field, null fill/stroke, multi-select, invalid values, history | FOUNDATION COVERED; expand |
| Gradient | `fillGradient` descriptors + SVG renderer defs | linear/radial stops, angle, opacity, export | EXISTING STORE TESTS; renderer tests pending |
| Layers | layer methods in `editorStore.js` | add/rename/activate/hide/delete, last-visible guard, drawing target | EXISTING STORE TESTS; expand |
| Assets | quick primitive creation handlers | object kind, default style, placement, selection | TEST PENDING |
| Cut / Copy / Paste | no clipboard command implemented | clipboard semantics, new IDs, offsets, layer/style, history | DISABLED / NOT IMPLEMENTED |
| Pathfinder | buttons disabled; no Boolean geometry engine | Boolean topology, area, holes, fill rule, export | DISABLED / NOT IMPLEMENTED |
| Divide / Trim / Merge / Crop / Outline | no operation implementation | operation-specific output regions, style and topology | DISABLED / NOT IMPLEMENTED |
| Type / Effects | no text/effect model | object model and rendering semantics first | DISABLED / NOT IMPLEMENTED |

## 3. Test inventory (Node 84/84 and original Playwright 5/5 verified by user; expanded suite pending)

- Existing suite: `src/store/editorStore.test.js` (store/document/history-focused).
- Foundation suite: `tests/foundation.test.js`.
- Geometry suite: `tests/unit/geometry.test.js` (boxes, distances, snapping, resize math, primitive bounds/translation/resizing).
- Hit-testing suite: `tests/unit/hit-testing.test.js` (primitive hit behavior, visibility, z-order, zoom tolerance, marquee, handles).
- Viewport suite: `tests/unit/viewport.test.js` (coordinate conversion, pan, anchored zoom, clamping, wheel factor).
- Editor workflow suite: `tests/integration/editor-workflows.test.js` (primitive creation, appearance, duplicate/align/distribute/arrange, layers, smooth, transform, delete, history).
- Toolbar interaction suite: `tests/integration/toolbar-interactions.test.js` (controller-level synthetic pointer/keyboard events for all currently active tool routes, selection gestures, preview calls, cancellation, pan/zoom, and history).
- Shared helpers: `tests/helpers/editorTestContext.js`, `shapeFactory.js`, `geometryAssertions.js`, `documentAssertions.js`, `svgAssertions.js`.
- Fixture: `tests/fixtures/basic-shapes.js`.
- Runner: Node built-in `node:test`, invoked by `npm test` / `pnpm test`.
- User ran `pnpm test` locally on 2026-11-30 and reported **44 tests, 44 passed, 0 failed** before the toolbar interaction suite was added. The controller-level suite was subsequently included in the user's reported 84/84 passing Node run.

## 4. Browser-only boundaries

The following behaviors still require a real DOM/browser test layer because they depend on browser event dispatch, SVG nodes, browser file APIs, canvas, or downloads:

- Native pointer capture/bubbling, pointer IDs, browser default behavior, and real DOM ghost/selection preview rendering.
- SVG renderer DOM reconciliation and gradient nodes.
- Browser SVG import/export and PNG canvas output.
- Screenshot/pixel regression.

Pure geometry, document validation, store mutations, selection, history, and viewport math should remain Node-testable without a browser. The user's later 84/84 Node run includes the controller suite. Playwright's original five browser scenarios were user-verified. The suite now additionally contains PNG raster validation and screenshot pixel assertions; these new scenarios await a fresh local run.

## 5. Audit findings

1. The document model currently supports only `rect`, `ellipse`, `line`, and polyline `path`; cubic/quadratic Bézier segments and compound subpaths are not represented.
2. The interaction controller implements the active tools listed above through pointer gesture modes; many Illustrator-inspired toolbar affordances have no active route and are disabled.
3. Pathfinder controls are explicitly disabled; Boolean operations do not exist yet. Tests for them must remain blocked until a real geometry contract and implementation are selected.
4. Cut/Copy/Paste are not implemented as editor clipboard workflows.
5. SVG import is a deliberately limited safe subset; SVG export is browser-side code in `main.js`; PNG export requires browser canvas.
6. The renderer is DOM-dependent (`document.createElementNS`), so it cannot be covered by pure Node tests without a DOM implementation. Keep that dependency out of the initial test foundation.
7. The store is a module singleton. Test contexts reset document/history and must run sequentially unless store construction is refactored to support independent instances.
8. Node `node:test` remains the foundation for pure-JS logic; Playwright + Chromium now covers browser-only interaction, SVG rendering, and file workflows.


## 6. Latest execution result — 2026-11-30 (updated)

- `pnpm test`: **84 passed / 84 total**, 0 failed, 0 cancelled, 0 skipped, 0 todo (user-reported local run).
- Coverage remains partial by design: Node controller behavior is verified. The original Playwright browser tests for DOM rendering, mouse/keyboard interactions, pointer-cancel cleanup, and SVG import/export passed **5/5** in the user's local run. PNG raster and pixel assertions have since been added and await local execution.
- Do not interpret the green Node suite as full Illustrator-tool coverage; use the per-tool statuses above as the source of truth.


## 7. Toolbar interaction suite — added 2026-11-30

- Added `tests/integration/toolbar-interactions.test.js` using the real `InteractionController`, real editor store/document, and a deterministic event-target/renderer spy harness. No dependency was added.
- Covered active tool routes: Selection, Magic Wand, Lasso, Pen, Pencil, Smooth, Rectangle, Rounded Rectangle, Ellipse, Polygon, Star, Line, Arc, Spiral, Rectangular Grid, Polar Grid, Paintbrush, Eyedropper, Eraser, Hand, and Zoom.
- Also covered move/resize/marquee, additive selection, Space-pan, wheel zoom, keyboard tool shortcuts, preview lifecycle, pointer cancellation, minimum-size rejection, and undo for transforms/smoothing.
- **Status: execution pending.** These tests are Node-level controller tests with synthetic events; they are not a substitute for browser DOM, renderer, or visual regression tests.


## 7. Toolbar interaction suite — added 2026-11-30

- Added `tests/integration/toolbar-interactions.test.js` using the real `InteractionController`, real editor store/document, and a deterministic event-target/renderer spy harness. No dependency was added.
- Covered active tool routes: Selection, Magic Wand, Lasso, Pen, Pencil, Smooth, Rectangle, Rounded Rectangle, Ellipse, Polygon, Star, Line, Arc, Spiral, Rectangular Grid, Polar Grid, Paintbrush, Eyedropper, Eraser, Hand, and Zoom.
- Also covered move/resize/marquee, additive selection, Space-pan, wheel zoom, keyboard tool shortcuts, preview lifecycle, pointer cancellation, minimum-size rejection, and undo for transforms/smoothing.
- **Status: execution pending.** These tests are Node-level controller tests with synthetic events; they are not a substitute for browser DOM, renderer, or visual regression tests.
\n\n## 8. Playwright browser coverage — added 2026-11-30\n\n| Browser scenario | Assertions | Status |\n|---|---|---|\n| App boot | Editor shell, canvas, enabled toolbar controls, initial object count | ADDED / EXECUTION PENDING |\n| Rectangle | Native mouse drag, visible ghost rectangle, committed geometry and count | ADDED / EXECUTION PENDING |\n| Selection and transform | Selection outline/handles, move geometry, Ctrl+Z/Ctrl+Y | ADDED / EXECUTION PENDING |\n| Ellipse and Line | Ellipse-specific and line-specific SVG ghost nodes; created shape kinds | ADDED / EXECUTION PENDING |\n| Pointer cancellation | Dispatch pointercancel during drawing; preview hidden and no object committed | ADDED / EXECUTION PENDING |\n| SVG import/export | Upload fixture SVG, inspect imported shapes, download export and inspect markup | ADDED / EXECUTION PENDING |\n| PNG export | Raster dimensions, browser canvas rendering and download | NOT COVERED |\n| Visual regression | Approved screenshots/pixel diffs across supported browsers | NOT COVERED |\n\nRunner: `pnpm test:browser` using `@playwright/test` and Chromium. Install browser once with `pnpm exec playwright install chromium`. The tests are committed but no local Playwright execution result has been reported yet.\n\n\nLatest Node result: user-reported `pnpm test` passed **84/84** on 2026-11-30, including the active toolbar controller tests.

## 9. Original browser execution verified — 2026-11-30

User-reported local command: `pnpm exec playwright test` — **5 passed, 0 failed**.

| Browser scenario | Verified result |
|---|---|
| App boot and toolbar | Editor shell, canvas and exact enabled tool controls verified |
| Rectangle workflow | Native drag, visible ghost, geometry, selection, move and undo/redo verified |
| Ellipse and Line | Geometry-specific SVG previews and created shape kinds verified |
| Pointer cancellation | Preview cleared and no artwork committed |
| SVG import/export | Two fixture shapes imported and downloaded SVG content validated |

PNG export and screenshot pixel assertions are now ADDED; expanded execution is pending. Golden screenshot baselines and cross-browser visual diffs remain NOT COVERED. This browser result does not change the status of unimplemented tools or Boolean/pathfinder operations.


## 10. PNG and pixel-level browser scenarios — added 2026-12-01

| Scenario | Assertions | Status |
|---|---|---|
| PNG export | PNG signature, IHDR dimensions, decoded red/green artwork pixels, transparent background | ADDED / EXECUTION PENDING |
| PNG encoding failure | Simulated `canvas.toBlob(null)` produces a user-visible failure dialog | ADDED / EXECUTION PENDING |
| Canvas screenshot pixels | Browser screenshot contains expected artwork colors and white artboard pixels | ADDED / EXECUTION PENDING |
| Golden screenshot baseline | Approved stored screenshot and pixel-diff threshold | NOT COVERED |
| Cross-browser visual regression | Compare Chromium, Firefox, and WebKit output | NOT COVERED |

The earlier 5/5 Playwright result verifies only the original five tests. Run `pnpm exec playwright test` after pulling the expanded suite before marking these scenarios verified.
