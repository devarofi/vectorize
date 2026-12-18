/** Arc-length sampling along a polyline ("spine"): used by Scatter and Blend along spine. */
import { flattenPathPoints } from './pathCommands.js';

export function flattenSpine(points, closed = false) {
  const flat = flattenPathPoints(points, { closed, steps: 16 });
  const out = [];
  for (const p of flat) if (!out.length || Math.hypot(p.x - out.at(-1).x, p.y - out.at(-1).y) > 1e-6) out.push({ x: p.x, y: p.y });
  return out;
}

export function polylineLength(poly) {
  let total = 0;
  for (let i = 1; i < poly.length; i += 1) total += Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y);
  return total;
}

/** `count` samples (>=2 includes both ends) with position, tangent angle (radians) and t (0..1). */
export function sampleSpine(poly, count) {
  if (poly.length < 2 || count < 1) return [];
  const lens = [0];
  for (let i = 1; i < poly.length; i += 1) lens.push(lens[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y));
  const total = lens.at(-1) || 1;
  const out = [];
  let seg = 1;
  for (let k = 0; k < count; k += 1) {
    const t = count === 1 ? 0.5 : k / (count - 1);
    const target = t * total;
    while (seg < lens.length - 1 && lens[seg] < target) seg += 1;
    const span = lens[seg] - lens[seg - 1] || 1;
    const u = Math.min(1, Math.max(0, (target - lens[seg - 1]) / span));
    const a = poly[seg - 1], b = poly[seg];
    out.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, angle: Math.atan2(b.y - a.y, b.x - a.x), t });
  }
  return out;
}

/** Samples spaced about `spacing` apart. */
export function sampleBySpacing(poly, spacing) {
  const total = polylineLength(poly);
  const count = Math.max(2, Math.min(2000, Math.round(total / Math.max(1, spacing)) + 1));
  return sampleSpine(poly, count);
}

/** Map anchor positions and handles through `fn`. */
export function mapAnchorPoints(points, fn) {
  return points.map((p) => {
    const q = fn(p);
    const out = { ...p, x: q.x, y: q.y };
    if (p.inHandle) out.inHandle = fn(p.inHandle);
    if (p.outHandle) out.outHandle = fn(p.outHandle);
    return out;
  });
}
