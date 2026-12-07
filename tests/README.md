# Vectorize tests

The project has two complementary test layers: Node's built-in `node:test` runner for logic/controller tests, and Playwright + Chromium for real browser interaction, SVG rendering, file workflows, PNG raster validation, pixel-level checks, and an SVG-backed golden visual baseline (artboard-only pixel comparison).

## Run

```bash
pnpm test
# or
npm test
```

## Browser tests

Install dependencies and the Chromium browser once:

```bash
pnpm install
pnpm exec playwright install chromium
```

Run the browser suite separately from Node tests:

```bash
pnpm test:browser
```

The Playwright config starts the Vite dev server at `http://127.0.0.1:4173`. Browser tests live in `tests/browser/` and are intentionally named `*.spec.js`, so Node's `pnpm test` does not collect them.

## Structure

- `helpers/editorTestContext.js`: resets and exposes the real singleton editor store.
- `helpers/shapeFactory.js`: creates named fixture shapes with stable IDs.
- `helpers/geometryAssertions.js`: tolerant bounds and point assertions.
- `helpers/documentAssertions.js`: document validity, identity, and shape-count assertions.
- `helpers/svgAssertions.js`: lightweight assertions for serialized SVG strings.
- `fixtures/`: reusable deterministic artwork.
- `foundation.test.js`: initial helper checks and a multi-command create/fill/stroke/transform/history scenario.
- `unit/geometry.test.js`: pure geometry math and primitive geometry transforms.
- `unit/hit-testing.test.js`: hit tests, visibility, stacking order, marquee and handles.
- `unit/constraints.test.js`: Shift constraint math — 45° angle snapping (ties, wraparound, custom steps), length-preserving direction constraint, square deltas and zero-vector handling.
- `unit/viewport.test.js`: coordinate mapping, pan and zoom math.
- `unit/tool-profiles.test.js`: per-tool gesture, preview, anchor/handle, snapping and commit policies.
- `unit/interaction-feedback.test.js`: shared overlay routing, optional feedback gating, cursor and cleanup lifecycle.
- `integration/editor-workflows.test.js`: multi-command document workflows and history assertions.
- `integration/toolbar-interactions.test.js`: synthetic pointer/keyboard events routed through the real InteractionController, covering active toolbar tools, selection gestures, previews, cancellation, pan/zoom, and history.
- `browser/editor.spec.js`: Playwright/Chromium tests for app boot, native mouse drawing and move, geometry-specific ghost previews, live dimension labels, selection handles, keyboard undo/redo, pointer cancellation, SVG import/export, PNG download/encoding failures, rendered pixel colors, golden visual comparison, and the Shift modifier gestures (45° rotation snap, square/circle/45° drawing, constrained move, Bézier handle direction, and the Shift-click versus Shift-drag boundary).
- `visual/baselines/imported-artwork.svg`: approved independent SVG reference for renderer screenshot regression.
- `visual/README.md`: baseline contract, pixel tolerance, failure artifacts, and intentional update procedure.

## Latest local run

As reported by the user, `pnpm test` completed with **84 passed, 0 failed, 0 skipped**. On 2026-12-01, the user reported `pnpm test:browser` completed with **8 passed, 0 failed** before the golden visual baseline test was added. The user subsequently reported 9/9 browser tests passing, before the interaction-feedback changes. The suite now includes a tenth browser test for profile-driven geometry ghosts and live dimension feedback; rerun locally after pulling the latest commits.

## Current coverage boundary

The controller suite dispatches deterministic synthetic events through the real InteractionController. The Playwright suite adds real Chromium DOM/pointer input, SVG ghost and selection DOM checks, keyboard undo/redo, pointer-cancel dispatch, and SVG file import/export. PNG export is checked for file signature, dimensions, pixel content, and null-blob failure; the browser screenshot is checked at representative pixels. The SVG-backed golden visual baseline is now implemented with a fixed 1440 × 1000 viewport, device scale factor 1, per-channel tolerance 10, and a 0.2% maximum differing-pixel ratio. The golden baseline and the new interaction-feedback browser scenario must be rerun locally after pulling the latest commits. Cross-browser pixel diffs are not covered; see `visual/README.md` and `docs/testing/TOOL-TESTING-PLAN.md`.

## Test isolation

The current editor store is a module singleton. Tests that use `createEditorTestContext()` reset shared state and therefore must not run concurrently. Keep Node test concurrency disabled for these tests unless the store is refactored to create independent editor instances.

## Status semantics

A test that does not exist is not passing. An unavailable feature is tracked as NOT IMPLEMENTED or BLOCKED in `docs/testing/TOOL-COVERAGE-MATRIX.md`.


## Shared interaction feedback

- `src/engine/toolProfiles.js` declares the UX contract for active and planned tools. Planned profiles are documentation/configuration only and do not enable their tools.
- `src/engine/interactionFeedback.js` centralizes geometry/path/marquee previews, anchors, smart guides, brush footprints, dimensions and transient cleanup.
- `src/engine/renderer.js` renders shape-accurate ghost paths for polygon, star, arc, spiral and rectangular/polar grids, plus anchor/handle, guide, brush and dimension overlays.
- Gesture previews remain transient; the document is committed only at the profile's commit boundary.


## Selection and transform handles

The Selection Tool now has eight resize handles and a separate rotation grip above the aggregate selection bounds. Rotation is previewed as a transient SVG transform, Shift snaps to 45-degree increments, pointer-up creates one history entry, and pointer cancellation discards the preview. Integration tests cover snapped rotation, geometry bounds, undo/redo and cancellation; the browser test covers the visible grip, drag rotation and undo. Run both `pnpm test` and `pnpm test:browser` locally after pulling the latest `main`.


## P0/P1 integration coverage

The suite now includes:
- Nested group document validation, recursive lookup and ancestor visibility.
- Group/Ungroup, nested stacking order, group transforms, undo/redo, duplicate and arrange.
- Bézier anchor/handle movement, De Casteljau insertion, handle-preserving transforms and cubic hit-testing.
- Playwright flows for Group/Ungroup, Direct Selection, Anchor Point, Add/Delete Anchor and nested-group/cubic SVG import-export.

Run both suites after each phase:
```sh
pnpm test
pnpm test:browser
```

The P0/P1 integration slice was subsequently user-verified on 2026-12-01: 119 Node tests and 14 browser tests passed. Later P2 additions are tracked separately below.


## Regression follow-up — user-reported P0/P1 test failures (2026-12-01)

Fixes committed:
- Direct Selection (`directSelect`) is now declared `active` in the interaction profile catalog; the existing profile test enforces this.
- SVG renderer now passes the selected-ID set through recursive group rendering. Nested group descendants no longer reference an undefined selection variable; this restores nested `<g data-id>` rendering.
- Bézier pointer-move now updates preview only. The final anchor/handle geometry is committed once on pointer-up, preventing one history entry per pointer-move event and restoring predictable undo/redo.
- Browser regression coverage now verifies two-step Bézier undo/redo and nested SVG group parent-child structure on import and round-trip.

**Verification status:** the user reported 119 Node tests and 14 browser tests passing after these regression fixes on 2026-12-01. This confirms the P0/P1 integration slice at that point, not later P2 test additions.


## P2 toolbar and contextual workflow tests — completed and verified 2026-12-01

The P2 suite covers the consolidated toolbar (one current-tool button per family, organized planned-tool flyouts with explanations), accessible quick-access flyouts (radio state, arrow navigation, Enter, Escape, focus restoration, viewport-clamped placement, touch tap and long-press), remembered subtool behavior with session persistence, and the gated contextual taskbar (prerequisites with disabled-state reasons, selection-type actions, Smooth path, Duplicate/Group/Ungroup with undo, keyboard shortcuts and focus order).

Node additions: `tests/unit/tool-catalog.test.js` and `tests/unit/contextual-actions.test.js`. Browser additions: `tests/browser/toolbar.spec.js`.

## Verification snapshot — 2026-12-01 (latest `main`)

- Node suite: **129 passed, 0 failed**.
- Browser suite: **24 passed, 0 failed**.
- Both suites were executed locally on 2026-12-01 against the latest `main`, twice, with stable results. Run:
  ```sh
  pnpm test
  pnpm test:browser
  ```


## Current verification rule

- P0/P1 integration slice: **USER-VERIFIED** by the 119 Node / 14 browser results reported on 2026-12-01.
- P2 flyout/contextual-taskbar scope: **VERIFIED** by the latest-main run on 2026-12-01 (129 Node / 24 browser).
- For the latest `main`, run `pnpm test` and `pnpm test:browser`. Update these status lines only from the actual reported output.


## Advanced object-model and productivity tests — completed and verified 2026-12-01

This increment adds real Boolean Pathfinder operations (Unite, Minus Front, Intersect, Exclude over flattened closed shapes with even-odd hole handling), compound paths and clipping masks (make/release, serialization, rendering), object locking with lock-safe hit testing, group isolation mode (double-click / Enter / Esc), Transform Each / Transform Again / numeric shear / nine-point reference anchors, SVG transform lists on imported groups, the Ctrl/Cmd+K command palette, gradient stop editing, a fill swatch row, and Layers object-tree drag reordering.

Suites added:

- `tests/unit/booleans.test.js` — Boolean geometry engine coverage.
- `tests/unit/svg-transform.test.js` — SVG transform parsing and shape application.
- `tests/integration/advanced-commands.test.js` — store-level advanced commands with undo/redo.
- `tests/browser/productivity.spec.js` — command palette, swatches and gradient stop editing.
- `tests/browser/object-model.spec.js` — Pathfinder, clipping masks, isolation and locking end to end.

Verified locally on 2026-12-01 against the latest `main`: `pnpm test` = **152 passed / 0 failed** and `pnpm test:browser` = **32 passed / 0 failed** (editor 16, toolbar 8, productivity 4, object-model 4).


## Advanced Pathfinder and key-object tests — completed and verified 2026-12-01

This increment completes the Pathfinder family with Divide (disjoint regions styled by the topmost covering object), Trim (top shape stays whole, hidden parts below are removed), Merge (same-style areas unite after trimming), Crop (lower artwork clipped by the topmost object) and Outline (boundaries split into editable edge segments at intersections). The Boolean engine now splits T-vertex endpoint touches so result boundaries stay connected. It also adds key-object alignment (Ctrl/Cmd-click a selected object) and object renaming from the Layers object tree.

Suites added or extended:

- `tests/unit/booleans.test.js` — Divide/Trim/Crop/Outline geometry, ring component splitting and hole grouping.
- `tests/integration/pathfinder-ops.test.js` — all five new operations with undo, key-object alignment and renaming.
- `tests/browser/object-model.spec.js` — Divide/Crop/Outline workflows, key-object alignment and object renaming end to end.

Note: the eight-tool drag matrix test in `tests/browser/editor.spec.js` now declares a 90 s timeout; it repeatedly hit the 30 s default when several browser workers shared CPU.

Verified locally on 2026-12-01 against the latest `main`: `pnpm test` = **166 passed / 0 failed** and `pnpm test:browser` = **36 passed / 0 failed** (editor 16, toolbar 8, productivity 4, object-model 8), with six consecutive clean browser runs.


## Shape Builder tests — completed and verified 2026-12-01

`src/core/regions.js` detects the bounded faces of a planar arrangement: operand boundaries are split at crossings and T-vertices, coincident shared edges are merged to a single representative so faces close correctly, and a half-edge rotation walk enumerates faces (outer ring plus hole rings). The Shape Builder tool (Shift+M) uses it for live region hover and queue highlighting; click queues a face, Alt+click removes it (dequeues when queued, otherwise erases the region in one undoable step), Enter commits the queued faces as one merged shape, Esc cancels, and switching tools commits.

Suites added:

- `tests/unit/regions.test.js` — face detection over overlaps, holes, T-vertices, coincident edges and region keys.
- `tests/integration/shape-builder.test.js` — queue/commit/erase/cancel workflows and tool-switch commit with undo.
- `tests/browser/object-model.spec.js` — Shape Builder merge and Alt-erase flows end to end.

Verified locally on 2026-12-01 against the latest `main`: `pnpm test` = **179 passed / 0 failed** and `pnpm test:browser` = **38 passed / 0 failed** (editor 16, toolbar 8, productivity 4, object-model 10), two consecutive clean browser runs.

Scene driver additions verified 2026-12-02: `pnpm test` = 187 / 0 failed, `pnpm test:browser` = 39 / 0 failed, with `tools/draw-rabbit.mjs` (composite scene) and `tools/draw-rabbit-logo.mjs` (silhouette logo + Type tool) drawing full artworks through the real UI.

## Clipboard workflow + artwork/export scenarios — completed and verified 2026-12-04

Cut/Copy/Paste now exist as real editor workflows: `copySelected` snapshots detached clones plus their owning layer and ancestor-group chain, `cutSelected` records copy + delete as one undoable transaction, and `pasteClipboard` re-issues ids for nested trees, restores into the original container (falling back to the topmost visible layer), offsets by +12 px and selects the pasted objects. Shortcuts are Ctrl/Cmd+X/C/V; the Edit menu and command palette expose the same commands. The SVG exporter moved from `main.js` into the pure module `src/core/svgExport.js` (with `escapeHtml` in `src/utils/html.js`) so Node tests serialize exactly what the app downloads.

Suites added or extended:

- `tests/integration/clipboard.test.js` — copy/paste offset, ids and style; cut as one undo step; grouped/nested trees; deleted-source fallback; repeated pastes; empty-state rejection without history.
- `tests/integration/scenarios.test.js` — Boolean app icon with an even-odd hole, logo lockup copy/paste/align/duplicate, compound cutout export → release → undo, and export fidelity for rounded rects, rotated ellipses, Bézier handles, dash/blend styles, gradient defs and hidden shapes.
- `tests/browser/editor.spec.js` — real Rectangle-tool drag followed by Ctrl+C/V/X, Edit ▸ Cut/Paste and Ctrl+Z with object-count, status-text and offset assertions.

Verified locally against this checkout: `npm test` = **222 passed / 0 failed** and `npm run test:browser` = **42 passed / 0 failed** (29.9 s).