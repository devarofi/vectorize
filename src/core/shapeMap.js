/**
 * Point mapping for any document node: the shared base of the transform,
 * deform and perspective tools. Matrices are SVG order [a, b, c, d, e, f].
 */

import { cloneDocument, shapeBounds } from './document.js';
import { shapeToPath, flattenOutline, resample, simplifyPoints } from './freeform.js';
import { unionAll } from '../utils/geometry.js';

export const IDENTITY = [1, 0, 0, 1, 0, 0];
export const applyMatrix = (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
/** `multiply(a, b)` applies b first, then a. */
export const multiply = (a, b) => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];
export function invert(m) {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12;
  const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}
const about = (m, c) => multiply([1, 0, 0, 1, c.x, c.y], multiply(m, [1, 0, 0, 1, -c.x, -c.y]));
export const rotation = (degrees, center) => {
  const t = degrees * Math.PI / 180;
  return about([Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0], center);
};
export const scaling = (sx, sy, center) => about([sx, 0, 0, sy, 0, 0], center);
export const shearing = (kx, ky, center) => about([1, ky, kx, 1, 0, 0], center);
/** Mirror across the line through `center` at `degrees` from the x axis. */
export const reflection = (degrees, center) => {
  const t = degrees * Math.PI / 90;
  return about([Math.cos(t), Math.sin(t), Math.sin(t), -Math.cos(t), 0, 0], center);
};

const mapPoint = (fn) => (p) => {
  const out = { ...p, ...fn(p) };
  if (p.inHandle) out.inHandle = fn(p.inHandle);
  if (p.outHandle) out.outHandle = fn(p.outHandle);
  return out;
};

/** Turn a rect, ellipse or line into an editable path (mutates). */
export function toPathShape(shape) {
  if (shape.kind !== 'rect' && shape.kind !== 'ellipse' && shape.kind !== 'line') return shape;
  const outline = shapeToPath(shape);
  shape.kind = 'path';
  shape.geometry = { points: outline.points.map((p) => ({ ...p })), closed: outline.closed };
  return shape;
}

/**
 * Copy of `node` with every point passed through `fn`. Pass `matrix` when the
 * mapping is affine so live text can follow it too.
 */
export function mapShape(node, fn, { matrix = null } = {}) {
  const shape = cloneDocument(node);
  const visit = (item) => {
    if (item.kind === 'group') { item.children.forEach(visit); return; }
    const g = item.geometry;
    if (item.kind === 'text') {
      if (matrix) g.matrix = multiply(matrix, g.matrix || IDENTITY);
      else {
        const moved = fn({ x: g.x, y: g.y });
        g.x = moved.x; g.y = moved.y;
      }
      return;
    }
    if (item.kind === 'compound') {
      g.subpaths = g.subpaths.map((ring) => ({ ...ring, points: ring.points.map(mapPoint(fn)) }));
      return;
    }
    toPathShape(item);
    item.geometry.points = item.geometry.points.map(mapPoint(fn));
    if (item.geometry.clip) item.geometry.clip = item.geometry.clip.map(mapPoint(fn));
  };
  visit(shape);
  return shape;
}

export const transformShape = (node, matrix) => mapShape(node, (p) => applyMatrix(matrix, p), { matrix });

/** Replace outlines with dense straight segments so a brush can bend them. */
export function densifyShape(node, step) {
  const shape = cloneDocument(node);
  const visit = (item) => {
    if (item.kind === 'group') { item.children.forEach(visit); return; }
    if (item.kind === 'text' || item.kind === 'mesh') return;
    const g = item.geometry;
    if (item.kind === 'compound') {
      g.subpaths = g.subpaths.map((ring) => ({ ...ring, points: resample([...ring.points, ring.points[0]], step).slice(0, -1) }));
      return;
    }
    toPathShape(item);
    const { points, closed } = item.geometry;
    const flat = flattenOutline(points, closed);
    const dense = resample(closed ? [...flat, flat[0]] : flat, step);
    item.geometry.points = closed ? dense.slice(0, -1) : dense;
  };
  visit(shape);
  return shape;
}

/** Drop points that a deform did not need. */
export function relaxShape(shape, tolerance) {
  const visit = (item) => {
    if (item.kind === 'group') { item.children.forEach(visit); return; }
    if (item.kind !== 'path' || item.geometry.points.length < 8) return;
    const { points, closed } = item.geometry;
    const kept = simplifyPoints(closed ? [...points, points[0]] : points, tolerance);
    item.geometry.points = closed ? kept.slice(0, -1) : kept;
  };
  visit(shape);
  return shape;
}

export const boundsOfNodes = (nodes) => unionAll(nodes.map(shapeBounds));
export const centerOf = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
