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
- `unit/viewport.test.js`: coordinate mapping, pan and zoom math.
- `integration/editor-workflows.test.js`: multi-command document workflows and history assertions.
- `integration/toolbar-interactions.test.js`: synthetic pointer/keyboard events routed through the real InteractionController, covering active toolbar tools, selection gestures, previews, cancellation, pan/zoom, and history.
- `browser/editor.spec.js`: Playwright/Chromium tests for app boot, native mouse drawing and move, SVG ghost previews, selection handles, keyboard undo/redo, pointer cancellation, SVG import/export, PNG download/encoding failures, rendered pixel colors, and golden visual comparison.
- `visual/baselines/imported-artwork.svg`: approved independent SVG reference for renderer screenshot regression.
- `visual/README.md`: baseline contract, pixel tolerance, failure artifacts, and intentional update procedure.

## Latest local run

As reported by the user, `pnpm test` completed with **84 passed, 0 failed, 0 skipped**. On 2026-12-01, the user reported `pnpm exec playwright test` completed with **8 passed, 0 failed** before the golden visual baseline test was added. The current suite now has 9 tests; the new baseline comparison still needs a local run.

## Current coverage boundary

The controller suite dispatches deterministic synthetic events through the real InteractionController. The Playwright suite adds real Chromium DOM/pointer input, SVG ghost and selection DOM checks, keyboard undo/redo, pointer-cancel dispatch, and SVG file import/export. PNG export is checked for file signature, dimensions, pixel content, and null-blob failure; the browser screenshot is checked at representative pixels. The SVG-backed golden visual baseline is now implemented with a fixed 1440 × 1000 viewport, device scale factor 1, per-channel tolerance 10, and a 0.2% maximum differing-pixel ratio. Its new browser test is pending local execution. Cross-browser pixel diffs are not covered; see `visual/README.md` and `docs/testing/TOOL-TESTING-PLAN.md`.

## Test isolation

The current editor store is a module singleton. Tests that use `createEditorTestContext()` reset shared state and therefore must not run concurrently. Keep Node test concurrency disabled for these tests unless the store is refactored to create independent editor instances.

## Status semantics

A test that does not exist is not passing. An unavailable feature is tracked as NOT IMPLEMENTED or BLOCKED in `docs/testing/TOOL-COVERAGE-MATRIX.md`.
