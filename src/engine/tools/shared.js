/** Helpers shared by the modular tools. */

import { findShape, createPath } from '../../core/document.js';
import { hitTest } from '../../core/hitTest.js';
import { shapeToPath } from '../../core/freeform.js';

export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Topmost selectable leaf under `p` (tolerance in screen px). */
export const hitLeaf = (ctx, p, tolerance = 6) => hitTest(ctx.store.selectableShapes(), p, tolerance, ctx.scale());

/** The selection if any, otherwise the object under the pointer. */
export function targetsAt(ctx, p) {
  const selected = ctx.store.selectedNodes();
  if (selected.length) return selected;
  const hit = hitLeaf(ctx, p);
  return hit ? [hit] : [];
}

/** Leaf shapes of a list of nodes. */
export const leaves = (nodes) => nodes.flatMap((node) => (node.kind === 'group' ? leaves(node.children) : [node]));

/** Selected leaves, or every selectable leaf when nothing is selected. */
export function workingSet(ctx) {
  const selected = leaves(ctx.store.selectedNodes());
  return selected.length ? selected : ctx.store.selectableShapes();
}

export const nodeById = (ctx, id) => findShape(ctx.store.doc.peek(), id)?.shape;

export const pathLike = (source, points, closed) => Object.assign(
  createPath(points, { closed }, { ...source.style }), { name: source.name },
);

/** Editable anchors of a leaf, or null for text, compound and mesh shapes. */
export const anchorsOf = (shape) => shapeToPath(shape);

/** Nearest anchor of the given shapes within `px` screen pixels. */
export function nearestAnchor(ctx, shapes, p, px = 10) {
  let best = px / ctx.scale(), found = null;
  for (const shape of shapes) {
    anchorsOf(shape)?.points.forEach((point, index) => {
      const d = distance(p, point);
      if (d <= best) { best = d; found = { shape, index }; }
    });
  }
  return found;
}

/** Guide items showing the anchors and handles of each shape. */
export function anchorGuides(shapes) {
  return shapes.flatMap((shape) => (anchorsOf(shape)?.points || []).flatMap((point) => [
    ...[point.inHandle, point.outHandle].filter(Boolean).flatMap((handle) => [
      { type: 'line', a: point, b: handle }, { type: 'circle', at: handle, r: 3, cls: 'handle-dot' },
    ]),
    { type: 'circle', at: point, r: 4, cls: 'handle-dot' },
  ]));
}
