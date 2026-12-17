/**
 * Blend: interpolated in-between shapes (Illustrator's Object ▸ Blend ▸ Make).
 * Pure geometry/colour helpers.
 */
import { flattenPathPoints } from './pathCommands.js';

/** `count` points evenly spaced by arc length around a closed polyline. */
export function resampleClosed(points, count) {
  const poly = [...points, points[0]];
  const lens = [0];
  for (let i = 1; i < poly.length; i += 1) lens.push(lens[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y));
  const total = lens.at(-1) || 1;
  const out = [];
  let seg = 1;
  for (let k = 0; k < count; k += 1) {
    const target = (k / count) * total;
    while (seg < lens.length - 1 && lens[seg] < target) seg += 1;
    const span = lens[seg] - lens[seg - 1] || 1;
    const t = (target - lens[seg - 1]) / span;
    out.push({ x: poly[seg - 1].x + (poly[seg].x - poly[seg - 1].x) * t, y: poly[seg - 1].y + (poly[seg].y - poly[seg - 1].y) * t });
  }
  return out;
}

const signedArea = (pts) => pts.reduce((sum, p, i) => { const q = pts[(i + 1) % pts.length]; return sum + (p.x * q.y - q.x * p.y); }, 0);

/**
 * Closed-shape intermediates between outlines A and B.
 * @returns {{x:number,y:number}[][]} `steps` polylines (excluding A and B themselves)
 */
export function blendOutlines(a, b, steps, { samples = 72 } = {}) {
  const flat = (pts) => {
    const f = flattenPathPoints(pts, { closed: true, steps: 14 });
    return f.length > 1 && Math.hypot(f[0].x - f.at(-1).x, f[0].y - f.at(-1).y) < 1e-6 ? f.slice(0, -1) : f;
  };
  let pa = resampleClosed(flat(a), samples);
  let pb = resampleClosed(flat(b), samples);
  if (signedArea(pa) * signedArea(pb) < 0) pb = [...pb].reverse();
  // Rotate B's start so corresponding points are as close as possible (no twisting).
  let bestShift = 0, best = Infinity;
  for (let s = 0; s < samples; s += 1) {
    let sum = 0;
    for (let i = 0; i < samples; i += 4) { const q = pb[(i + s) % samples]; sum += Math.hypot(pa[i].x - q.x, pa[i].y - q.y); }
    if (sum < best) { best = sum; bestShift = s; }
  }
  pb = pb.map((_, i) => pb[(i + bestShift) % samples]);
  const out = [];
  for (let s = 1; s <= steps; s += 1) {
    const t = s / (steps + 1);
    out.push(pa.map((p, i) => ({ x: p.x + (pb[i].x - p.x) * t, y: p.y + (pb[i].y - p.y) * t })));
  }
  return out;
}

/** Linear interpolation between two #rrggbb colours (null/none handled by the caller). */
export function lerpHex(a, b, t) {
  const pa = /^#([0-9a-f]{6})$/i.exec(a || ''), pb = /^#([0-9a-f]{6})$/i.exec(b || '');
  if (!pa || !pb) return t < 0.5 ? a : b;
  const na = parseInt(pa[1], 16), nb = parseInt(pb[1], 16);
  const ch = (shift) => Math.round(((na >> shift) & 255) * (1 - t) + ((nb >> shift) & 255) * t).toString(16).padStart(2, '0');
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}
