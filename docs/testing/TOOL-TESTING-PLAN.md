# Vectorize — Automated Tool Testing Plan

> Status: **IN PROGRESS — Node suite: 84/84 passing; original Playwright suite: 5/5 passing (user-reported); expanded PNG/pixel suite: committed, awaiting local execution**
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

**Exit criteria:** MET for the current implemented-tool test inventory. The user reported 84/84 Node tests and 5/5 Playwright browser tests passing locally on 2026-11-30. This does not imply complete feature coverage; unimplemented tools and visual regression remain outside the verified scope.

### Phase 3 — Combination and workflow tests
- [x] Add initial store-level multi-tool integration workflows for appearance, transform, duplicate, align, distribute, arrange, layers, smoothing, deletion, and history.
- [ ] Add cut/copy/paste tests once clipboard semantics are implemented.
- [x] Add layer/selection/transform/appearance store interaction tests.
- [ ] Add realistic logo, icon, compound-shape, and export scenarios.
- [x] Assert intermediate and final document state for the added workflows.

**Exit criteria:** PARTIALLY MET. Several core document/store workflows are asserted; pointer-driven E2E, export round-trip, and broader artwork scenarios remain.

### Phase 4 — Boolean and advanced geometry tests
- [ ] Specify semantics and operand order for each Boolean/path operation.
- [ ] Implement or integrate a robust closed-path geometry engine.
- [ ] Test Unite, Subtract, Intersect, Exclude, Divide, Trim, Merge, Crop, and Outline.
- [ ] Cover overlap, disjoint, containment, touching, coincident, holes, and multiple operands.
- [ ] Verify area, containment, topology, style, selection, and history.

**Exit criteria:** each implemented geometry operation passes its complete geometry matrix and exports valid SVG.

### Phase 5 — Visual regression and browser workflows
- [ ] Establish deterministic SVG snapshots.
- [x] Add browser tests for pointer/keyboard interactions, SVG preview DOM, and browser file workflows (5/5 passing, user-reported 2026-11-30).
- [ ] Add screenshot baselines with controlled viewport/device scale.
- [ ] Define pixel-diff tolerance and artifact retention.
- [x] Verify expected pixels in browser-rendered canvas screenshots and exported PNG output.

**Exit criteria:** critical workflows have both geometry/document assertions and visual evidence.

### Phase 6 — Continuous quality gate
- [ ] Add a documented local command for unit/integration tests.
- [x] Add an optional browser test command separately (`pnpm test:browser`).
- [ ] Report blocked/unimplemented features distinctly.
- [ ] Define release gate: no regression in implemented critical workflows.
- [ ] Keep test suite deterministic and reasonably fast.

**Exit criteria:** developers can run the required test suites locally and interpret failures without external services.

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
\n\n## 11. Browser automation phase — Playwright\n\n- [x] Add `@playwright/test` as a development dependency and `pnpm test:browser` script.\n- [x] Add `playwright.config.js` with a managed Vite dev server at `127.0.0.1:4173`.\n- [x] Add Chromium browser tests for application boot, enabled toolbar controls, rectangle ghost and geometry, selection outline/handles, move, keyboard undo/redo, ellipse and line-specific previews, pointer-cancel cleanup, SVG import, and SVG download/export content.\n- [x] Ignore Playwright report and test-results output.\n- [ ] Install dependencies and Chromium locally, run browser tests, and fix any real browser failures.\n- [ ] Add PNG canvas export coverage.\n- [ ] Add screenshot baselines and reviewed visual-regression checks.\n\nRun locally:\n\n```bash\npnpm install\npnpm exec playwright install chromium\npnpm test\npnpm test:browser\n```\n\nThe Playwright suite is committed but **not yet executed** in this environment. Do not mark browser scenarios PASS until the user reports a successful run.\n\n## 12. Current verification snapshot — 2026-11-30\n\n- Node `pnpm test`: **84 passed, 0 failed, 0 skipped** (user-reported).\n- Playwright browser suite: scaffold and scenarios committed; first local execution pending.\n- PNG canvas output and screenshot/pixel regression: not yet covered.\n- Boolean/pathfinder tests: BLOCKED until the corresponding geometry engine exists.\n\n\n### Latest browser suite status — 2026-11-30\n\n- Playwright + Chromium configuration and browser specs are committed.\n- First local browser execution is still pending; do not mark browser scenarios PASS until `pnpm test:browser` succeeds locally.\n- Current user-reported Node result: **84 passed, 0 failed**.

## 12. Current verification snapshot — 2026-12-01

- Node `pnpm test`: **84 passed, 0 failed, 0 skipped** (user-reported).
- Playwright `pnpm exec playwright test`: original suite **5 passed, 0 failed** (user-reported); expanded PNG/pixel suite has not yet been run.
- Verified browser scenarios: editor boot and toolbar availability; rectangle live preview, geometry, selection, move and undo/redo; ellipse/line previews; pointer-cancel cleanup; SVG import and downloaded export content.
- PNG export and representative screenshot pixel assertions are now covered by committed browser tests; golden screenshot baselines and cross-browser visual diffs remain pending.
- Boolean/pathfinder tests: BLOCKED until the corresponding geometry engine exists.


## 13. Expanded browser verification — 2026-12-01

New Playwright scenarios added (local execution pending):

- PNG export downloads a real PNG and validates the PNG signature and IHDR dimensions against the imported document.
- Decode the downloaded PNG in Chromium and assert known red/green artwork pixels plus transparent background pixels.
- Force `HTMLCanvasElement.toBlob` to return `null` and verify the user receives the PNG export failure dialog.
- Capture the rendered SVG canvas as a browser screenshot and assert representative artwork and artboard pixels.
- Harden `exportPng` so missing 2D contexts, null PNG blobs, image decode failures, and canvas exceptions report an error and release the temporary SVG object URL.

Run locally after pulling:

```bash
pnpm test
pnpm exec playwright test
```

Expected browser inventory is now 8 tests. The previously reported 5/5 result applies to the earlier suite only; do not mark the expanded suite green until a fresh local run passes. Golden screenshot files and cross-browser screenshot diffs are still future work.
