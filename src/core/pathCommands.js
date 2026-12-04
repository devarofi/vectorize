/**
 * Pure path-command helpers for the Illustrator-style logo workflow:
 * Join (Ctrl+J), Offset Path and Outline Stroke. All functions are pure —
 * the store wraps them in undoable transactions.
 */

import { cubicSegmentSteps } from '../utils/geometry.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const round = (n) => Math.round(n * 1000) / 1000;

/**
 * Join two open polylines at their nearest endpoint pair: returns
 * `null` when either path is missing, otherwise one merged points array
 * translated so the two endpoints coincide (no duplicated vertex).
 */
export function joinPaths(first, second) {
  if (!first?.points?.length || !second?.points?.length) return null;
  const ends = (ring) => [ring.points[0], ring.points[ring.points.length - 1]];
  const [fa, fb] = ends(first);
  const [sa, sb] = ends(second);
  if (first.closed || second.closed) return null;
  const candidates = [
    { flipA: false, flipB: false, d: dist(fb, sa) }, // a-b + s(a)
    { flipA: false, flipB: true, d: dist(fb, sb) },  // a-b + reversed(s)
    { flipA: true, flipB: false, d: dist(fa, sa) },
    { flipA: true, flipB: true, d: dist(fa, sb) },
  ].sort((x, y) => x.d - y.d);
  const best = candidates[0];
  const a = best.flipA ? [...first.points].reverse() : [...first.points];
  let b = best.flipB ? [...second.points].reverse() : [...second.points];
  // Translate the second chain so its leading endpoint meets the first tail.
  const tail = best.flipA ? a[0] : a[a.length - 1];
  const head = b[0];
  b = b.map((p) => ({ ...p, x: round(p.x + tail.x - head.x), y: round(p.y + tail.y - head.y) }));
  return [...a, ...b.slice(1)];
}

/** Unit normal at a polyline vertex (angle-bisector of both segments). */
function vertexNormal(prev, at, next) {
  const v1 = { x: at.x - prev.x, y: at.y - prev.y };
  const v2 = { x: next.x - at.x, y: next.y - at.y };
  const l1 = Math.hypot(v1.x, v1.y) || 1;
  const l2 = Math.hypot(v2.x, v2.y) || 1;
  let nx = -(v1.y / l1) - (v2.y / l2);
  let ny = (v1.x / l1) + (v2.x / l2);
  // Flip on positive cross so the normal always points outward for both
  // CW and CCW windings (y-down world space).
  if (v1.x * v2.y - v1.y * v2.x > 0) { nx = -nx; ny = -ny; }
  const len = Math.hypot(nx, ny) || 1;
  return { x: nx / len, y: ny / len };
}

/** Approximate offset of a closed ring along every vertex normal. */
export function offsetRing(points, distance) {
  if (!Array.isArray(points) || points.length < 3 || !Number.isFinite(distance) || !distance) return null;
  const n = points.length;
  const out = points.map((at, i) => {
    const prev = points[(i - 1 + n) % n];
    const next = points[(i + 1) % n];
    const normal = vertexNormal(prev, at, next);
    const p = {
      x: at.x + normal.x * distance,
      y: at.y + normal.y * distance,
    };
    if (at.inHandle) p.inHandle = { x: at.inHandle.x + normal.x * distance, y: at.inHandle.y + normal.y * distance };
    if (at.outHandle) p.outHandle = { x: at.outHandle.x + normal.x * distance, y: at.outHandle.y + normal.y * distance };
    return p;
  });
  return out;
}

/**
 * Approximate Outline Stroke for an open polyline: a closed ring built by
 * walking one side (half width) then back the other. Miter joins, square
 * caps. Handles are dropped (the outline is a straight-segment silhouette).
 */
export function strokeOutline(points, width) {
  if (!Array.isArray(points) || points.length < 2 || !(width > 0)) return null;
  const half = width / 2;
  const n = points.length;
  const side = [];
  for (let i = 0; i < n; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    const normal = vertexNormal(prev, points[i], next);
    side.push({ x: points[i].x + normal.x * half, y: points[i].y + normal.y * half });
  }
  const back = [];
  for (let i = 0; i < n; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    const normal = vertexNormal(prev, points[i], next);
    back.push({ x: points[i].x - normal.x * half, y: points[i].y - normal.y * half });
  }
  return [...side, ...back.reverse()];
}
/** Sample one cubic segment (Bézier) into `steps` straight sub-points. */
function cubicSample(p0, c1, c2, p1, steps) {
  const out = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * mt * p0.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * p1.x,
      y: mt * mt * mt * p0.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * p1.y,
    });
  }
  return out;
}

/**
 * Flatten a Bézier path into a straight-segment polyline (used before
 * geometric operations such as Outline Stroke). Handles are dropped.
 */
export function flattenPathPoints(points, { closed = false, steps = 12 } = {}) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const minSteps = Math.max(2, steps);
  const out = [{ x: points[0].x, y: points[0].y }];
  const segmentCount = closed ? points.length : points.length - 1;
  for (let i = 0; i < segmentCount; i += 1) {
    const from = points[i];
    const to = points[(i + 1) % points.length];
    const c1 = from.outHandle || from;
    const c2 = to.inHandle || to;
    const sampleCount = from.outHandle || to.inHandle ? cubicSegmentSteps(from, c1, c2, to, minSteps) : minSteps;
    if (from.outHandle || to.inHandle) out.push(...cubicSample(from, c1, c2, to, sampleCount));
    else if (i < segmentCount) out.push({ x: to.x, y: to.y });
  }
  if (!closed) out.reverse === undefined;
  return out;
}
