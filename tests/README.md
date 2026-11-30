# Vectorize tests

The test suite uses Node's built-in `node:test` runner.

## Run

```bash
pnpm test
# or
npm test
```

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

## Latest local run

As reported by the user on 2026-11-30, `pnpm test` completed with **44 passed, 0 failed** before `integration/toolbar-interactions.test.js` was added. The new controller-level suite is committed but still requires a local run.

## Current coverage boundary

The new toolbar suite dispatches deterministic synthetic events through the real InteractionController, but it does not use a browser DOM. Native pointer capture/bubbling, SVG renderer output, browser file APIs, canvas exports, and visual regression still require a browser automation layer; see `docs/testing/TOOL-TESTING-PLAN.md`.

## Test isolation

The current editor store is a module singleton. Tests that use `createEditorTestContext()` reset shared state and therefore must not run concurrently. Keep Node test concurrency disabled for these tests unless the store is refactored to create independent editor instances.

## Status semantics

A test that does not exist is not passing. An unavailable feature is tracked as NOT IMPLEMENTED or BLOCKED in `docs/testing/TOOL-COVERAGE-MATRIX.md`.
