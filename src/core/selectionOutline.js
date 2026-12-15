/**
 * The lines that trace a selected object, in world coordinates: the path
 * itself (not its bounding box), as Illustrator shows it.
 */

import { shapeToPath } from './freeform.js';
import { textBox } from './document.js';

function textOutline(g) {
  if (g.flow?.type === 'path') return { points: g.flow.points, closed: Boolean(g.flow.closed) };
  if (g.flow?.type === 'area') {
    const { x, y } = g, { width, height } = g.flow;
    return { closed: true, points: [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }] };
  }
  if (g.flow?.type === 'vertical') {
    const box = textBox({ ...g, matrix: undefined });
    return { closed: false, points: [{ x: g.x, y: box.y }, { x: g.x, y: box.y + box.height }] };
  }
  // Point text: its baseline.
  const width = textBox({ ...g, flow: undefined, matrix: undefined, glyphs: undefined }).width;
  const x = g.x - (g.anchor === 'middle' ? width / 2 : g.anchor === 'end' ? width : 0);
  return { closed: false, points: [{ x, y: g.y }, { x: x + width, y: g.y }] };
}

function applyMatrix([a, b, c, d, e, f], p) {
  return { x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f };
}

/** Every visible contour of a shape (groups included): [{ points, closed }]. */
export function selectionContours(shape) {
  if (!shape || shape.visible === false) return [];
  if (shape.kind === 'group') return (shape.children || []).flatMap(selectionContours);
  const g = shape.geometry;
  if (shape.kind === 'compound') {
    return (g.subpaths || []).filter((ring) => ring.points.length > 1)
      .map((ring) => ({ points: ring.points, closed: ring.closed !== false }));
  }
  if (shape.kind === 'mesh') return [{ points: g.clip, closed: true }];
  if (shape.kind === 'text') {
    const contour = textOutline(g);
    if (!g.matrix) return [contour];
    const map = (p) => p && applyMatrix(g.matrix, p);
    return [{ ...contour, points: contour.points.map((p) => ({ ...map(p), inHandle: map(p.inHandle), outHandle: map(p.outHandle) })) }];
  }
  const path = shapeToPath(shape);
  return path && path.points.length > 1 ? [path] : [];
}
