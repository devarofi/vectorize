# Vectorize — Tool Test Coverage Matrix

> Audit baseline: 2026-11-30 (last verified update: 2026-12-04)
> Branch: `main`
> Purpose: map each enabled user-facing tool/command to its implementation layer and required test coverage. This is an audit map, not a claim that every listed test already exists.

## Status legend

- **IMPLEMENTED / TEST PENDING** — tool is active; dedicated behavioral test still needs to be added.
- **PARTIAL / TEST PENDING** — only the stated subset is implemented.
- **DISABLED / NOT IMPLEMENTED** — UI affordance is disabled or the feature has no implementation.
- **FOUNDATION COVERED** — reusable test infrastructure or an initial scenario exists; full feature coverage is not implied.
- **PARTIALLY TESTED** — meaningful pure-logic/store behavior is covered, but gesture/browser or edge-case coverage remains.
- **CONTROLLER TEST VERIFIED (user-reported 84/84)** — controller-level synthetic event suite passed in the user's local Node run.
- **BROWSER TEST VERIFIED (user-reported 9/9 before interaction-feedback changes)** — Playwright + Chromium browser suite passed in the user's local run before the latest golden-baseline test was added.

## 1. Enabled toolbar tools

| UI tool | Active tool ID / interaction route | Current implementation | Required test target | Status |
|---|---|---|---|---|
| Direct Selection | `directSelect` | Selects path anchors; drag moves an anchor and its relative handles | path selection, anchor drag, multi-path switching, pointer cancel, undo/redo | IMPLEMENTED / TEST PENDING (browser scenario added) |
| Anchor Point | `anchor` | Creates mirrored Bézier handles from an anchor or moves an existing handle | handle creation, mirrored geometry, independent handle drag, cancel, undo/redo | IMPLEMENTED / TEST PENDING (browser scenario added) |
| Add Anchor Point | `addAnchor` | Inserts an anchor on the nearest path segment; cubic segments use De Casteljau subdivision | line/cubic insertion, exact curve preservation, tolerance, history | IMPLEMENTED / TEST PENDING (browser scenario added) |
| Delete Anchor Point | `deleteAnchor` | Removes the nearest anchor while preserving open/closed minimum point counts | nearest anchor, minimum counts, history, undo/redo | IMPLEMENTED / TEST PENDING (browser scenario added) |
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

Group Selection, Curvature, Path Eraser, Join, Anchor Point Convert, all Type tools, Flare, Blob Brush, Mesh, Gradient annotator, Live Paint, Scissors, Knife, Width, Shape Builder, Free Transform, dedicated Rotate/Reflect/Scale/Shear tools, warp/distortion family, Symbol tools, Graph tools, Slice tools, Measure, and Perspective tools are disabled or have no corresponding active tool route. Track them as **DISABLED / NOT IMPLEMENTED** until real behavior exists.

## 2. Enabled menu, inspector, and store commands

| Feature / command | Implementation entry point | Required tests | Status |
|---|---|---|---|
| New document | `store.newDocument` | clears shapes, selection, history; creates visible active layer | FOUNDATION COVERED (context reset) |
| Open Vectorize JSON | import handler + `store.replaceDocument` | valid versioned/raw payload, invalid schema, selection/history reset | PARTIAL / TEST PENDING |
| Import SVG | `importSvgDocument` in `src/main.js` | supported primitives, malformed input, unsafe elements, skipped count | PARTIAL / TEST PENDING |
| Save JSON | File menu serialization | version wrapper, valid JSON, round-trip normalization | TEST PENDING |
| Export SVG | `exportSvg` in `src/main.js` | valid markup, shape geometry/style/gradient output, safe output | TEST PENDING |
| Export PNG | `exportPng` in `src/main.js` | PNG signature/dimensions, decoded pixels, null-blob error | ADDED / EXECUTION PENDING (expanded Playwright suite) |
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
| Cut / Copy / Paste | `copySelected` / `cutSelected` / `pasteClipboard` in `src/store/editorStore.js`; Edit menu, Ctrl/Cmd+X/C/V, command palette | detached clipboard, fresh ids for nested trees, same layer/group (fallback to layer root), +12 px offset, one undo step per cut/paste, no-op without history on empty state | IMPLEMENTED / VERIFIED — `tests/integration/clipboard.test.js`, `tests/integration/scenarios.test.js`, `tests/browser/editor.spec.js` |
| Pathfinder | `store.pathfinderOp` → polygon clipper in `src/core/booleans.js` | Boolean topology, area, holes, fill rule, export | IMPLEMENTED / VERIFIED (`tests/unit/booleans.test.js`, `tests/integration/pathfinder-matrix.test.js`) |
| Divide / Trim / Merge / Crop / Outline | operation runners in `src/core/pathCommands.js` | operation-specific output regions, style and topology | IMPLEMENTED / VERIFIED (`tests/integration/pathfinder-ops.test.js`) |
| Type / Effects | no text/effect model | object model and rendering semantics first | DISABLED / NOT IMPLEMENTED |

## 3. Test inventory (Node 179/179 and Playwright 38/38 verified locally on 2026-12-01)

- Existing suite: `src/store/editorStore.test.js` (store/document/history-focused).
- Foundation suite: `tests/foundation.test.js`.
- Geometry suite: `tests/unit/geometry.test.js` (boxes, distances, snapping, resize math, primitive bounds/translation/resizing).
- Hit-testing suite: `tests/unit/hit-testing.test.js` (primitive hit behavior, visibility, z-order, zoom tolerance, marquee, handles).
- Viewport suite: `tests/unit/viewport.test.js` (coordinate conversion, pan, anchored zoom, clamping, wheel factor).
- Editor workflow suite: `tests/integration/editor-workflows.test.js` (primitive creation, appearance, duplicate/align/distribute/arrange, layers, smooth, transform, delete, history).
- Toolbar interaction suite: `tests/integration/toolbar-interactions.test.js` (controller-level synthetic pointer/keyboard events for all currently active tool routes, selection gestures, preview calls, cancellation, pan/zoom, and history).
- Boolean geometry suite: `tests/unit/booleans.test.js` (cubic flattening, Unite/Minus/Intersect/Exclude, even-odd holes, combineRings).
- SVG transform suite: `tests/unit/svg-transform.test.js` (transform-list parsing, matrix composition, axis-aligned vs rotated shape application).
- Advanced commands suite: `tests/integration/advanced-commands.test.js` (nine-point anchors, shear, Transform Each/Again, align targets, locks, isolation, moveShapeTo, Pathfinder, compound paths, clipping masks).
- Pathfinder matrix suite: `tests/integration/pathfinder-matrix.test.js` (coincident/disjoint/containment/touching/hole arrangements, operation style attribution, one-step undo and selection invariants).
- Pathfinder operations suite: `tests/integration/pathfinder-ops.test.js` (Divide/Trim/Merge/Crop/Outline results, key-object alignment, object renaming with undo).
- Clipboard suite: `tests/integration/clipboard.test.js` (copy/paste offset and ids, cut as one undo step, grouped/nested trees, deleted-source fallback, repeated pastes, empty-state rejection without history).
- Artwork scenario suite: `tests/integration/scenarios.test.js` (Boolean app icon, logo lockup copy/paste/align/duplicate, compound cutout export → release → undo, export fidelity for transforms/strokes/gradients/visibility, deterministic serialization).
- Region detection suite: `tests/unit/regions.test.js` (planar faces, holes, T-vertices, coincident shared edges, region keys).
- Shape Builder suite: `tests/integration/shape-builder.test.js` (region detection, queue/commit/erase/cancel, tool-switch commit with undo).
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

Pure geometry, document validation, store mutations, selection, history, and viewport math should remain Node-testable without a browser. The user's 84/84 Node run includes the controller suite. The Playwright browser suite was user-verified at 8/8, including PNG raster validation, simulated encoding failure, and screenshot pixel assertions. A ninth golden visual baseline comparison has since been added and awaits execution.

## 5. Audit findings

1. The document model currently supports only `rect`, `ellipse`, `line`, and polyline `path`; cubic/quadratic Bézier segments and compound subpaths are not represented.
2. The interaction controller implements the active tools listed above through pointer gesture modes; many Illustrator-inspired toolbar affordances have no active route and are disabled.
3. Pathfinder controls are explicitly disabled; Boolean operations do not exist yet. *(Superseded 2026-12-02: all nine operations are implemented and matrix-tested.)* Tests for them must remain blocked until a real geometry contract and implementation are selected.
4. Cut/Copy/Paste are not implemented as editor clipboard workflows. *(Superseded 2026-12-04: implemented and verified — see the clipboard section at the end.)*
5. SVG import is a deliberately limited safe subset; SVG export now lives in the pure module `src/core/svgExport.js` (imported by `main.js`); PNG export requires browser canvas.
6. The renderer is DOM-dependent (`document.createElementNS`), so it cannot be covered by pure Node tests without a DOM implementation. Keep that dependency out of the initial test foundation.
7. The store is a module singleton. Test contexts reset document/history and must run sequentially unless store construction is refactored to support independent instances.
8. Node `node:test` remains the foundation for pure-JS logic; Playwright + Chromium now covers browser-only interaction, SVG rendering, and file workflows.


## 6. Latest execution result — 2026-11-30 (updated)

- `pnpm test`: **84 passed / 84 total**, 0 failed, 0 cancelled, 0 skipped, 0 todo (user-reported local run).
- Coverage remains partial by design: Node controller behavior is verified. The expanded Playwright browser suite for DOM rendering, mouse/keyboard interactions, pointer-cancel cleanup, SVG import/export, PNG raster output, encoding failure, and screenshot pixel assertions passed **8/8** in the user's local run on 2026-12-01.
- Do not interpret the green Node suite as full Illustrator-tool coverage; use the per-tool statuses above as the source of truth.


## 7. Toolbar interaction suite — added 2026-11-30

- Added `tests/integration/toolbar-interactions.test.js` using the real `InteractionController`, real editor store/document, and a deterministic event-target/renderer spy harness. No dependency was added.
- Covered active tool routes: Selection, Magic Wand, Lasso, Pen, Pencil, Smooth, Rectangle, Rounded Rectangle, Ellipse, Polygon, Star, Line, Arc, Spiral, Rectangular Grid, Polar Grid, Paintbrush, Eyedropper, Eraser, Hand, and Zoom.
- Also covered move/resize/marquee, additive selection, Space-pan, wheel zoom, keyboard tool shortcuts, preview lifecycle, pointer cancellation, minimum-size rejection, and undo for transforms/smoothing.
- **Status: controller tests verified.** User-reported Node run passed 84/84, including the synthetic InteractionController suite. These tests do not substitute for browser DOM, renderer, or visual regression tests.

## 9. Original browser execution verified — 2026-11-30

User-reported local command: `pnpm test:browser` — **5 passed, 0 failed**.

| Browser scenario | Verified result |
|---|---|
| App boot and toolbar | Editor shell, canvas and exact enabled tool controls verified |
| Rectangle workflow | Native drag, visible ghost, geometry, selection, move and undo/redo verified |
| Ellipse and Line | Geometry-specific SVG previews and created shape kinds verified |
| Pointer cancellation | Preview cleared and no artwork committed |
| SVG import/export | Two fixture shapes imported and downloaded SVG content validated |

PNG export and screenshot pixel assertions are VERIFIED. An SVG-backed golden visual baseline (artboard-only comparison; workspace CSS backdrop excluded) is now ADDED / EXECUTION PENDING; cross-browser visual diffs remain NOT COVERED. This browser result does not change the status of unimplemented tools or Boolean/pathfinder operations.


## 10. PNG and pixel-level browser scenarios — added 2026-12-01

| Scenario | Assertions | Status |
|---|---|---|
| PNG export | PNG signature, IHDR dimensions, decoded red/green artwork pixels, transparent background | VERIFIED / PASS (user-reported) |
| PNG encoding failure | Simulated `canvas.toBlob(null)` produces a user-visible failure dialog | VERIFIED / PASS (user-reported) |
| Canvas screenshot pixels | Browser screenshot contains expected artwork colors and white artboard pixels | VERIFIED / PASS (user-reported) |
| Golden visual baseline | Independent SVG reference rasterized against a browser screenshot; channel tolerance 10, max 0.2% differing pixels | ADDED / EXECUTION PENDING |
| Cross-browser visual regression | Compare Chromium, Firefox, and WebKit output | NOT COVERED |

User-reported local command on 2026-12-01: `pnpm test:browser` — **8 passed, 0 failed**, before the ninth golden-baseline test was added. Run `pnpm test:browser` to verify the current nine-test suite. The golden visual comparison is ADDED / EXECUTION PENDING; cross-browser visual regression remains NOT COVERED.


## 11. Expanded browser suite execution verified — 2026-12-01

User-reported local command: `pnpm test:browser` — **8 passed, 0 failed**. This verifies the three added scenarios for PNG raster export and pixel content, PNG encoding failure handling, and rendered-canvas screenshot pixels, in addition to the original five browser workflows. The SVG-backed golden visual baseline has been added and awaits execution; cross-browser comparisons remain future work.


## 12. Golden visual baseline — added 2026-12-01

- Reference: `tests/visual/baselines/imported-artwork.svg` (independent artboard + shape reference).
- Test: capture the real `#editor-canvas` SVG in Chromium, apply the live viewport transforms to the approved reference, rasterize both at identical output dimensions, and compare pixel channels.
- Environment: Chromium viewport 1440 × 1000, device scale factor 1.
- Tolerance: per-channel delta up to 10; no more than 0.2% differing pixels. On failure, actual and expected PNGs are attached.
- **Status: ADDED / EXECUTION PENDING.** The previous 8/8 user-reported run predates this ninth test.


## 13. Shared interaction feedback and profile coverage

| Concern | Shared owner | Contract |
|---|---|---|
| Per-tool UX policy | `src/engine/toolProfiles.js` | Gesture, preview mode, realtime flag, anchor/handle strategy, guides, dimensions, snapping, commit and active/planned status |
| Preview routing | `src/engine/interactionFeedback.js` | Geometry, line, path, marquee, anchor, guide and brush feedback |
| Overlay drawing | `src/engine/renderer.js` | SVG screen-space overlays; never creates document shapes |
| Gesture and history | `src/engine/interactions.js` + store | Pointer lifecycle; preview during movement; one document commit at gesture completion |
| Overlay styling | `src/styles.css` | Consistent anchor, handle, guide and brush cursor appearance |

New unit suites:
- `tests/unit/tool-profiles.test.js`: active tool coverage, preview/commit policy, path anchors and planned-tool discoverability.
- `tests/unit/interaction-feedback.test.js`: preview routing, optional overlays, cursor adapter and cleanup lifecycle.

Profile availability is deliberately separate from implementation status. A planned Direct Selection, Gradient or Artboard profile documents its future interaction contract only; its toolbar entry remains disabled until the actual document operation is implemented and tested.

Latest browser verification reported by the user: **9 passed, 0 failed** on 2026-12-01. This run predates the shared feedback/profile implementation in this change and must not be treated as verification of these new changes.


## 14. Interaction feedback implementation — 2026-12-01

| Active tool(s) | Preview / feedback policy | Commit boundary |
|---|---|---|
| Selection | Bounding box + eight resize handles + rotation grip; realtime move/resize/rotate previews | One commit on pointer-up |
| Rectangle, rounded rectangle, ellipse | Geometry ghost + live dimensions; grid snapping | One commit on pointer-up |
| Line | Line-specific ghost + live dimensions | One commit on pointer-up |
| Polygon, Star | Shape-specific closed path ghost + dimensions | One commit on pointer-up |
| Arc, Spiral | Shape-specific open path ghost + dimensions | One commit on pointer-up |
| Rectangular / Polar Grid | Full grid path ghost + dimensions | One grouped commit on pointer-up |
| Pen | Live path and anchor dots; grid snapping | Enter, double-click or close-to-first |
| Pencil / Paintbrush | Live sampled stroke; brush footprint for brush | One path commit on pointer-up |
| Lasso | Live freeform path | Selection on pointer-up |
| Magic Wand / Eyedropper / Smooth / Eraser | No creation ghost; click feedback/action only | Immediate |

The shared registry additionally defines intended profiles for planned Direct Selection, Bézier anchor editing, Gradient, transform/deformation, text, artboard, symbol, graph and utility tools. Their status remains DISABLED / NOT IMPLEMENTED until the actual document model and operations exist.

New tests added:
- Node unit tests for active/planned tool profiles and shared feedback behavior.
- Selection rotation gesture tests for 15-degree snapping, non-mutating preview, one-step undo/redo and pointer cancellation.
- Browser test for the visible rotation grip, direct rotation and undo.
- An integration test for Escape cancelling an active transform without changing geometry/history.
- A browser test for polygon/star/arc/grid path ghosts and realtime dimension labels.

**Execution status:** prior to these changes, the user reported 9/9 browser tests passing. The new browser test and new Node suites have not yet been run locally; run `pnpm test` and `pnpm test:browser` after pulling the latest `main`.


### Selection rotation handle — 2026-12-01

- Rotation grip is offset 28 screen pixels above the selection bounds and its hit target remains zoom-invariant.
- Realtime preview rotates all selected SVG nodes around the aggregate selection center; the document remains unchanged until pointer-up.
- Shift snaps the total gesture angle to 45° increments (changed from 15° by the Shift modifier release). Pointer cancellation discards the preview.
- Unit/integration and browser regression tests are present and verified green on 2026-12-01.


### Shift modifier gestures — 2026-12-02

All Shift behavior shares one pure helper module (`src/core/constraints.js`) so the realtime preview and the committed geometry can never disagree. See [Shift Modifier implementation plan](../architecture/05-SHIFT-MODIFIER-PLAN.md).

| Gesture | Shift behavior | Evidence |
|---|---|---|
| Rotate a selection (rotation grip) | Gesture angle snaps to the nearest 45°; ties go away from zero; preview angle equals the committed angle | `tests/unit/constraints.test.js`; browser *Shift rotation snaps to 45 degree steps in the preview and the committed geometry* |
| Rectangle / rounded rectangle | Drag becomes a square in every quadrant | browser *Shift draws a square rectangle, a circular ellipse and a 45 degree line* |
| Ellipse | Drag becomes a circle | same browser test |
| Line | Direction snaps to the nearest 45° from the start point, length preserved | same browser test |
| Move selection | Displacement from the pointer-down origin snaps to the nearest 45° with its length preserved; toggling Shift mid-drag re-derives the delta. A Shift-drag starting on an already selected object moves it instead of deselecting, because the toggle only resolves on pointer-up | browser *Shift move keeps the drag length on the nearest 45 degree direction* and *Shift-drag constrains a selected object and Shift-click still toggles the selection* |
| Bézier handle drag | Handle direction snaps to 45° with its length preserved; Alt still mirrors the snapped handle | browser *Shift constrains a Bezier handle direction while keeping its length* |
| Click / marquee | Adds to the selection instead of replacing it | group/ungroup and contextual-taskbar browser tests |
| Arrow keys | Nudges 10 document units instead of 1 | keyboard nudge path; documented in the Help ▸ Keyboard shortcuts dialog |
| Transform-handle resize | Keeps the aspect ratio (Vectorize's chosen behavior, unchanged) | resize gesture tests |

Explicitly not covered: Shift-clicking a color swatch to target stroke, configurable increments, and Shift constraints for tools that have no defined rule. Those remain deferred in the plan document.



## 5. P0/P1 hierarchy and path-editing coverage — 2026-12-01

| Feature | Unit coverage | Integration coverage | Browser coverage | Current verification |
|---|---|---|---|---|
| Nested group document model | recursive lookup, visibility, schema and duplicate IDs | nested group transforms and validity | SVG group rendering and Layers tree | Added; P0/P1 slice user-verified 2026-12-01 (119 Node / 14 browser) |
| Group/Ungroup | hierarchy primitives | sibling order, nesting, undo/redo | Object menu group/ungroup flow | Added; P0/P1 slice user-verified 2026-12-01 (119 Node / 14 browser) |
| Group transforms and object commands | bounds and recursive operations | move/resize, duplicate, arrange, history | group SVG nodes | Added; P0/P1 slice user-verified 2026-12-01 (119 Node / 14 browser) |
| Bézier handles | handle math, De Casteljau insertion | edit preview, commit, undo/redo, transforms | anchor/handle drag | Added; P0/P1 slice user-verified 2026-12-01 (119 Node / 14 browser) |
| Curved path rendering and hit-testing | cubic path hit tests | document handle persistence | SVG cubic import/export round-trip | Added; P0/P1 slice user-verified 2026-12-01 (119 Node / 14 browser) |
| Add/Delete Anchor tools | insertion/removal helper tests | store commands/history | browser tool gestures | Added; P0/P1 slice user-verified 2026-12-01 (119 Node / 14 browser) |

The P0/P1 integration slice was user-verified on 2026-12-01: `pnpm test` reported 119 passed / 0 failed and `pnpm test:browser` reported 14 passed / 0 failed. This result applies to the test set present at that time; it does not verify later P2 additions or mark every remaining P0/P1 roadmap item complete.


## Regression follow-up — user-reported P0/P1 test failures (2026-12-01)

Fixes committed:
- Direct Selection (`directSelect`) is now declared `active` in the interaction profile catalog; the existing profile test enforces this.
- SVG renderer now passes the selected-ID set through recursive group rendering. Nested group descendants no longer reference an undefined selection variable; this restores nested `<g data-id>` rendering.
- Bézier pointer-move now updates preview only. The final anchor/handle geometry is committed once on pointer-up, preventing one history entry per pointer-move event and restoring predictable undo/redo.
- Browser regression coverage now verifies two-step Bézier undo/redo and nested SVG group parent-child structure on import and round-trip.

**Verification status:** user reported the regression-fixed P0/P1 test set green on 2026-12-01: 119 Node tests and 14 browser tests passed. The later P2 flyout/taskbar tests were executed locally in the latest-main run on 2026-12-01: `pnpm test` = 129 passed / 0 failed, `pnpm test:browser` = 24 passed / 0 failed.

The advanced object-model and productivity slice (Boolean Pathfinder, compound paths, clipping masks, locks, isolation, Transform Each/Again/shear/nine-point anchors, SVG group transforms, command palette, gradient stops, swatches, layer drag reorder) was executed locally on 2026-12-01 against the latest `main`: `pnpm test` = **152 passed / 0 failed**, `pnpm test:browser` = **32 passed / 0 failed** (editor 16, toolbar 8, productivity 4, object-model 4). This supersedes the earlier counts for current coverage.

The advanced Pathfinder and key-object slice (Divide/Trim/Merge/Crop/Outline, key-object alignment, object renaming) was executed locally on 2026-12-01 against the latest `main`: `pnpm test` = **166 passed / 0 failed**, `pnpm test:browser` = **36 passed / 0 failed** (editor 16, toolbar 8, productivity 4, object-model 8). Six consecutive full-suite browser runs passed 36/36 after the eight-tool drag matrix test received a 90 s timeout (it repeatedly hit the 30 s default under parallel workers).

The Shape Builder slice (planar region detection, region hover/queue highlighting, merge/erase gestures) was executed locally on 2026-12-01 against the latest `main`: `pnpm test` = **179 passed / 0 failed**, `pnpm test:browser` = **38 passed / 0 failed** (editor 16, toolbar 8, productivity 4, object-model 10), two consecutive clean browser runs. These numbers supersede all earlier counts.

The Boolean/Pathfinder arrangement matrix was executed locally on 2026-12-02 against this checkout: `pnpm test` = **212 passed / 0 failed** (includes the 9 new arrangement/style/history tests in `tests/integration/pathfinder-matrix.test.js`), `pnpm test:browser` = **41 passed / 0 failed** on two consecutive full runs (30.0 s and 29.1 s), including the SVG-backed golden visual baseline and PNG/pixel assertions. Two defects were fixed in this increment: coincident Unite/Intersect produced a compound with duplicate identical rings (which rendered empty under the even-odd export fill rule), and Minus Front adopted the consumed front operand's style instead of keeping the back artwork's appearance. Operation semantics are specified in `docs/testing/TOOL-TESTING-PLAN.md` §6.1. These numbers supersede all earlier counts.


## 3. P2 toolbar and contextual workflow coverage

| UI workflow | Implementation | Required browser coverage | Status |
|---|---|---|---|
| Selection flyout | `src/main.js` + `src/engine/toolCatalog.js` | open/close, active item, Arrow navigation, Home/End, Escape, focus restoration | VERIFIED 2026-12-01 |
| Path flyout | `src/main.js` + `src/engine/toolCatalog.js` | enabled path tools, active state and remembered subtool | VERIFIED 2026-12-01 |
| Shape flyout | `src/main.js` + `src/engine/toolCatalog.js` | shape tool selection and menu dismissal | VERIFIED 2026-12-01 |
| Paint flyout | `src/main.js` + `src/engine/toolCatalog.js` | brush/eyedropper selection and active state | VERIFIED 2026-12-01 |
| Navigation flyout | `src/main.js` + `src/engine/toolCatalog.js` | hand/zoom selection and keyboard operation | VERIFIED 2026-12-01 |
| Planned-tool flyouts (Type, Transform, Symbol & graph) | disabled menu entries with explanations | organized disabled entries, no rail clutter | VERIFIED 2026-12-01 |
| Remembered subtool | session-scoped tool memory (`sessionStorage`) | family button rebinding, persistence across reload | VERIFIED 2026-12-01 |
| Flyout placement and dismissal | viewport-clamped positioning | narrow viewport clamping, touch tap open/dismiss, long-press | VERIFIED 2026-12-01 |
| Contextual taskbar | `src/engine/contextualActions.js` + `updatePanels()` | empty selection, single/mixed/group selection, smooth path gating, duplicate, arrange, delete | VERIFIED 2026-12-01 |
| Taskbar shortcuts and focus order | `src/engine/interactions.js` + stable DOM rendering | Ctrl/Cmd+D duplicate, arrange shortcuts, Tab order, Enter activation | VERIFIED 2026-12-01 |

**Boundary:** enabled alternatives and planned tools are fully consolidated into per-family flyouts with one current-tool button per family. Planned tools appear as disabled flyout entries with “not implemented yet” explanations. Remaining P3+ scope (Boolean pathfinder, text, symbols) stays out of this phase.

## Scene driver tool — 2026-12-02

`tools/draw-rabbit.mjs` draws a full composite artwork through the real editor UI (tool hotkeys, pointer drags, panel controls, Shape Builder, Pathfinder, eyedropper, eraser, gradient editor, layers rename, Command-Palette export) and exports PNG/SVG. Run headed to watch it live, or `SCENE_HEADLESS=1`. It is the reference "draw with Vectorize" walkthrough and the end-to-end scene regression. The `window.vectorizeEditor` hook (`{ store, exportSvg, runCommand }`) exposes the editor for scripts and automation.

Verified 2026-12-02: `pnpm test` = 179 passed / 0 failed; `pnpm test:browser` = 38 passed / 0 failed.

Bugs fixed during scene usage: the Minus Front panel command silently no-op'd (`pathfinderOp('minus')` vs the `'minus-front'` key — alias added and the call corrected, unknown ops now report instead of doing nothing); Ctrl/Cmd+click on an unselected object replaced the selection instead of adding to it (now additive, matching the documented key-object convention); the renderer no longer keeps stale paint slots for reordered objects (scene DOM is re-synced to document order every render).

Known issue (documented from real reproduction): a document-order mutation queued behind panel update steps can land after a Command-Palette export, so a PNG/SVG exported immediately before that settle keeps stale z-order (e.g. an object painted above it earlier). The canvas render and object order dumps (`tools/draw-rabbit.mjs` prints DOC/DOM order) pinpoint the divergence; re-exporting after the settle yields the WYSIWYG result.

## Group / Ungroup after Pathfinder — 2026-12-02

Verified for the silhouette workflow (`tests/integration/group-after-pathfinder.test.js`, 3 tests): Unite merges shapes into one compound; the compound groups with detail shapes into one selectable silhouette that moves as a unit; Ungroup restores every piece in original stacking order with the compound independently selectable; Pathfinder also runs on members *inside* a group and the resulting compound lives in the group and survives Ungroup. Boolean operands spanning a group boundary are refused safely (status message, document untouched) — ungroup first or keep operands in one parent.

Verified 2026-12-02: `pnpm test` = 182 passed / 0 failed.

## Type tool + rabbit logo scene — 2026-12-02

Type Tool (`T`, single-line) is implemented: click the canvas to set content (prompt dialog), then edit content/family/size/weight/tracking/anchor in the live Character & Paragraph panel. Text is a first-class shape (`kind: 'text'`) — selectable, moveable, groupable, styleable, aligned, undoable, hit-tested, and exported as `<text>` in SVG/PNG. Area Type, Type on a Path, Vertical Type and Touch Type remain `planned`.

`tools/draw-rabbit-logo.mjs` composes the reference "RABBIT LOGO" artwork through the real UI (Ellipse ×9 → Transform rotation → Pathfinder Unite → white seam details → Type headline + slogan → Align center-x → Group + Layers rename → Command-Palette PNG/SVG export). Verified end-to-end; exported PNG reads identically to the canvas render.

Bugs fixed during this build: `applyBoxToShape` text scaling used an undefined `round` helper (would throw at runtime), and the document validator's shape-kind allow-list rejected text nodes.

Verified 2026-12-02: `pnpm test` = 187 passed / 0 failed; `pnpm test:browser` = 39 passed / 0 failed (editor 16, toolbar 8, productivity 4, object-model 10, type-tool 1).

## Live corner lever + pen close — 2026-12-02

Anchor editing now matches modern Illustrator workflows (verified `pnpm test` = 193/0 failed, `pnpm test:browser` = 40/0 failed):

- **Add Anchor Point Tool (+)** — click a path edge to insert an anchor, then drag it. Already implemented; regression-covered.
- **Anchor Point Tool (Shift+C)** — click-drag a corner vertex to pull out mirrored Bézier direction handles and shape the curve. Already implemented; regression-covered.
- **Direct Selection Tool (A)** — move anchors and handles precisely. Now with a **live-corner lever**: hover a corner vertex and a knob appears on the interior bisector; pulling the knob fillets that one corner (radius = pull distance, one undoable step, clamped to 45% of each adjacent segment). `filletAnchor`/`cornerWidgetGeometry` in `pathEditing.js`, `setPathAnchorRadius` in the store, knob overlay in the renderer.
- **Pen close fix**: clicking the first anchor again now commits a genuinely *closed* path (no duplicated vertex), so hand-drawn polygons can join Pathfinder/Shape Builder Boolean operations — this is what made the rabbit-logo tail merge possible (`tools/draw-rabbit-logo.mjs`, ears built by circle→circle Intersect lenses, silhouette united from overlapping circles).

## Logo-workflow path commands + Curvature Tool — 2026-12-02

Riset tools standar pembuatan logo di Illustrator menghasilkan empat gap prioritas yang kini terimplementasi (verified `pnpm test` = 199/0 failed, `pnpm test:browser` = 41/0 failed):

- **Curvature Tool (⌁, Path family flyout)** — dengan satu path terpilih, drag anchor memunculkan handle Bézier mirror secara realtime (ghost via `previewPathEdit`, satu undo `commitPathEdit`). Profiller kinetik sudah tersedia sebelumnya; interaksi & katalog kini `ready`.
- **Join (Ctrl+J / Command Palette)** — 2+ path terbuka digabung di pasangan endpoint terdekat (`joinPaths`, vertex duplikat dibuang); satu path terbuka ≥3 titik ditutup. Tool *drag-across-ends* versi AI masih `planned` (command-nya sudah ada).
- **Offset Path (Command Palette, prompt jarak)** — salinan paralel terluar/dalam via bisector offset wind-aware (`offsetRing`); hasil dipilih otomatis, satu langkah undo.
- **Outline Stroke (Command Palette)** — stroke terbuka → shape tertutup terisi warna stroke (`strokeOutline` + flatten Bézier `flattenPathPoints` sebelum offset agar lekukan tak tersimpul/bowtie).

Bug terkait pen yang diperbaiki bersamaan: klik anchor pertama kini menutup path sungguhan (Boolean-ready, tanpa duplikasi vertex — regresi terkunci), double-click menyelesaikan path terbuka (listener `dblclick` lama selalu membatasi akhiran *cancel*), dan titik terminal duplikat dibuang otomatis.

Driver `tools/draw-rabbit-logo.mjs` memakai alur baru: arc dada digambar Pen (Enter menyelesaikan path terbuka) lalu ditekuk dengan Curvature dan diberi stroke putih — menghasilkan celah dada organik seperti referensi.

## Clipboard workflow + Node-testable SVG export — 2026-12-04

Verified locally: `npm test` = **222 passed / 0 failed**; `npm run test:browser` = **42 passed / 0 failed** (29.9 s).

| Workflow | Implementation route | Guarantees asserted | Tests | Status |
| --- | --- | --- | --- | --- |
| Cut | `cutSelected` (`src/store/editorStore.js`), Edit menu, Ctrl/Cmd+X, palette | copy + delete in one undo step; clipboard survives; empty selection is rejected without a history step | clipboard.test.js, editor.spec.js | IMPLEMENTED / VERIFIED |
| Copy | `copySelected` | detached clones with owning layer/ancestor chain; no document mutation; no history entry; appearance preserved | clipboard.test.js | IMPLEMENTED / VERIFIED |
| Paste | `pasteClipboard` | fresh ids for nested trees; restores into the original group or layer root; +12 px offset like Duplicate; selects results; one undo step; repeatable | clipboard.test.js, scenarios.test.js, editor.spec.js | IMPLEMENTED / VERIFIED |
| SVG export | `src/core/svgExport.js` + `src/utils/html.js` (pure, no DOM) | app and Node tests serialize identical markup; hidden nodes omitted; deterministic output; gradient defs and even-odd compounds preserved | scenarios.test.js | IMPLEMENTED / VERIFIED |

Implementation notes:

- The clipboard holds plain detached clones, so it is unaffected by later edits, undo or deletion of the source objects.
- Paste falls back to the topmost visible layer when the recorded parent group no longer exists.
- `createEditorTestContext()` clears the module clipboard between tests; a stale clipboard previously made an empty-state assertion pass incorrectly.
- In-app check (built-in preview browser, 2026-12-04): Rectangle tool drag → Ctrl+C/V/X, Edit ▸ Cut/Paste and Ctrl+Z all produced the expected object counts, offsets and status text, with Cut/Copy/Paste enabled in the Edit menu.