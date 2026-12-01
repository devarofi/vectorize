

## P0/P1 execution status — 2026-12-01

- [~] Add pure nested object-tree primitives and unit coverage (`src/core/hierarchy.js`).
- [~] Add pure path-anchor/Bézier math primitives and unit coverage (`src/core/pathEditing.js`).
- [ ] Integrate nested groups into document validation, lookup, bounds, store commands, renderer, hit testing, import/export and Layers object tree.
- [ ] Implement Group/Ungroup commands, nested selection, group transforms, lock/visibility, undo/redo and serialization compatibility.
- [ ] Integrate Direct Selection anchor/handle hit targets and drag gestures into the interaction controller.
- [ ] Render cubic Bézier segments and editable anchors/handles; preserve old polyline paths.
- [ ] Add browser coverage for group selection/transforms, nested Layers tree, anchor/handle editing, cancellation, undo/redo and import/export round trips.

The isolated helper modules are foundations only; neither P0 nor P1 is considered delivered until the integration checklist above is complete.
