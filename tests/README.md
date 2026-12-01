# Vectorize tests

The project has two complementary test layers: Node's built-in `node:test` runner for logic/controller tests, and Playwright + Chromium for real browser interaction, SVG rendering, file workflows, PNG raster validation, and pixel-level visual checks.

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

The Playwright config starts the Vite dev server at `http://127.0.0.1:4173`. Browser tests live in `browser/` and are intentionally named `*.spec.js`, so Node's `pnpm test` does not collect them.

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
- `browser/editor.spec.js`: Playwright/Chromium tests for app boot, native mouse drawing and move, SVG ghost previews, selection handles, keyboard undo/redo, pointer cancellation, SVG import/export, PNG download/encoding failures, and rendered pixel colors.

## Latest local run

As reported by the user on 2026-11-30, `pnpm test` completed with **84 passed, 0 failed, 0 skipped** after the toolbar controller suite was added. The user also reported `pnpm exec playwright test` completed with **5 passed, 0 failed** on 2026-11-30. The original five scenarios were verified. The suite has since been expanded with PNG raster and screenshot pixel checks; rerun it locally to verify the expanded suite.

## Current coverage boundary

The controller suite dispatches deterministic synthetic events through the real InteractionController. The Playwright suite adds real Chromium DOM/pointer input, SVG ghost and selection DOM checks, keyboard undo/redo, pointer-cancel dispatch, and SVG file import/export. PNG export is checked for file signature, dimensions, pixel content, and null-blob failure; the browser screenshot is checked at representative pixels. Golden screenshot baselines and cross-browser pixel diffs are still not covered; see `docs/testing/TOOL-TESTING-PLAN.md`.

## Test isolation

The current editor store is a module singleton. Tests that use `createEditorTestContext()` reset shared state and therefore must not run concurrently. Keep Node test concurrency disabled for these tests unless the store is refactored to create independent editor instances.

## Status semantics

A test that does not exist is not passing. An unavailable feature is tracked as NOT IMPLEMENTED or BLOCKED in `docs/testing/TOOL-COVERAGE-MATRIX.md`.
