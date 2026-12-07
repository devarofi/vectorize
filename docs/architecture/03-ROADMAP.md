# Vectorize — Engineering Roadmap

> Product: browser-based vector editor inspired by Adobe Illustrator  
> Framework: Jetz (`@daevsoft/jetz`)  
> Status: the initial runnable web shell and `/` + `/editor` routes are now present; core correctness stabilization and automated tests remain the next priority.

## Guiding principle

Build a dependable document editor in vertical slices. Every phase should leave the application runnable and testable. Avoid building a large number of disconnected tools before document integrity, selection, history, and persistence are reliable.

## Phase 0 — Stabilize the foundation

**Goal:** make the current core deterministic and testable.

Tasks:
- [ ] Fix the double-commit transaction flow.
- [ ] Make undo/redo availability reactive through Jetz.
- [ ] Define transaction ownership and atomicity.
- [ ] Define global versus layer-local z-order behavior.
- [ ] Correct Shift-click selection/move behavior.
- [ ] Add pointer cancellation and a unified gesture cancellation path.
- [ ] Define behavior for hidden layers and shape insertion.
- [ ] Add unit tests for document, history, geometry, hit testing, viewport.
- [ ] Replace the placeholder npm test script.
- [ ] Add a short developer setup guide.

Acceptance:
- Every document operation creates exactly one history entry.
- Undo and redo restore exact document snapshots.
- Canceled gestures create no history entry and leave no stale preview.
- Selection and z-order semantics are covered by tests.

## Phase 1 — Complete the application shell

**Goal:** make the engine usable as a real web application.

Tasks:
- [x] Add HTML/app bootstrap and a Jetz-driven application root.
- [x] Add initial editor workspace layout: toolbar, canvas, basic layers/properties areas, and status bar.
- [x] Add initial tool selection and keyboard shortcut hints.
- [~] Add Illustrator-inspired menu placeholders, expanded left tool palette, and contextual Properties panel UI; see [04-ILLUSTRATOR-FEATURE-PROGRESS.md](./04-ILLUSTRATOR-FEATURE-PROGRESS.md).
- [ ] Implement menu, layers panel, and properties inspector workflows.
- [~] Add initial responsive layout breakpoints for the expanded toolbar and inspector.
- [ ] Complete responsive behavior for smaller viewports.
- [ ] Add document title and unsaved-change indicator.
- [ ] Add empty state and sample document.
- [ ] Add error boundary/reporting strategy suitable for the app architecture.

Acceptance:
- App starts from documented commands.
- A user can create, select, move, resize, style, and delete basic shapes.
- UI state is derived from the Jetz store; no component mutates document data directly.

## Phase 2 — Document integrity and file workflows

**Goal:** documents can be saved, reopened, and exchanged.

Tasks:
- [ ] Define a versioned native document JSON schema.
- [ ] Add validation and normalization for loaded documents.
- [ ] Add schema migration functions.
- [ ] Add native project save/open.
- [ ] Add browser autosave and crash recovery.
- [ ] Add SVG export from the document model.
- [ ] Add SVG import with sanitization and unsupported-feature handling.
- [ ] Add PNG export through a controlled rendering pipeline.

Acceptance:
- Save/open round trips preserve supported document data.
- Invalid files fail safely with actionable errors.
- Exported SVG is independent of editor overlay UI.
- Autosave does not block pointer interactions.

## Phase 3 — Core vector editing

**Goal:** move from primitive drawing to meaningful vector editing.

Tasks:
- [ ] Add Bézier path segment model.
- [ ] Add Pen tool anchors and handles.
- [ ] Add direct-selection tool for individual anchors/segments.
- [ ] Add multi-select, group, ungroup.
- [ ] Add align and distribute.
- [ ] Add robust object ordering and layer operations.
- [ ] Add stroke caps, joins, dash arrays, fill rules.
- [x] Add transform controls and modifier-key behavior; see [Shift Modifier implementation plan](./05-SHIFT-MODIFIER-PLAN.md).
- [ ] Add snapping to grid, guides, artboard, and object geometry.

Acceptance:
- Paths can be created and edited without converting to raster.
- Group and multi-object operations are undoable.
- Transform behavior is consistent for all supported object types.

## Phase 4 — Professional document features

**Goal:** support common design workflows.

Tasks:
- [ ] Multiple artboards.
- [ ] Rulers, guides, grids, and smart guides.
- [ ] Text objects and font handling strategy.
- [ ] Gradients and gradient stops.
- [ ] Opacity and blend modes.
- [ ] Clipping paths and masks.
- [ ] Symbols/assets library.
- [ ] Color swatches and reusable styles.
- [ ] Lock/hide layer and object controls.
- [ ] Clipboard copy/paste and duplicate.

Acceptance:
- Common logo, icon, illustration, and layout tasks are achievable.
- Document model and serialization support every feature added.

## Phase 5 — Performance and reliability

**Goal:** keep the editor responsive on larger documents.

Tasks:
- [ ] Benchmark SVG reconciliation with realistic document sizes.
- [ ] Add spatial indexing for hit testing if profiling shows need.
- [ ] Add worker-based import/export and expensive geometry operations.
- [ ] Reduce snapshot history memory through measured optimization.
- [ ] Add render scheduling and dirty-region strategy where useful.
- [ ] Add memory/resource cleanup for renderer and event listeners.
- [ ] Add stress tests for thousands of shapes and long undo histories.

Acceptance:
- Performance targets are measured and documented.
- Large documents remain interactive on agreed reference hardware.
- No unbounded event listeners, DOM nodes, or history memory growth.

## Phase 6 — Quality, accessibility, and release

**Goal:** ship a coherent and maintainable product.

Tasks:
- [ ] Keyboard accessibility for menus, panels, and dialogs.
- [ ] Screen-reader labels for controls and tool state.
- [ ] High-contrast and light/dark themes.
- [ ] Localization infrastructure.
- [ ] End-to-end tests for critical workflows.
- [ ] Cross-browser testing.
- [ ] Security review for SVG import and file handling.
- [ ] User documentation and shortcut reference.
- [ ] Release packaging and versioning.

Acceptance:
- Critical workflows pass end-to-end tests.
- Imported SVG cannot execute active content in the editor context.
- Release notes, known limitations, and supported browser matrix are documented.

## Recommended immediate execution order

1. Keep the verified document, history, renderer and interaction foundations stable.
2. Complete the hierarchical document model (groups and nested groups) with undoable group/ungroup operations.
3. Complete Bézier paths and Direct Selection (anchor, segment and handle editing).
4. Make the Layers panel a true object tree with group nesting, selection sync, visibility, locking and reordering.
5. Add toolbar flyouts and alternate-tool selection, including keyboard-accessible behavior.
6. Add selection-aware contextual taskbar actions.
7. Complete advanced transform controls and reference-point behavior.
8. Implement a robust closed-path Boolean geometry engine and expose Pathfinder operations.
9. Add interactive Shape Builder on top of the path-region geometry foundation.
10. Continue with compound paths, clipping masks, and the remaining professional document workflows.

## Illustrator-inspired workflow plan

This is the ordered implementation plan derived from the Illustrator reference screenshot and the current Vectorize feature audit. It is a workflow plan, not a promise of Adobe Illustrator feature parity. Keep controls disabled until the corresponding operation is implemented and covered by tests.

### P0 — Document hierarchy and grouping foundation

- [x] Define a versioned hierarchical scene/document representation that can contain shapes, groups and nested groups without losing existing document compatibility.
- [x] Implement Group and Ungroup as atomic, undoable transactions (multi-parent selections are gathered into one group).
- [x] Preserve child geometry, appearance, order and identity when grouping/ungrouping.
- [x] Define group bounds, hit testing, selection, movement, resize, rotation and deletion behavior.
- [x] Support nested groups and group-aware selection.
- [x] Ensure SVG/native document serialization and import/export preserve supported group hierarchy (compound paths export as even-odd paths, clipping groups as SVG clipPath).
- [x] Add unit, integration and browser regression tests for nested groups, transforms, history and serialization.

**Acceptance:** grouping never changes the visible artwork; group transforms operate consistently; undo/redo restores the exact hierarchy and geometry; nested groups survive save/open and supported SVG round trips. ✅ verified 2026-12-01 (Node + Playwright suites).

### P1 — Direct editing and object workflow

- [x] Complete cubic Bézier segment and handle representation.
- [x] Implement Direct Selection for individual anchors, segments and handles.
- [x] Add anchor add/delete/convert and path close/open operations.
- [x] Upgrade the Layers panel into a hierarchical object tree synchronized with canvas selection.
- [x] Add object rename, reorder, visibility and lock controls; support drag-and-drop ordering.
- [x] Add group isolation mode and clear exit behavior (double-click / Enter to isolate, Esc or double-click outside to exit, dimmed context).
- [x] Add regression coverage for mixed selections, nested groups and locked/hidden descendants.

**Acceptance:** users can edit path geometry without selecting or moving the entire object; Layers and canvas selection remain synchronized; hierarchy operations are undoable. ✅ verified 2026-12-01 including object renaming.

### P2 — Toolbar and contextual workflow

- [x] Consolidate enabled alternatives into primary-tool flyouts for every tool family; disabled/planned tools are organized as disabled flyout entries with explanations and no longer clutter the compact rail.
- [x] Support click interaction, keyboard navigation, Escape dismissal, focus restoration, viewport-clamped placement, touch/long-press and per-family last-used subtool for the current editor session.
- [x] Add selection-aware contextual taskbar with Group/Ungroup, Duplicate, Arrange, Align-left and Delete; context-specific actions by object type (path, group, mixed selection) and active tool.
- [x] Expose selection-gated Group/Ungroup, Arrange, Align-left, Duplicate, Delete and Smooth path; every action declares its prerequisites and disabled actions explain why.
- [x] Add accessible labels, focus handling, taskbar keyboard shortcuts and browser interaction tests for flyouts and contextual actions.

**Acceptance:** tool alternatives are discoverable without permanently widening the toolbar; contextual actions never appear enabled when their prerequisites are not met.

### P3 — Advanced transform and alignment

- [x] Complete transform properties for rotation, scale, shear and reflection.
- [x] Add a nine-point reference point / transform origin selector.
- [x] Add Transform Each and repeat/copy transform workflows (Transform Again repeats the last gesture transform).
- [~] Support align-to selection, key object, artboard and canvas. (Selection, key object — Ctrl/Cmd-click a selected object — and artboard targets are implemented and tested; a canvas target is not modeled yet.)
- [x] Add transform and alignment previews where operations are gesture-based.
- [x] Cover single objects, multi-selection and nested groups with undo/redo tests.

**Acceptance:** numeric and pointer transforms share consistent geometry semantics; reference-point changes produce predictable results for objects and groups. ✅ verified 2026-12-01; align-to-canvas remains open.

### P4 — Pathfinder Boolean geometry

- [x] Select and document a robust path Boolean implementation strategy; define supported fill rules and curve handling before UI activation. (`src/core/booleans.js`: deterministic cubic flattening, segment splitting at intersections, side-probe classification, even-odd hole handling; open paths are rejected with a reason instead of guessing.)
- [x] Normalize supported closed shapes into a common path representation.
- [x] Implement Unite, Minus Front, Intersect and Exclude.
- [x] Implement Divide, Trim, Merge, Crop and Outline as topology support allows. (Divide partitions selection into disjoint regions with topmost-covering styles; Trim removes hidden parts; Merge unites same-style areas after trimming; Crop clips lower artwork by the topmost object; Outline splits boundaries into editable edge segments at intersections. T-vertex touches split boundary segments so results stay closed.)
- [x] Preserve appearance and define deterministic stacking/order rules for generated results.
- [x] Handle open paths, self-intersections, coincident edges and degenerate geometry explicitly (reject safely when unsupported).
- [x] Add geometry fixtures, numerical/tolerance tests, undo/redo tests and browser-level Pathfinder workflows.
- [x] Enable Pathfinder controls individually only after their acceptance tests pass.

**Acceptance:** Boolean output is valid editable vector geometry, deterministic for supported inputs, and never silently corrupts or rasterizes source artwork. ✅ verified 2026-12-01 for all nine Pathfinder operations.

### P5 — Shape Builder and advanced object structures

- [x] Implement region detection from intersecting paths. (`src/core/regions.js`: half-edge face walk over boundaries split at crossings and T-vertices; coincident shared edges are merged so faces close correctly.)
- [x] Add hover preview and add/remove region gestures for Shape Builder. (Hover highlights the face under the pointer; click queues a region for the merge, Alt-click removes it — dequeuing when queued, otherwise erasing it from the artwork in one undoable step; Enter commits, Esc cancels, switching tools commits.)
- [x] Add compound paths and compound-path release (make/release commands, even-odd fill, import/export, hit testing).
- [x] Add clipping masks and release/edit workflows (topmost object is the mask; release restores sibling order).
- [x] Integrate these structures with group hierarchy, Layers, selection, serialization and SVG export.
- [x] Add tests for holes, overlapping regions, nested groups and clipping boundaries.

**Acceptance:** region editing and compound structures remain editable and serialize without losing topology or hierarchy. ✅ verified 2026-12-01 including Shape Builder region merging and region erase.

### P6 — Follow-on professional workflow

- [ ] Expand Appearance stack and reusable graphic styles.
- [ ] Add advanced stroke controls (alignment, arrowheads, variable width and expand stroke).
- [~] Add gradients with editable stops/midpoints and on-canvas annotators, plus patterns and swatches. (Gradient type/angle and per-stop color/offset editing with add/remove are implemented and browser-tested; midpoints, on-canvas annotators and patterns remain pending. A basic fill-color swatch row ships.)
- [x] Single-line text/typography (Type tool, Character panel, SVG `<text>` export) — area type, type-on-path and image placement remain planned.
- [ ] Add multiple artboards, guides, smart guides and workspace customization.
- [~] Add command search, shortcut customization, accessibility and localization improvements. (The Ctrl/Cmd+K command palette with filtering and keyboard navigation is implemented and browser-tested; shortcut customization and localization remain pending; accessible labels ship with the toolbar/taskbar work.)

**Acceptance:** each workflow has a defined document representation, usable inspector controls, import/export behavior and automated regression coverage. ⚠️ partial 2026-12-01: gradient stop editing, swatches and command search are real and tested; the remaining items stay planned.

### Cross-phase engineering rules

- Every user-visible operation must be an undoable transaction or explicitly documented as non-document UI state.
- Keep document model, geometry operations, interaction controller, renderer and panels separated by responsibility.
- Do not use SVG DOM nodes as the source of truth for geometry.
- Prefer deterministic pure geometry functions and test them independently of the UI.
- Preserve existing native document compatibility through explicit schema versions and migrations.
- Never mark a feature complete based on its icon or panel being visible; require real behavior and tests.
- Run Node and Playwright suites after each vertical slice; record user-reported local results accurately.

## Explicit non-goals for the first MVP

Do not begin with:
- Cloud collaboration or real-time multiplayer.
- Complex account/billing infrastructure.
- AI image generation or AI vectorization.
- Dozens of export formats.
- Plugin marketplace.
- Full parity with Adobe Illustrator.

First prove that the browser editor can reliably create, edit, save, reopen, and export vector documents.


## P0/P1 execution status — 2026-12-01

- [x] Add pure nested object-tree primitives and unit coverage (`src/core/hierarchy.js`).
- [x] Add pure path-anchor/Bézier math primitives and unit coverage (`src/core/pathEditing.js`).
- [x] Integrate nested groups into document validation, lookup, bounds, store commands, renderer, hit testing, import/export and Layers object tree.
- [x] Implement Group/Ungroup commands, nested selection, group transforms, lock/visibility, undo/redo and serialization compatibility.
- [x] Integrate Direct Selection anchor/handle hit targets and drag gestures into the interaction controller.
- [x] Render cubic Bézier segments and editable anchors/handles; preserve old polyline paths.
- [x] Add browser coverage for group selection/transforms, nested Layers tree, anchor/handle editing, cancellation, undo/redo and import/export round trips.

## Verification snapshot — 2026-12-01

- Node test suite: 179 passed, 0 failed (`node --test`).
- Playwright browser suite: 38 passed, 0 failed (`pnpm test:browser`) across `editor.spec.js` (16), `toolbar.spec.js` (8), `productivity.spec.js` (4) and `object-model.spec.js` (10).
- New engine modules covered by the suites: `src/core/booleans.js`, `src/core/regions.js`, `src/core/svgTransform.js`, compound/clipping/lock/isolation store commands, transform-each/transform-again/shear/nudge commands, all nine Pathfinder operations, Shape Builder merge/erase/queue, key-object alignment, object renaming, command palette, gradient stop editing, swatches, layer locking and drag reordering.

The isolated helper modules are foundations only; neither P0 nor P1 is considered delivered until the integration checklist above is complete.


## P0/P1 integration update — 2026-12-01

### P0 — document hierarchy and group workflow
- [x] Store nested group nodes in the existing layer document model without invalidating legacy flat documents.
- [x] Recursive document lookup, visible-object flattening, bounds, validation and duplicate-ID checks.
- [x] Group/Ungroup selected siblings with stable stacking order and nested-group support.
- [x] Group-aware move, resize, rotate, reflect, appearance edits, delete, duplicate and arrange operations.
- [x] Render nested groups as SVG `<g>` nodes and respect ancestor visibility.
- [x] Add Group/Ungroup Object-menu commands and Ctrl/Cmd+G / Ctrl/Cmd+Shift+G shortcuts.
- [x] Add nested object rows, visibility toggles and selection synchronization in the Layers panel.
- [x] Preserve nested groups through SVG import/export (untransformed SVG groups).
- [~] P0 remaining: lock/isolation mode, cross-parent multi-selection grouping, object drag-reordering, and transformed SVG group import.

### P1 — direct path editing
- [x] Preserve absolute Bézier in/out handles in path document geometry and validation.
- [x] Render cubic SVG path segments and hit-test their curves.
- [x] Direct Selection anchor movement with live preview and one-step undo/redo.
- [x] Anchor Point Tool creates mirrored handles and edits existing handles.
- [x] Add/Delete Anchor Point tools; cubic insertion uses De Casteljau subdivision.
- [x] Preserve Bézier handles through resize, rotation, reflection and SVG import/export.
- [x] Add anchor/handle SVG overlays and tool-specific interaction profiles.
- [~] P1 remaining: independent-handle conversion UX, segment-level selection, curvature tool, and richer anchor constraints/keyboard nudging.

### Verification result — P0/P1 integration slice
- [x] Node suite: user reported `pnpm test` — **119 passed, 0 failed** (2026-12-01).
- [x] Browser suite: user reported `pnpm test:browser` — **14 passed, 0 failed** (2026-12-01).
- Covered workflows include nested group model/rendering, Group/Ungroup, hierarchy transforms and object commands, Bézier anchor/handle editing, Direct Selection and anchor tools, plus SVG group/path round-trip.
- This verifies the delivered P0/P1 integration slice at that point in time, not every remaining item in P0/P1. The remaining items below stay open.
- [x] Re-run both suites after the later P2 flyout/contextual-taskbar commits; verified green on 2026-12-01 (`pnpm test` 129 passed / 0 failed, `pnpm test:browser` 24 passed / 0 failed).


## Regression follow-up — user-reported P0/P1 test failures (2026-12-01)

Fixes committed:
- Direct Selection (`directSelect`) is now declared `active` in the interaction profile catalog; the existing profile test enforces this.
- SVG renderer now passes the selected-ID set through recursive group rendering. Nested group descendants no longer reference an undefined selection variable; this restores nested `<g data-id>` rendering.
- Bézier pointer-move now updates preview only. The final anchor/handle geometry is committed once on pointer-up, preventing one history entry per pointer-move event and restoring predictable undo/redo.
- Browser regression coverage now verifies two-step Bézier undo/redo and nested SVG group parent-child structure on import and round-trip.

**Verification status:** after the regression fixes, the user reported `pnpm test` with **119 passed, 0 failed** and `pnpm test:browser` with **14 passed, 0 failed** on 2026-12-01. The delivered P0/P1 integration slice therefore has positive local test results. The remaining P0/P1 items listed above are still incomplete; do not mark the entire P0/P1 phase complete.


## P2 implementation status — 2026-12-01

- [x] Consolidated enabled alternatives into accessible flyouts for Selection, Path, Shape, Paint and Navigation; each family retains one primary tool.
- [x] Keyboard navigation, active radio state, Escape dismissal, outside-click dismissal and focus restoration.
- [x] Per-family last-used subtool remembered for the current editor session.
- [x] Selection-aware contextual taskbar with selection-gated Group/Ungroup and existing Duplicate/Arrange/Delete commands.
- [x] Browser regression scenarios added for flyout navigation and contextual taskbar workflows, including Duplicate and Group/Ungroup.
- [x] P2 completion increment (2026-12-01): compact toolbar with organized planned-tool flyouts, viewport-clamped placement, touch/long-press, remembered subtool with session persistence, selection-type/tool-aware contextual actions with prerequisite gating and reasons, taskbar keyboard shortcuts and focus order.
- [x] Latest-main verification (2026-12-01): `pnpm test` = **129 passed / 0 failed**; `pnpm test:browser` = **24 passed / 0 failed**. P2 is complete and verified.
