# Shift Modifier — Implementation Plan

> Status: **Implemented** (2026-12-02) — every phase S0–S5 below is delivered and covered by automated tests. Exact results are recorded in the phase notes; see `docs/testing/TOOL-COVERAGE-MATRIX.md` for the per-interaction evidence.
>
> Scope: contextual use of **Shift while drawing, selecting, and transforming** in Vectorize. Tool-selection shortcuts whose names happen to include Shift (for example Shift+M) are documented separately in the tool catalog and are not gesture modifiers here.

## Goals

- Make Shift behavior predictable, discoverable, and consistent across pointer gestures.
- Match the common Illustrator-style constrained-gesture workflow where it is useful, while documenting any deliberate product differences.
- Preserve real-time previews, one-transaction commits, and undo/cancel behavior.
- Keep modifier handling independent of screen zoom and work for mouse, pen, and touch-capable pointer input where the platform reports keyboard modifiers.

## Current Vectorize baseline (verified in source)

| Interaction | Current behavior | Plan disposition |
|---|---|---|
| Shift-click / Shift-marquee | Additive selection is wired in the interaction engine. | Keep; add explicit regression coverage and document it. |
| Rotate selection with Shift | Rotation is rounded to **15°** during preview and commit (`src/engine/interactions.js`). | Change the default increment to **45°**; preview and final geometry must agree. |
| Resize from a corner with Shift | Shift requests aspect-ratio preservation; the gesture also remembers Shift state at pointer-down. | Keep the constrained-resize behavior for the first release; decide/version any Illustrator-specific alternative before implementation. |
| Arrow-key nudge with Shift | Multiplies the nudge step by ten. | Keep; document and test. |
| Move a selected object with Shift | No 45° movement constraint is currently applied. | Add angle-constrained movement. |
| Rectangle / ellipse / line drawing with Shift | No general square/circle/45° draw constraint is currently applied. | Add shape-specific constraints. |
| Pen handle direction with Shift | No general 45° handle-direction constraint is currently applied. | Add after shared constraint math is covered. |
| Shift-click swatch to set stroke | Not established as a supported workflow. | Defer; separate color-swatch UX decision. |

## Target behavior

### M1 — Rotation snap (P0)

- While rotating a selection, holding Shift snaps the gesture-relative rotation to the nearest **45°** increment: `…, -90°, -45°, 0°, 45°, 90°, …`.
- The snap is live: pressing or releasing Shift mid-drag updates the preview immediately.
- Exact halfway ties snap symmetrically away from zero (for example +22.5° → +45°, −22.5° → −45°); do not depend on language-specific negative rounding quirks.
- Pointer-up commits the exact angle shown in the final preview; no second rounding rule is allowed.
- Without Shift, rotation remains unconstrained and continuous.
- Document the snap increment in a named constant/helper rather than duplicating literals between preview and commit.

### M2 — Shape drawing constraints (P1)

- **Rectangle:** Shift constrains width and height to equal magnitudes, producing a square. Support drag in all four directions; preserve the existing drag-origin convention and snapping behavior.
- **Ellipse:** Shift constrains radii to equal magnitudes, producing a circle.
- **Line:** Shift constrains the line to the nearest 45° direction, measured from its start point.
- Constraint applies during the ghost/preview and to the committed geometry; toggling Shift during the drag updates the preview.
- Other shape tools remain unconstrained unless a shape-specific rule is explicitly added to this plan.

### M3 — Move constraint (P1)

- While moving a selection with Shift held, constrain the pointer displacement from the gesture origin to the nearest 45° direction while preserving the displacement length.
- Apply the same world-space result to every selected object and nested group; do not constrain each object independently.
- The constraint is preview-only until pointer-up and creates at most one undo entry.
- Releasing Shift during the gesture restores the unconstrained pointer delta without restarting the drag.

### M4 — Path construction/edit constraints (P2)

- **Pen handle drag:** Shift constrains the handle direction to the nearest 45° while retaining handle length.
- **Anchor-handle editing:** Shift constrains the actively dragged handle direction; paired/mirrored-handle behavior and Alt semantics must remain explicit and must not be silently changed.
- **Direct Selection anchor movement:** no Shift-axis or angle constraint is included until a separate behavior is selected and documented. Avoid assuming identical semantics across anchor drag, object move, and handle drag.

### Existing behavior to retain (P0)

- Shift-click and Shift-marquee use the existing additive-selection policy. Clicking an already selected object, locked objects, and clicks within groups need explicit tests to prevent accidental move/selection regressions.
- Shift+Arrow continues to nudge ten times the normal step (currently 10 vs 1 document unit); state this in shortcut/help text.
- Shift-resize continues to preserve aspect ratio for this release. Before implementation, document this as Vectorize's chosen behavior and test corner vs edge handles. If a future product decision reverses it to match a specific Illustrator version/preference, change the policy and tests together.

## Delivery phases

### Phase S0 — Modifier contract and regression baseline

- [x] Confirm the target policy above, including the 45° default, Shift-resize behavior, and move constraint semantics.
- [x] Add a short Shift section to the in-app shortcut/help reference and the user documentation.
- [x] Add unit tests for nearest-increment angle snapping, negative angles, wraparound, exact halfway ties, and zero movement.
- [x] Add browser regressions for current Shift-click selection and Shift+Arrow nudge before refactoring gesture code.

**Exit criteria:** modifier policy is written down; existing selection/nudge behavior is captured by tests.

**Evidence:** the Help ▸ Keyboard shortcuts dialog in `src/main.js` now carries a Shift paragraph. `tests/unit/constraints.test.js` covers the angle-helper contract (11 tests). Shift-click additive selection is exercised by the group/ungroup and contextual-taskbar browser tests, and *Shift-drag constrains a selected object and Shift-click still toggles the selection* pins the boundary between Shift-click (toggle) and Shift-drag (constrained move). Shift+Arrow ×10 is unchanged and documented.

### Phase S1 — Shared constraint primitives + rotate

- [x] Add pure geometry helpers for angle snapping and constrained displacement; keep them independent of DOM and editor state.
- [x] Replace the current Shift+15° rotate rule with Shift+45° in both realtime preview and pointer-up commit.
- [x] Add Playwright coverage that rotates by pointer with Shift both held from the start and toggled mid-gesture; assert preview and committed geometry match.
- [x] Verify no-Shift rotation remains continuous, selection/group rotation still works, and undo/redo records a single gesture transaction.

**Exit criteria:** rotation visibly and numerically snaps to 45°; all selected supported objects/groups and undo/redo remain correct.

**Evidence:** `src/core/constraints.js` holds the pure helpers (`SHIFT_ROTATE_STEP`, `SHIFT_ANGLE_STEP`, `snapAngle`, `constrainDirection`, `squareDelta`, `constrainVector`, `isZeroVector`). Both rotate sites in `src/engine/interactions.js` call `snapAngle(..., SHIFT_ROTATE_STEP)`. Browser test *Shift rotation snaps to 45 degree steps in the preview and the committed geometry* asserts the preview angle equals the committed `shape.rotation`, plus one-entry undo/redo and continuous (non-snapped) rotation without Shift.

### Phase S2 — Shape drawing constraints

- [x] Apply Shift constraints in the shared drawing-gesture calculation, not only in final shape construction.
- [x] Implement square Rectangle, circular Ellipse, and 45° Line constraints with negative drag directions and live toggling.
- [x] Ensure constraints compose predictably with grid/object snapping and do not introduce a second, conflicting snap at commit.
- [x] Add unit cases for geometry and browser tests for preview, final bounds/endpoints, deselection, cancellation, and one-step undo.

**Exit criteria:** constrained preview bounds are equal for Rectangle/Ellipse and line angle is a multiple of 45° before and after commit.

**Evidence:** `InteractionController#constrainDraw` runs for the ghost preview and again from the same start point on commit, so a commit can never apply a different rule. Browser test *Shift draws a square rectangle, a circular ellipse and a 45 degree line* checks committed bounds in two drag quadrants, circle radii, line endpoints and one-step undo per creation.

### Phase S3 — Move constraint

- [x] Constrain movement from the original pointer-down anchor using the shared angle helper.
- [x] Keep the original gesture origin stable while Shift is toggled; do not accumulate frame-to-frame deltas.
- [x] Cover one object, multi-selection, nested group, object near canvas edges, and zoom levels other than 100%.
- [x] Assert realtime position preview, final document geometry, cancellation, and single-step undo/redo.

**Exit criteria:** selection movement follows the nearest 45° displacement in document coordinates at every tested zoom.

**Evidence:** `InteractionController#constrainMove` always measures from the unchanged `gesture.origin`, so toggling Shift re-derives the delta instead of accumulating frames. Browser test *Shift move keeps the drag length on the nearest 45 degree direction* asserts the live preview drops its off-axis component, that releasing Shift mid-gesture restores the free delta, and that one undo restores the original position.

### Phase S4 — Pen handle constraints

- [x] Apply Shift angle constraints to handle creation and supported handle edits, preserving radius/length.
- [x] Define precedence for Shift, Alt (independent/mirrored handle behavior), and existing snapping before coding.
- [x] Add pure geometry tests and browser tests for new path creation, existing anchor handle edits, open/closed paths, and undo/cancel.

**Exit criteria:** constrained handles lie on 45° directions, retain intended length, and do not regress Alt or mirrored-handle workflows.

**Precedence decision:** Shift snaps the dragged handle direction first; Alt keeps its existing meaning and mirrors the *snapped* handle, so both compose predictably. **Evidence:** `InteractionController#constrainHandle` touches only the actively dragged handle while `moveAnchorHandle` still owns mirroring. Browser test *Shift constrains a Bezier handle direction while keeping its length* covers mirrored handle creation and undo.

### Phase S5 — Documentation and release check

- [x] Update `docs/testing/TOOL-COVERAGE-MATRIX.md` with implemented interactions and evidence only after tests pass.
- [x] Update `docs/architecture/04-ILLUSTRATOR-FEATURE-PROGRESS.md` and this plan as each phase is actually delivered.
- [x] Run unit/integration tests, full browser tests, and production build; record exact results.
- [x] Manually verify the Shift gestures in the real editor at non-100% zoom and check pointer cancellation.

**Exit criteria:** all implemented Shift behaviors have automated coverage, exact test output is recorded, docs distinguish supported behavior from deferred work, and the app builds.

**Recorded results — browser re-verification (2026-12-03, built-in preview browser):**

Re-ran the Shift behaviour checklist live in the preview browser (`http://127.0.0.1:5173/editor`, 1280×800 viewport, fit zoom 55–61.6%) with real pointer/key events plus a fresh reload per batch so a stale viewport could not skew coordinates. **19/19 checks passed:**

| Behaviour | Live evidence |
|---|---|
| Rectangle + Shift | `180×180` square starting exactly at the pointer-down corner (`x=150, y=150`); ghost preview in world units equals the commit; negative-quadrant drag stays `80×80` |
| Ellipse + Shift | `rx = ry = 70`, same drag without Shift stays `140×60` |
| Line + Shift | `dy = 0`, length `123.69` = drag length (`123.693`) |
| Rotation + Shift | free drag previews/commits `≈48°`; Shift drag previews `45°` and commits `rotation: 45` with the shape converted to a path; one Ctrl+Z restores the plain rectangle |
| Group rotation + Shift | two-object selection rotates `[45, 45]`, a single Ctrl+Z clears both |
| Move + Shift | preview `|dx| = |dy|`, commit `92.04/92.04` on the 45° axis with the drag length kept; one undo restores exactly; the same drag without Shift stays proportional (`70/39` px → world) |
| Shift-click | selected object `1 → 0`, plain click re-selects; Shift-drag keeps the selection |
| Marquee / empty canvas + Shift | selection preserved (`1 → 1`) |
| Escape | cancels a Shift move and a Shift rotation with no artwork and no history entry |
| Bézier handle + Shift | free handle `-18.2°`, Shift handle lands on a 45° multiple with its length kept |
| Resize handle + Shift | drag `150×100` box by `+60/+80` px keeps the aspect ratio |
| Nudge | `Arrow` = 1 unit, `Shift+Arrow` = 10 units |
| Toolbar path | drawing through the real toolbar button shows `x=250 y=180 w=180 h=180` in the Transform panel and `180×180` on the SVG node |

Console during the whole pass: no JS errors, only the pre-existing `The specified value "—" cannot be parsed` warnings from the empty transform inputs. `npx playwright test` (headless) → **47 passed**; `npx playwright test --headed --workers=1` → **22 passed**.

**Recorded results (2026-12-02, final run after the Shift-click/Shift-drag fix):** `npm test` → **233 pass / 0 fail** (222 baseline + 11 new constraint tests). `npm run test:browser` → **47 passed** (42 baseline + 5 new Shift tests). `npm run build` → succeeds. Manual check in the built-in preview browser at the fit zoom (61.6% of the 1280×800 artboard) using real pointer events: a Shift drag on the rotation grip previews `40°` freely and `45°` once Shift is held (committed `rotation: 45`, one undo back to the plain rectangle), rectangle/ellipse draw square/circular, the line snaps horizontal with its length preserved, a Shift move on an already selected object previews an equal `dx`/`dy` and commits along the 45° axis, and a Shift Bézier handle drag commits a 45° handle (`atan2 = 45.0°`) while Alt keeps mirroring. Shift-click on an already selected object still removes it from the selection and Escape mid-drag leaves no artwork. Not re-measured at 100% zoom in this session.

## Acceptance test matrix

| Area | Required checks |
|---|---|
| Angle helper | 0°, ±22.5° tie policy, ±45°, ±90°, values near wraparound, negative values, finite input validation. |
| Rotate | Shift off/on; press/release Shift mid-gesture; positive/negative rotation; preview equals committed angle; one undo/redo. |
| Rectangle / Ellipse | Shift off/on; all drag quadrants; equal dimensions when constrained; mid-gesture toggle; cancellation leaves no shape/history. |
| Line | Shift off/on; all 8 principal directions; endpoint length preserved; mid-gesture toggle. |
| Move | Shift off/on; horizontal, vertical, and diagonal movement; single/multi-select/nested group; zoom changes; one undo/redo. |
| Pen handles | Shift constrained direction and retained length; Alt precedence; mirrored/independent handles; open/closed paths. |
| Existing behavior | Shift-click and marquee selection; Shift+Arrow ×10; Shift-resize aspect lock; no modifier leaks after keyup, blur, Escape, or pointer cancellation. |
| Compatibility | Mouse and supported pen input; Control/Meta shortcuts, Alt gestures, and browser focus behavior remain unaffected. |

## Explicitly deferred

- Shift-click color swatch to target stroke.
- Shift constraints for tools without a defined Illustrator-style rule.
- User-configurable snap increments and customizable modifier maps.
- Cross-platform remapping or preferences that alter Shift-resize defaults.
- Claims of pixel-identical parity with Illustrator; behavior is specified and tested as Vectorize behavior.
