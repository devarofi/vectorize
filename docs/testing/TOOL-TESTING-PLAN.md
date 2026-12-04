# Vectorize — Automated Tool Testing Plan

> Status: **Phases 0–6 complete and locally verified on 2026-12-04 (`npm test`: 222 passed / 0 failed; `npm run test:browser`: 42 passed / 0 failed). The clipboard workflow (Cut/Copy/Paste) is implemented and covered at Node and browser level, Phase 3 realistic artwork and export scenarios are in place, and the SVG exporter is now a pure, Node-testable module. Phase 6's release gate is met; cross-browser visual diffs remain explicitly out of scope.**
> Scope: a dedicated, repeatable test system for verifying individual tools, combinations of tools, geometry results, rendered output, and end-to-end editing workflows.
> Guiding principle: tests must verify the resulting document and artwork, not merely that a command was invoked without throwing.

## 1. Goals

Build a test foundation that makes regressions visible as Vectorize grows. The system must:

- Verify every implemented tool in isolation.
- Verify interactions between tools and commands (for example create → select → fill → transform → export).
- Verify geometric correctness for vector operations, including Boolean operations.
- Verify undo/redo, selection, layer membership, ordering, and document invariants.
- Verify SVG/PNG output and catch visual regressions.
- Provide reproducible scenarios with explicit inputs and expected outcomes.
- Distinguish **PASS**, **FAIL**, **BLOCKED**, and **NOT IMPLEMENTED**. A missing feature or missing test must never be reported as passing.

## 2. Testing principles

1. **Assert outcomes, not implementation details.** Prefer document state, geometry, exported SVG, and rendered pixels over private function call counts.
2. **Use deterministic fixtures.** Fixed coordinates, dimensions, colors, IDs where practical, and no random/time-dependent inputs.
3. **Test both normal and adversarial geometry.** Include overlap, containment, touching edges, disjoint objects, negative coordinates, zero/near-zero dimensions, open paths, self-intersections, and multiple selected objects as applicable.
4. **Test history.** Mutating commands should be checked for one coherent undo step and correct redo behavior.
5. **Test serialization boundaries.** Validate imported/exported documents and ensure unsupported or unsafe input is rejected or handled explicitly.
6. **Separate layers of testing.** Pure geometry/store tests should not require a browser; DOM/render and interaction tests may use a browser.
7. **No false green.** A skipped, unsupported, or unimplemented capability is not PASS.
8. **Keep scenarios human-readable.** A developer should be able to understand the artwork being constructed from the test name and steps.

## 3. Test architecture and proposed layout

Proposed structure (adapt to existing source organization; avoid duplicating helpers or fixtures):

```text
tests/
├── fixtures/
│   ├── basic-shapes.js
│   ├── overlapping-shapes.js
│   ├── nested-shapes.js
│   ├── open-and-closed-paths.js
│   └── complex-document.js
├── unit/
│   ├── tools/
│   │   ├── selection.test.js
│   │   ├── rectangle.test.js
│   │   ├── ellipse.test.js
│   │   ├── pen-pencil.test.js
│   │   ├── fill-stroke.test.js
│   │   ├── eyedropper.test.js
│   │   ├── eraser.test.js
│   │   └── transform.test.js
│   ├── geometry/
│   │   ├── bounds.test.js
│   │   ├── hit-test.test.js
│   │   ├── intersections.test.js
│   │   └── path-operations.test.js
│   └── store/
│       ├── history.test.js
│       ├── layers.test.js
│       └── selection.test.js
├── integration/
│   ├── fill-workflow.test.js
│   ├── cut-copy-paste.test.js
│   ├── transform-workflow.test.js
│   ├── boolean-operations.test.js
│   ├── path-editing.test.js
│   └── import-export.test.js
├── scenarios/
│   ├── subtract-circle-from-rectangle.test.js
│   ├── compound-shape.test.js
│   ├── create-logo.test.js
│   ├── create-icon.test.js
│   └── export-roundtrip.test.js
├── visual/
│   ├── svg-snapshots/
│   └── browser-screenshots/
└── helpers/
    ├── editorTestContext.js
    ├── shapeFactory.js
    ├── geometryAssertions.js
    ├── documentAssertions.js
    ├── svgAssertions.js
    └── visualAssertions.js
```

The existing `src/store/editorStore.test.js` and Node.js built-in test runner are the starting point. Before introducing a new framework, assess whether the built-in `node:test` runner can cover the pure-JavaScript layers. Add a browser automation dependency only when DOM interaction or screenshot verification requires it.

## 4. Test layers

### 4.1 Unit tests

Test one function/tool behavior with controlled input.

Examples:
- Rectangle creation preserves requested x/y/width/height and style.
- Ellipse creation produces expected center/radii or equivalent geometry.
- Fill and stroke update only the intended selected objects.
- Eyedropper samples the intended source properties.
- Rotate/scale/reflect preserve expected bounds and geometry.
- Selection and hit-testing respect visibility, stacking order, and tolerance.
- Undo/redo restores the exact before/after document snapshots.

### 4.2 Integration tests

Test a meaningful sequence of multiple editor operations.

Examples:
- Create rectangle → select → change fill → change stroke → undo twice → redo twice.
- Create two shapes → duplicate → move → align → verify ordering and selection.
- Create path → smooth → close path (when supported) → fill → export SVG.
- Create objects on different layers → hide a layer → select all visible → verify hidden content is excluded.
- Cut → paste → move pasted result → undo/redo → verify source and pasted object identities and positions.

### 4.3 Geometry tests

For every geometry operation, assert mathematical properties where possible:

- Bounds and dimensions.
- Area and perimeter within a documented tolerance.
- Point containment and point exclusion.
- Intersection points and segment counts.
- Path closure, winding, fill rule, subpath count, and hole behavior.
- No unexpected self-intersections or degenerate segments.
- Stable results when input order is reversed where the operation should be commutative.
- Correct behavior for disjoint, touching, overlapping, and fully-contained shapes.

Geometry tests are the source of truth for path operations; screenshots alone cannot prove geometric correctness.

### 4.4 Visual regression tests

Compare deterministic SVG output or browser screenshots against approved baselines.

Check:
- Correct visible shape and silhouette.
- Fill, stroke, opacity, gradients, blend modes, and clipping.
- Z-order and layer visibility.
- Selection outline/handles when testing editor UI.
- No missing nodes, rendering artifacts, or unexpected shifts.
- Exported SVG/PNG matches the editor preview within a defined tolerance.

Use pixel tolerance for raster comparisons to avoid fragile failures from insignificant anti-aliasing differences. Keep geometry assertions alongside visual tests.

### 4.5 Workflow/scenario tests

A scenario builds a small piece of artwork through editor operations and verifies the final document and output.

Scenarios should be readable as a recipe:
1. Create named objects with known geometry.
2. Apply tool operations in a realistic sequence.
3. Assert intermediate states where useful.
4. Assert final object count, geometry, appearance, selection, and history.
5. Export and validate the result.

## 5. Tool coverage matrix

Maintain a test entry for every visible/enabled tool. Disabled or not-yet-implemented tools are tracked as NOT IMPLEMENTED, not skipped silently.

| Tool / capability | Minimum expected checks |
|---|---|
| Selection | Click, multi-select, deselect, hidden-layer exclusion, hit-test order |
| Magic Wand | Exact style matching, mixed styles, no-match case |
| Lasso | Inside/outside boundary, center-based selection semantics, empty selection |
| Pen | Anchor sequence, open/closed path, cancel, degenerate input |
| Pencil / Paintbrush | Pointer sample sequence, minimum points, stroke/style, cancellation |
| Smooth | Path point reduction/smoothing, endpoints preserved, history |
| Rectangle / Rounded Rectangle | Dimensions, corner radius, negative drag normalization |
| Ellipse | Bounds, equal width/height circle, negative drag normalization |
| Polygon / Star | Vertex count, center/radius, deterministic orientation |
| Line / Arc / Spiral | Endpoints or sampled geometry, bounds, degeneracy |
| Rectangular / Polar Grid | Expected generated object count and placement |
| Eyedropper | Fill/stroke/opacity sampling and application to selection |
| Eraser | Current whole-object deletion behavior; segment erasing remains separate |
| Hand / Zoom | Viewport pan/zoom and stable document coordinates |
| Fill / Stroke | Color validation, None, opacity, width, cap, join, dash, undo/redo |
| Transform | X/Y/W/H, rotation, scale, reflection, multi-selection, zero-size edge cases |
| Layers | Add, rename, activate, hide/show, delete empty, active visible layer |
| Cut / Copy / Paste | Clipboard payload, identity regeneration, offsets, style, layers, history |
| Pathfinder / Boolean | Topology, area, holes, object count, fill rule, edge cases |
| Divide / Trim / Merge / Crop / Outline | Segment splitting, retained regions, output topology and style rules |
| Import / Export | Supported elements, unsupported element reporting, round-trip validity |
| Undo / Redo | One logical history entry per user operation and exact restoration |

Update this matrix as tools are implemented or behavior changes. Do not mark a tool covered merely because a nearby store function has a test.

## 6. Boolean and path-operation test matrix

For each Boolean/Pathfinder operation (Unite, Subtract/Minus Front, Intersect, Exclude, Divide, Trim, Merge, Crop, Outline), include these geometric arrangements when relevant:

1. Two partially overlapping shapes.
2. Two disjoint shapes.
3. One shape fully inside another.
4. Shapes sharing an edge.
5. Shapes touching at one point.
6. Identical/coincident shapes.
7. More than two input shapes.
8. Mixed shape kinds (rectangles, ellipses, polygons, paths).
9. Open paths versus closed paths (explicitly define supported behavior).
10. Compound paths with holes and different winding directions.
11. Reversed input/stacking order.
12. Degenerate or near-zero geometry.

For each case assert:
- Number and kind of output objects.
- Output path validity and closure.
- Expected containment/exclusion points.
- Area relation where mathematically meaningful.
- Fill rule and hole behavior.
- Style inheritance policy.
- Input preservation or destructive replacement policy.
- Selection after operation.
- Undo and redo restore exact states.
- SVG export remains valid and visually consistent.

Document operation-specific semantics before implementing tests. For example, Divide must define how resulting regions are split and styled; Crop must define which object supplies the clipping boundary and how the result is represented.

### 6.1 Operation semantics (specified 2026-12-02)

Operand order is stacking order inside the shared parent (bottom-to-top). Pathfinder requires at least two selected closed shapes (Outline accepts one); groups must be ungrouped first and every operand must share the same parent layer/group.

| Operation | Geometry | Appearance of the result |
|---|---|---|
| Unite | Even-odd union of all operands | Topmost operand |
| Minus Front | Back operand minus the union of the operands above it; front operands are consumed even when disjoint | Bottom/back operand (Illustrator convention) |
| Intersect | Region shared by every operand; an edge-only touch has no area and is rejected as empty | Topmost operand |
| Exclude | Even-odd XOR of all operands; coincident overlap cancels to empty | Topmost operand |
| Divide | Union partitioned into disjoint regions (overlap pieces plus exclusive pieces), one shape per region | Topmost operand covering a probe point inside the region |
| Trim | Each operand clipped by the operands above it; hidden parts removed | Each surviving operand keeps its own style |
| Merge | Same as Trim, then regions sharing a style are united into compounds | Operand style, grouped by fill/stroke/stroke-width/opacity |
| Crop | Bottom artwork clipped by the topmost boundary; the top boundary is consumed | Bottom operand |
| Outline | Every boundary edge of every operand becomes its own open path | Topmost stroke, or the topmost fill when the stroke is null; fill is cleared |

Shared invariants:

- Results replace the operands at the topmost operand's index inside the same parent, and the selection becomes exactly the result IDs.
- One operation is exactly one undoable transaction; redo restores the exact result set.
- Empty results are rejected with a status message such as `nothing changed` and record no history entry and no selection change.
- Curves are flattened with the adaptive chord tolerance in `src/utils/geometry.js` (0.2 px), so large circles keep smooth arcs after any Boolean or Outline operation.
- Coincident boundaries are deduplicated, so a shared outline appears once: Unite/Intersect of identical shapes yields a single ring, while Minus Front/Exclude of identical shapes is empty.
- Open paths, groups, degenerate/self-intersecting outlines, and zero-area results are rejected instead of producing corrupt geometry.

## 7. Example scenario specification

### Scenario: subtract a centered circle from a rectangle

**Setup**
- Rectangle: x=0, y=0, width=200, height=200.
- Circle: x=50, y=50, width=100, height=100.
- Circle is centered inside the rectangle.
- Both shapes are closed paths or are converted to a supported closed-path representation.

**Actions**
1. Create the rectangle.
2. Create the circle.
3. Select both objects.
4. Run Subtract with the documented front/back operand semantics.
5. Export the result as SVG.

**Assertions**
- Exactly one resulting compound/path object remains (according to the chosen data model).
- The point (25, 25) is inside the result.
- The point (100, 100) is outside the filled result (the hole).
- The result area is approximately rectangle area minus circle area, within a documented curve approximation tolerance.
- The hole remains transparent in SVG rendering.
- Undo restores the two original objects.
- Redo restores the subtraction result.
- Exported SVG parses and renders equivalently.

This is a specification example. Test helper APIs must match the actual Vectorize implementation; do not add tests against imaginary editor APIs.

## 8. Scenario library ideas

Build a growing library of realistic artwork workflows:

- **Basic styled shapes:** rectangle → fill → stroke → opacity.
- **Compound cutout:** rectangle + circle → subtract → verify hole.
- **Intersected badge:** overlapping circles → intersect → color and stroke.
- **Divided regions:** overlapping shapes → divide → select/delete a region → recolor.
- **Logo construction:** primitive shapes → align → Boolean operations → gradients → export SVG.
- **Icon construction:** rounded rectangles + circles → align/distribute → union/subtract → export SVG.
- **Cut/paste workflow:** create → select → cut → paste → transform → undo/redo.
- **Layer workflow:** create layers → draw on active layer → hide/show → reorder → export.
- **Path workflow:** pen/pencil → smooth → transform → fill/stroke → export.
- **Round-trip workflow:** create document → export Vectorize JSON/SVG → import → compare normalized document/appearance.
- **Stress workflow:** many shapes, repeated transforms, selection changes, undo/redo, and export.

Each scenario should specify the exact expected result rather than only checking that the final operation did not throw.

## 9. Test runner and reporting

The runner should produce:
- Test ID and human-readable title.
- Test category (unit, integration, geometry, visual, scenario).
- Preconditions/fixture.
- Ordered actions.
- Expected result and actual result.
- PASS / FAIL / BLOCKED / NOT IMPLEMENTED status.
- Failure detail (assertion, geometry delta, or screenshot diff).
- Optional SVG/PNG artifact for visual diagnosis.

Pure logic, store tests, and controller-level interaction tests use Node's `node:test` with deterministic synthetic events. Browser-level tests use Playwright + Chromium; they exercise real DOM/SVG rendering, mouse input, keyboard history, pointer-cancel dispatch, and SVG file import/export.

## 10. Implementation phases

### Phase 0 — Audit and test contract
- [x] Inventory current tools, store commands, geometry helpers, renderer behavior, and existing tests.
- [x] Map each enabled UI tool to its actual implementation entry point.
- [x] Define document invariants and expected semantics for each operation.
- [x] Identify browser-only behavior versus pure logic.
- [x] Establish stable fixture conventions and floating-point tolerances.

**Exit criteria:** met by the audit and `docs/testing/TOOL-COVERAGE-MATRIX.md`. The matrix records each active tool/command, its implementation route, test target, and implementation/test status.

### Phase 1 — Testing foundation
- [x] Create shared editor test context around the real store/document APIs.
- [x] Create shape/document fixtures and deterministic factories.
- [x] Add document, geometry, selection, history, and lightweight serialized-SVG assertion helpers.
- [x] Add test naming/category conventions and status semantics.
- [x] Ensure test isolation: each context resets the shared document, selection, history, and ID sequence.
- [x] Keep the runner compatible with the existing `node --test` command; no dependency was added.

**Exit criteria:** met. The user reported a local `pnpm test` run with 44/44 passing on 2026-11-30; subsequent suites must be verified separately.

### Phase 2 — Individual tests for implemented tools
- [x] Add initial unit coverage for pure geometry, hit-testing, viewport math, primitive transforms, visibility, stacking order, and handles.
- [x] Add integration coverage for multi-shape creation, appearance changes, duplicate/align/distribute/arrange, layer visibility, smooth paths, selection bounds, deletion, and undo/redo.
- [x] Link current implementation/test status in `docs/testing/TOOL-COVERAGE-MATRIX.md`.
- [x] Add controller-level synthetic pointer/keyboard behavior tests for every currently enabled toolbar tool (`tests/integration/toolbar-interactions.test.js`).
- [x] Add representative edge cases, cancellation behavior, and undo/redo checks for mutating gestures; expand per-tool edge cases after the first run.
- [x] Execute the expanded suite locally and resolve any failures (user-reported: 44/44 passing on 2026-11-30).

**Exit criteria:** MET for the current implemented-tool test inventory. The user reported 84/84 Node tests and 5/5 Playwright browser tests passing locally on 2026-11-30. This does not imply complete feature coverage; unimplemented tools, golden screenshot baselines, and cross-browser visual diffs remain outside the verified scope.

### Phase 3 — Combination and workflow tests
- [x] Add initial store-level multi-tool integration workflows for appearance, transform, duplicate, align, distribute, arrange, layers, smoothing, deletion, and history.
- [x] Add cut/copy/paste tests once clipboard semantics are implemented (implemented 2026-12-04; `tests/integration/clipboard.test.js`, `tests/browser/editor.spec.js`).
- [x] Add layer/selection/transform/appearance store interaction tests.
- [x] Add realistic logo, icon, compound-shape, and export scenarios (`tests/integration/scenarios.test.js`, pure `src/core/svgExport.js`).
- [x] Assert intermediate and final document state for the added workflows.

**Exit criteria:** MET. Core document/store workflows, cut/copy/paste semantics, realistic logo/icon/compound artwork, export fidelity and browser pointer-driven cut/copy/paste are asserted. Golden-pixel artwork checks live in Phase 5, not here.

### Phase 4 — Boolean and advanced geometry tests
- [x] Specify semantics and operand order for each Boolean/path operation (see §6.1).
- [x] Implement or integrate a robust closed-path geometry engine (`src/core/booleans.js` polygon clipper plus `src/core/pathCommands.js` for Divide/Trim/Merge/Crop/Outline).
- [x] Test Unite, Subtract, Intersect, Exclude, Divide, Trim, Merge, Crop, and Outline.
- [x] Cover overlap, disjoint, containment, touching, coincident, holes, and multiple operands.
- [x] Verify area, containment, topology, style, selection, and history.

**Exit criteria:** each implemented geometry operation passes its complete geometry matrix and exports valid SVG. Suites: `tests/unit/booleans.test.js`, `tests/integration/pathfinder-ops.test.js`, and `tests/integration/pathfinder-matrix.test.js` (9 arrangement/style/history tests).

### Phase 5 — Visual regression and browser workflows
- [x] Establish deterministic SVG snapshots — the SVG-backed golden baseline fixture is deterministic (fixed viewport, device scale 1, artboard-only crop), see §4.4 and the §6.1/§10 baseline notes.
- [x] Add browser tests for pointer/keyboard interactions, SVG preview DOM, and browser file workflows (8/8 passing, user-reported 2026-12-01).
- [x] Add an independent SVG-backed golden visual baseline (artboard-only comparison; workspace CSS backdrop excluded) with controlled Chromium viewport/device scale.
- [x] Define pixel-diff tolerance (10 channel levels; max 0.2% differing pixels) and attach actual/reference PNGs on failure.
- [x] Add pixel assertions for browser-rendered canvas screenshots and exported PNG output.
- [x] Execute the expanded PNG/pixel browser suite locally; user reported 8/8 passing on 2026-12-01.
- [x] Execute the new golden visual baseline comparison locally — verified 2026-12-02: the full browser suite ran 41/41 green twice (~29–30 s each) including the golden visual baseline and the PNG/pixel assertions.

**Exit criteria:** MET for Chromium browser workflows: pointer/keyboard interactions, SVG preview DOM, file workflows, PNG/pixel output and the SVG-backed golden visual baseline all pass in the local suite. Cross-browser visual diffs remain future work.

### Phase 6 — Continuous quality gate
- [x] Add a documented local command for unit/integration tests — `pnpm test` (Node `node --test`) and `pnpm test:browser` (Playwright) are documented in §9 and were both executed locally on 2026-12-02.
- [x] Add an optional browser test command separately (`pnpm test:browser`).
- [x] Report blocked/unimplemented features distinctly — `docs/testing/TOOL-COVERAGE-MATRIX.md` separates IMPLEMENTED / VERIFIED from DISABLED / NOT IMPLEMENTED and TEST PENDING, and rejected geometry operations report `nothing changed` instead of silently succeeding.
- [x] Define release gate: no regression in implemented critical workflows — see "Release gate (defined 2026-12-02)" in §11: both suites green with zero failed/cancelled/skipped/todo, all implemented critical workflows still IMPLEMENTED / VERIFIED in the coverage matrix, unimplemented features still disabled, and the exact release-run commands and counts recorded in the snapshot.
- [x] Keep test suite deterministic and reasonably fast — 212 Node tests run in about a second; the 41 browser tests completed in 29–30 s on two consecutive full runs after removing the flyout toggle race (`activateTool` now reopens a toggled-closed menu and fails fast instead of retrying a hidden item to the test timeout).

**Exit criteria:** MET. Both suites run locally without external services (212 Node / 41 browser passed on 2026-12-02), the reporting distinguishes implemented from blocked/unimplemented features, the suite is deterministic and fast, and §11 now defines the release gate that every change must satisfy before shipping. Cross-browser visual diffs remain future work outside this gate.

## 11. Quality gates

A feature is considered test-complete only when:

- Its normal behavior is tested.
- Important edge cases are tested.
- Resulting document/geometry is asserted.
- Appearance/rendering is tested where relevant.
- Undo/redo is tested for mutations.
- Interactions with adjacent tools are covered.
- Export/serialization is tested when the feature affects document output.
- The feature status in the progress inventory matches its real implementation and test coverage.

A feature must not be marked complete solely because:
- The UI button exists.
- A handler was called.
- No exception was thrown.
- A screenshot looks plausible without structural assertions.
- A test is skipped or marked TODO.

### Release gate (defined 2026-12-02)

A change may be released only when all of the following hold on the exact checkout being released:

1. `pnpm test` exits 0 with **0 failed, 0 cancelled, 0 skipped, 0 todo**.
2. `pnpm test:browser` exits 0 with **0 failed** for the Chromium suite (pointer/keyboard workflows, SVG preview DOM, PNG/pixel assertions and the SVG-backed golden visual baseline).
3. No implemented critical workflow regressed: create/edit/transform, style and gradient editing, grouping/isolation/locking, Pathfinder and Shape Builder, layer reorder, import/export (SVG/JSON/PNG), undo/redo. `docs/testing/TOOL-COVERAGE-MATRIX.md` reports those rows as IMPLEMENTED / VERIFIED.
4. Features the matrix marks DISABLED / NOT IMPLEMENTED (Type/Effects) stay disabled and are not silently half-enabled.
5. The verification snapshot in this plan records the actual commands and counts from the release run; earlier green runs are not reused as evidence.
6. A flaky test is fixed at its cause (race, timeout, unstable locator), never by raising a timeout or skipping; a temporarily quarantined test must be named in the snapshot.

**Defect found after the gate was last run:** reopen the gate rather than shipping on the stale result.

## 12. Current baseline and constraints

- The project currently uses JavaScript ES modules, Jetz, SVG rendering, and Node's built-in `node:test` runner.
- Existing tests are concentrated in `src/store/editorStore.test.js`; they cover several store, history, style, layer, transform, gradient, and document-validation behaviors.
- Phase 1 adds `tests/foundation.test.js`, shared test helpers, a deterministic basic-shapes fixture, and `tests/README.md`.
- `docs/testing/TOOL-COVERAGE-MATRIX.md` is the audited mapping from active tools/commands to their implementation routes and future test targets.
- The current package script is `"test": "node --test"`.
- The repository was not executed inside this assistant session; the user ran `pnpm test` locally and reported 44/44 passing on 2026-11-30. Treat this as user-reported local verification, not an execution performed by the assistant.
- Some visible controls are placeholders or disabled; only actual enabled behavior should be included in the implemented-tool test set.
- Boolean/pathfinder operations, robust path editing, and clipboard workflows may require implementation work before meaningful tests can be written.
- Do not create tests against speculative APIs. Build helpers around the actual store, geometry, renderer, and interaction contracts after auditing them.

## 13. Execution log

### 2026-11-30 — Phase 0 complete; Phase 1 foundation implemented

- Audited document schema, store commands, history manager, geometry helpers, viewport math, SVG renderer, interaction controller, active toolbar routes, menu commands, and current test files.
- Added `docs/testing/TOOL-COVERAGE-MATRIX.md` with the implementation route and required tests for every active toolbar tool and major menu/inspector command.
- Confirmed that the document model currently supports rect, ellipse, line, and polyline path only; Bézier segments and compound subpaths are not yet represented.
- Confirmed Pathfinder/Boolean operations and Cut/Copy/Paste are not implemented; those cases remain DISABLED / NOT IMPLEMENTED, not PASS.
- Added `tests/helpers/editorTestContext.js`, `shapeFactory.js`, `geometryAssertions.js`, `documentAssertions.js`, and `svgAssertions.js`.
- Added `tests/fixtures/basic-shapes.js` and `tests/foundation.test.js` with a multi-command create → fill/stroke → transform → undo/redo scenario.
- Added `tests/README.md` documenting execution, test isolation, and status semantics.
- Kept the existing Node `node:test` runner; no test dependency or browser automation dependency was added.
- Runtime execution is pending. The GitHub connector can inspect and commit repository files but does not provide a checked-out project environment with installed dependencies in this session.

## 14. Immediate next steps

1. Run `pnpm test` (or `npm test`) in a local checkout to validate the newly committed suites and report any failures.
2. Continue focused tests for the remaining enabled tools and menu/Properties commands, prioritizing tool gesture outcomes.
3. Add browser-driven pointer/keyboard tests and renderer/export verification after choosing a compatible browser automation setup.
4. Add the first Boolean scenario specification: rectangle + centered circle → subtract. Keep it BLOCKED until a real Boolean engine and API exist.
5. Expand SVG/PNG import/export round-trip coverage; browser canvas/download tests require browser execution.
6. Update this plan and the feature progress document as each phase is completed.

---

**Definition of done for the testing initiative:** every implemented user-facing tool and command is traceable to meaningful tests; cross-tool workflows verify expected artwork; geometry and visual output are both checked where appropriate; unsupported functionality is explicitly reported rather than silently passing.


### 2026-11-30 — Expanded geometry and editor workflow tests committed

- Added `tests/unit/geometry.test.js` covering normalized boxes, containment/tolerance, unions, point-to-segment distance, grid snapping, resize behavior, primitive bounds, translation, and resizing to target bounds.
- Added `tests/unit/hit-testing.test.js` covering filled/outline rectangles, ellipses, lines, open/closed paths, hidden shapes, topmost hit priority, zoom-scaled tolerance, marquee intersection, and selection handles.
- Added `tests/unit/viewport.test.js` covering world/screen coordinate round trips, pan, anchored zoom, zoom clamping, and wheel zoom helpers.
- Added `tests/integration/editor-workflows.test.js` covering multi-primitive creation, style changes, duplicate/align/distribute/arrange, layer visibility/select-all, path smoothing, multi-selection bounds, delete, and undo/redo.
- These tests were executed by the user locally on 2026-11-30; the latest run reports 44/44 passing.
- Browser pointer/keyboard gestures, SVG renderer behavior, file import/export, and Boolean operations remain pending or blocked.


### 2026-11-30 — First expanded-suite run and assertion corrections

- User executed the expanded `pnpm test` suite: 44 tests total, 41 passed, 3 failed.
- Failures were isolated to assumptions in `tests/integration/editor-workflows.test.js`, not runtime exceptions in editor implementation:
  - History workflow expected the post-transform geometry after undoing the transform. Corrected it to assert the pre-transform geometry with the style command still applied, then undo/redo both commands in sequence.
  - Layer workflow expected an empty selection after hiding the foreground layer. Corrected it to assert that only the hidden layer's selected shape is removed while the visible background selection remains.
  - Smooth workflow expected five points. Corrected to six, matching the implemented Chaikin-like pass for a three-point open path (two interpolated points per segment plus the two endpoints).
- Corrections committed to `main` in `926ff9cfe3ae4c2dd1e51ac9d4f50f3362d5c5a0`.
- **Verification complete (user-reported):** the user reran `pnpm test` after the assertion corrections and reported 44/44 passing, 0 failures.


### 2026-11-30 — Expanded Node suite verified green

- User reran `pnpm test` after pulling the assertion-correction commits.
- Reported result: **44 tests, 44 passed, 0 failed, 0 skipped, 0 todo** (duration approximately 185 ms).
- This closes local runtime verification for the current Node test inventory only; it does not imply coverage of browser gestures, renderer/export behavior, or unimplemented features.
- Follow-up completed: added controller-level synthetic-event behavior tests for every active toolbar route. Next priority is local execution/failure correction, then browser automation for native pointer/keyboard behavior, renderer, and export tests.


### 2026-11-30 — Controller-level toolbar behavior suite added

- Added `tests/integration/toolbar-interactions.test.js` against the actual `InteractionController` and editor store. The harness supplies deterministic synthetic event targets and renderer spies without adding a dependency.
- Covers all currently enabled toolbar routes: Selection, Magic Wand, Lasso, Pen, Pencil, Smooth, Rectangle, Rounded Rectangle, Ellipse, Polygon, Star, Line, Arc, Spiral, Rectangular Grid, Polar Grid, Paintbrush, Eyedropper, Eraser, Hand, and Zoom.
- Adds representative tests for create previews, geometry, sampling, selection, transform resize/move, cancellation, pan/zoom, keyboard shortcuts, and undo.
- **Verified:** after resolving the reported failures, the user ran `pnpm test` and reported 84/84 passing. This verifies controller-level synthetic-event coverage, not native browser behavior.
- The synthetic event harness tests controller routing, not native browser pointer capture/bubbling, actual SVG DOM updates, or visual rendering.
## 12. Current verification snapshot — 2026-12-01

- Node `pnpm test`: **84 passed, 0 failed, 0 skipped** (user-reported).
- Playwright `pnpm test:browser`: expanded suite **8 passed, 0 failed** (user-reported 2026-12-01).
- Verified browser scenarios: editor boot and toolbar availability; rectangle live preview, geometry, selection, move and undo/redo; ellipse/line previews; pointer-cancel cleanup; SVG import and downloaded export content.
- PNG export and representative screenshot pixel assertions are covered by the verified browser suite. An SVG-backed golden visual baseline is now committed; its new test awaits local execution. Cross-browser visual diffs remain pending.
- Boolean/pathfinder tests: BLOCKED until the corresponding geometry engine exists.


## 13. Expanded browser verification — 2026-12-01

Playwright scenarios added and verified at 8/8 by the user before the latest baseline addition:

- PNG export downloads a real PNG and validates the PNG signature and IHDR dimensions against the imported document.
- Decode the downloaded PNG in Chromium and assert known red/green artwork pixels plus transparent background pixels.
- Force `HTMLCanvasElement.toBlob` to return `null` and verify the user receives the PNG export failure dialog.
- Capture the rendered SVG canvas as a browser screenshot and assert representative artwork and artboard pixels.
- Harden `exportPng` so missing 2D contexts, null PNG blobs, image decode failures, and canvas exceptions report an error and release the temporary SVG object URL.

Run locally after pulling:

```bash
pnpm test
pnpm test:browser
```

That 8/8 result covers the PNG/pixel expansion but predates the new golden visual baseline test. The current inventory is 9 tests; rerun `pnpm test:browser` to verify the baseline comparison. The baseline is stored as a reviewable SVG reference and rasterized by Chromium at runtime; cross-browser screenshot diffs remain future work.

### 2026-12-01 — Golden visual baseline added

- Added `tests/visual/baselines/imported-artwork.svg`, an independent reference for the imported red rectangle and green ellipse on the white artboard.
- Added a browser comparison that captures `#editor-canvas`, applies the live viewport transforms to the reference, rasterizes both images at identical dimensions, and counts pixels whose channel difference exceeds 10.
- Allowed mismatch ratio: 0.2%. On failure, Playwright attaches both actual and expected PNG images.
- Chromium is pinned to a 1440 × 1000 viewport and device scale factor 1 for repeatability.
- New baseline comparison is committed but has not yet been run locally; user verification is pending.


## 10. Phase-gated P0/P1 test requirement — 2026-12-01

P0/P1 implementation added dedicated tests for:
- Recursive group document validation, lookup and ancestor visibility.
- Group/Ungroup sibling order, nested grouping, transforms, duplicate, arrange and undo/redo.
- Bézier anchor/handle movement, mirrored handles, De Casteljau insertion and cubic hit-testing.
- Direct Selection, Anchor Point, Add Anchor and Delete Anchor browser gestures.
- Nested SVG group and cubic Bézier import/export round-trip.

For every subsequent phase, implementation is not considered complete until:
1. `pnpm test` passes.
2. `pnpm test:browser` passes for the relevant browser workflows.
3. Existing regression coverage remains green.
4. The feature progress and coverage matrix are updated with the actual verification result.

Do not use a prior phase's green result as evidence that newly added tests pass. If the current environment cannot execute the suites, record **TEST PENDING** and request the user's local result rather than claiming success.


## Regression follow-up — user-reported P0/P1 test failures (2026-12-01)

Fixes committed:
- Direct Selection (`directSelect`) is now declared `active` in the interaction profile catalog; the existing profile test enforces this.
- SVG renderer now passes the selected-ID set through recursive group rendering. Nested group descendants no longer reference an undefined selection variable; this restores nested `<g data-id>` rendering.
- Bézier pointer-move now updates preview only. The final anchor/handle geometry is committed once on pointer-up, preventing one history entry per pointer-move event and restoring predictable undo/redo.
- Browser regression coverage now verifies two-step Bézier undo/redo and nested SVG group parent-child structure on import and round-trip.

**Verification status:** the user reported 119 Node tests and 14 browser tests passing after these P0/P1 regression fixes on 2026-12-01. Later P2 browser tests were executed locally in the latest-main run on 2026-12-01 (129 Node / 24 browser passed).


## P2 browser test additions — completed and verified 2026-12-01

- Flyout menus: keyboard navigation, active radio state, Enter selection, Escape dismissal and focus restoration.
- Contextual taskbar: no-selection hint, Duplicate action with undo, multi-selection Group action, selected-group Ungroup action and resulting SVG hierarchy.
- Toolbar consolidation: one current-tool button per family, planned tools as disabled flyout entries with explanations.
- Remembered subtool: family-button rebinding after flyout selection, session persistence across reload.
- Flyout placement/dismissal: narrow-viewport clamping, touch tap open/dismiss, 500 ms long-press without tool activation.
- Contextual gating: Group behind a two-object prerequisite, Ungroup behind a group selection, Smooth path behind an open-path prerequisite, disabled-state reason tooltips, mixed-selection summary, navigation-tool view actions.
- Keyboard/focus: Ctrl/Cmd+D Duplicate and Ctrl/Cmd+Shift+] arrange shortcuts; Tab focus order and Enter activation across the taskbar; DOM node stability during canvas pointer activity.
- Node additions: `tests/unit/tool-catalog.test.js` and `tests/unit/contextual-actions.test.js` cover tool inventory integrity, current-tool resolution and prerequisite gating.
- These scenarios are **VERIFIED**: executed locally on 2026-12-01 against the latest `main` (`pnpm test` 129 passed / 0 failed; `pnpm test:browser` 24 passed / 0 failed).


## Verification snapshot — 2026-12-01

| Scope | Latest evidence | Status |
|---|---|---|
| P0/P1 regression-fixed integration slice | User-reported `pnpm test`: 119 passed, 0 failed; `pnpm test:browser`: 14 passed, 0 failed | USER-VERIFIED |
| P2 flyout and contextual taskbar scenarios | `pnpm test`: 129 passed, 0 failed; `pnpm test:browser`: 24 passed, 0 failed (latest `main`, 2026-12-01) | LOCALLY VERIFIED |
| Advanced object-model and productivity slice (Boolean Pathfinder, compound paths, clipping masks, locks, isolation, Transform Each/Again, SVG group transforms, command palette, gradient stops, swatches, layer drag reorder) | `pnpm test`: 152 passed, 0 failed; `pnpm test:browser`: 32 passed, 0 failed (latest `main`, 2026-12-01) | LOCALLY VERIFIED |
| Advanced Pathfinder and key-object slice (Divide/Trim/Merge/Crop/Outline, key-object alignment, object renaming) | `pnpm test`: 166 passed, 0 failed; `pnpm test:browser`: 36 passed, 0 failed (latest `main`, 2026-12-01, six consecutive clean browser runs) | LOCALLY VERIFIED |
| Shape Builder slice (planar region detection, merge/erase gestures, queue highlight) | `pnpm test`: 179 passed, 0 failed; `pnpm test:browser`: 38 passed, 0 failed (latest `main`, 2026-12-01, two consecutive clean browser runs) | LOCALLY VERIFIED |
| Latest main after P2 completion | Both commands executed against the current checkout on 2026-12-01 | VERIFIED |

The earlier green result must not be reused as proof that later P2 tests pass; the 2026-12-01 latest-main run (179 Node / 38 browser) supersedes all earlier counts for current coverage.


## Boolean semantics, arrangement matrix, and browser stabilization — 2026-12-02

- **Operation semantics are specified** in §6.1: operand order by stacking bottom-to-top, one compound/ring result per operation, and an appearance table (Unite/Intersect/Exclude adopt the topmost style; Minus Front and Crop keep the back/bottom style; Divide probes the topmost operand covering each region; Trim keeps each survivor's own style; Merge groups by style key; Outline strokes with the topmost appearance and clears fill).
- **Defect fixed — coincident operands left duplicate rings:** Unite/Intersect of two identical shapes produced a compound with two identical subpaths, which rendered empty under the export's even-odd fill rule. `combineRings` now deduplicates repeated boundary pieces and coincident result rings while preserving genuinely nested holes.
- **Defect fixed — Minus Front appearance:** the subtract result now keeps the back (bottom) operand's style, matching Illustrator, instead of the consumed front operand's style.
- **New arrangement matrix suite:** `tests/integration/pathfinder-matrix.test.js` (9 tests) covers coincident Unite/Intersect collapse to one ring; coincident Minus/Exclude no-op with `nothing changed`, untouched operands and no history entry; edge-touching Intersect with no area; disjoint Unite/Merge/Minor/Trim behavior including style-driven Merge grouping; containment Unite/Intersect/hole; curved subtraction whose hole edges stay within the 0.25 px flattening sagitta (adaptive arc tessellation); three-operand Unite/Divide partitioning (4×5000 covering 20000); the §6.1 style table; and one-undo/redo plus selection-of-results invariants for every applied operation.
- **Browser flake removed:** `activateTool` used to click a toggle-style flyout trigger once; a scroll event or an already-open menu could close it, leaving the target item hidden until the 90 s test timeout. It now reopens the menu when the item is still hidden and fails fast with a clear `toBeVisible` assertion instead of retrying.

**Verification (executed locally, this checkout):**
- `pnpm test`: **212 passed, 0 failed** (includes the 9 new matrix tests).
- `pnpm test:browser`: **41 passed, 0 failed** — two consecutive full runs, 30.0 s and 29.1 s. The earlier failure of "shape tools share profile-driven path ghosts and live dimension feedback" was reproduced and resolved by the flyout fix, not by a timeout bump.
- Gold PNG/pixel baselines and PNG export assertions ran inside those 41 browser tests.
- In-app check (built-in preview browser, 2026-12-02): two identical coincident squares united with the Pathfinder panel button produce one `Compound` object whose path has a single `M` subpath and renders as a solid filled square — the pre-fix result had two identical subpaths and rendered empty.

Remaining plan work: the formal release gate (Phase 6) and cross-browser visual diffs; the cut/copy/paste and Type/Effects rows stay documented as DISABLED / NOT IMPLEMENTED because no clipboard or text/effect model exists yet.

## Clipboard workflow, scenario artwork, and Node-testable SVG export — 2026-12-04

- **Cut/Copy/Paste implemented** (supersedes the 2026-12-02 note that clipboard workflows stay DISABLED):
  - Copy snapshots detached clones plus the owning layer id and ancestor-group chain. It never mutates the document and records no history step.
  - Paste re-issues ids for the whole tree, restores each object into its original layer/group (falling back to the topmost visible layer root when that group no longer exists), offsets by +12 px like Duplicate, selects the pasted objects and records exactly one undo step per paste.
  - Cut is copy + delete in a single undoable transaction; rejected empty-state commands write only a status message, never a document snapshot.
  - Routes: Edit ▸ Cut/Copy/Paste, Ctrl/Cmd+X/C/V, and the command palette. The store exposes `clipboard` and `canPaste` for tests and UI state.
- **SVG export extracted:** `exportSvg` and `escapeHtml` moved out of `main.js` into the pure modules `src/core/svgExport.js` and `src/utils/html.js`, so Node tests serialize exactly the same markup the app downloads. `main.js` imports both; no behavior change.
- **New suites:** `tests/integration/clipboard.test.js` (6 tests: copy/paste offset, ids, style, one-step history; cut as one step; grouped/nested ids; deleted-source fallback; repeated pastes; empty-state rejection without history) and `tests/integration/scenarios.test.js` (4 tests: boolean app icon with an even-odd coin hole; logo lockup copy/paste/align/duplicate; compound cutout export → release → undo round-trip; export fidelity for rounded rects, rotated ellipses, Bézier handles, dash/blend styles, gradient defs and hidden shapes, including deterministic repeat serialization).
- **Browser coverage:** new Playwright test drives the real Rectangle tool and pointer drag, then Ctrl+C/Ctrl+V, Ctrl+X, the Edit menu's Cut/Copy/Paste items and Ctrl+Z, asserting object counts, status text and the pasted offset.
- **Test isolation:** `createEditorTestContext()` now clears the module-level clipboard so earlier tests cannot make an empty-clipboard assertion pass for the wrong reason.
- **Test-helper fix:** the scenario compound-area helper derives holes from ring nesting depth instead of winding direction, matching the even-odd fill rule regardless of how a Boolean result was wound.

**Verification (executed locally, this checkout):**
- `npm test`: **222 passed, 0 failed** (212 → 218 with the six clipboard tests → 222 with the four scenario tests).
- `npm run test:browser`: **42 passed, 0 failed** (41 existing + the clipboard workflow test), 29.9 s.
- In-app check (built-in preview browser, 2026-12-04): drew a 160×120 rectangle with the Rectangle tool via real pointer drags; Ctrl+C → "Copied 1 object"; Ctrl+V → 2 objects with the copy at (412, 262), selected; Ctrl+X → 1 object, "Cut 1 object"; Edit ▸ Paste → copy at (424, 274); Edit ▸ Cut → 1 object; Edit ▸ Paste → 2 objects; Ctrl+Z → "Undo: Paste object", 1 object. The Edit menu lists Cut/Copy/Paste enabled between Redo and Select all.

Remaining plan work: cross-browser visual diffs only; Type/Effects rows remain DISABLED / NOT IMPLEMENTED because no text-editing or effect model exists.