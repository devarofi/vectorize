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

## 1. Enabled toolbar tools

| UI tool | Active tool ID / interaction route | Current implementation | Required test target | Status |
|---|---|---|---|---|
| Selection | `select` | `InteractionController`: hit test, click select, move, resize, marquee | click, additive toggle, deselect, topmost hit, move, resize, cancel, history | PARTIALLY TESTED (hit-test/store; gestures pending) |
| Magic Wand | `magicWand` | Interaction controller matches fill, stroke, stroke width, opacity | exact match, partial mismatch, hidden layer, no hit, additive selection | IMPLEMENTED / TEST PENDING |
| Lasso | `lasso` | Interaction controller selects visible objects whose centers fall in polygon | inside/outside, boundary, open/short lasso, additive mode | IMPLEMENTED / TEST PENDING |
| Pen | `pen` | Click-to-add polyline points; Enter/double-click/close-to-first finishes | anchor order, finish, close, Escape cancel, minimum points | PARTIAL / TEST PENDING |
| Pencil | `pencil` | Freehand pointer samples create open path | sample filtering, minimum points, style, cancel, document validity | IMPLEMENTED / TEST PENDING |
| Smooth | `smooth` | Store Chaikin pass on selected polyline paths | endpoints, point count, open/closed paths, unsupported selections, undo/redo | PARTIALLY TESTED (store workflow) |
| Rectangle | `rect` | Drag creates normalized rectangle | normal/reverse drag, exact dimensions, minimum-size rejection, history | IMPLEMENTED / TEST PENDING |
| Rounded Rectangle | `roundRect` | Rectangle with default proportional corner radius | bounds, radius, style, drag direction | PARTIAL / TEST PENDING |
| Ellipse | `ellipse` | Drag creates ellipse from bounding box | center/radii, circle constraint behavior, reverse drag, degenerate input | IMPLEMENTED / TEST PENDING |
| Polygon | `polygon` | Six-sided closed polyline path | vertex count, bounds, closed geometry, deterministic orientation | PARTIAL / TEST PENDING |
| Star | `star` | Five-point star represented as closed polyline path | ten alternating vertices, inner/outer radii, closure | PARTIAL / TEST PENDING |
| Line | `line` | Drag creates two-point line | endpoints, reverse direction, minimum length, stroke-only appearance | IMPLEMENTED / TEST PENDING |
| Arc | `arc` | 33-point sampled semicircle path | sample count, endpoints, bounds, open path | PARTIAL / TEST PENDING |
| Spiral | `spiral` | 97-point sampled three-turn path | point count, start/end, monotonic radial progression, bounds | PARTIAL / TEST PENDING |
| Rectangular Grid | `rectGrid` | One gesture creates 10 line objects (five vertical + five horizontal) | exact count, shared bounds, single history transaction | IMPLEMENTED / TEST PENDING |
| Polar Grid | `polarGrid` | One gesture creates four ellipse rings + 12 radial lines | exact count, ring bounds, radial endpoints, single history transaction | IMPLEMENTED / TEST PENDING |
| Paintbrush | `brush` | Freehand path with fixed 5-unit stroke width | point sampling, width, stroke, cancellation | PARTIAL / TEST PENDING |
| Eyedropper | `eyedropper` | Samples fill/stroke and other style fields from hit object | source selection, style copy, no hit, target multi-selection | IMPLEMENTED / TEST PENDING |
| Eraser | `eraser` | Deletes the hit object; not segment erasing | topmost hit, delete selection, no hit, undo/redo | PARTIAL / TEST PENDING |
| Hand | `hand` | Pointer drag pans viewport | pan delta, world/screen mapping, pointer cancel | PARTIALLY TESTED (viewport math; pointer gesture pending) |
| Zoom | `zoom` | Click zoom-in; Shift-click zoom-out | anchor preservation, zoom bounds, reverse zoom | PARTIALLY TESTED (viewport math; pointer gesture pending) |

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

## 3. Test inventory (Node runtime verified locally — user-reported 2026-11-30)

- Existing suite: `src/store/editorStore.test.js` (store/document/history-focused).
- Foundation suite: `tests/foundation.test.js`.
- Geometry suite: `tests/unit/geometry.test.js` (boxes, distances, snapping, resize math, primitive bounds/translation/resizing).
- Hit-testing suite: `tests/unit/hit-testing.test.js` (primitive hit behavior, visibility, z-order, zoom tolerance, marquee, handles).
- Viewport suite: `tests/unit/viewport.test.js` (coordinate conversion, pan, anchored zoom, clamping, wheel factor).
- Editor workflow suite: `tests/integration/editor-workflows.test.js` (primitive creation, appearance, duplicate/align/distribute/arrange, layers, smooth, transform, delete, history).
- Shared helpers: `tests/helpers/editorTestContext.js`, `shapeFactory.js`, `geometryAssertions.js`, `documentAssertions.js`, `svgAssertions.js`.
- Fixture: `tests/fixtures/basic-shapes.js`.
- Runner: Node built-in `node:test`, invoked by `npm test` / `pnpm test`.
- User ran `pnpm test` locally on 2026-11-30 and reported **44 tests, 44 passed, 0 failed** after the integration assertion corrections. This verifies the listed Node suites at the time of that run; browser-only behaviors below remain untested.

## 4. Browser-only boundaries

The following behaviors require a DOM/browser test layer because they depend on actual pointer events, SVG nodes, browser file APIs, canvas, or downloads:

- Tool gesture routing and ghost previews.
- Pointer cancellation and keyboard shortcuts.
- SVG renderer DOM reconciliation and gradient nodes.
- Browser SVG import/export and PNG canvas output.
- Screenshot/pixel regression.

Pure geometry, document validation, store mutations, selection, history, and viewport math should remain Node-testable without a browser. The 44/44 Node run covers these pure/store layers, but does not yet simulate the interaction controller's DOM pointer/keyboard gestures.

## 5. Audit findings

1. The document model currently supports only `rect`, `ellipse`, `line`, and polyline `path`; cubic/quadratic Bézier segments and compound subpaths are not represented.
2. The interaction controller implements the active tools listed above through pointer gesture modes; many Illustrator-inspired toolbar affordances have no active route and are disabled.
3. Pathfinder controls are explicitly disabled; Boolean operations do not exist yet. Tests for them must remain blocked until a real geometry contract and implementation are selected.
4. Cut/Copy/Paste are not implemented as editor clipboard workflows.
5. SVG import is a deliberately limited safe subset; SVG export is browser-side code in `main.js`; PNG export requires browser canvas.
6. The renderer is DOM-dependent (`document.createElementNS`), so it cannot be covered by pure Node tests without a DOM implementation. Keep that dependency out of the initial test foundation.
7. The store is a module singleton. Test contexts reset document/history and must run sequentially unless store construction is refactored to support independent instances.
8. Existing `node:test` is sufficient for current pure-JS foundation; no test framework or browser automation dependency is added in this phase.


## 6. Latest execution result — 2026-11-30

- `pnpm test`: **44 passed / 44 total**, 0 failed, 0 cancelled, 0 skipped, 0 todo (user-reported local run).
- Coverage remains partial by design: enabled toolbar gesture behavior, DOM renderer, browser import/export, PNG canvas output, and visual regression still require browser-level tests.
- Do not interpret the green Node suite as full Illustrator-tool coverage; use the per-tool statuses above as the source of truth.
