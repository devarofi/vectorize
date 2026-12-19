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

/** Position and tangent at fraction t (0..1) of a polyline's length. */
export function makeSpineLookup(poly) {
  const lens = [0];
  for (let i = 1; i < poly.length; i += 1) lens.push(lens[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y));
  const total = lens.at(-1) || 1;
  return (t) => {
    const target = Math.min(1, Math.max(0, t)) * total;
    let lo = 1, hi = lens.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (lens[mid] < target) lo = mid + 1; else hi = mid; }
    const a = poly[lo - 1], b = poly[lo];
    const span = lens[lo] - lens[lo - 1] || 1;
    const u = Math.min(1, Math.max(0, (target - lens[lo - 1]) / span));
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  };
}

/** Densify a polygon/polyline so no segment is longer than `maxSegment`. */
export function densify(points, closed, maxSegment = 4) {
  const out = [];
  const count = points.length;
  const last = closed ? count : count - 1;
  for (let i = 0; i < last; i += 1) {
    const a = points[i], b = points[(i + 1) % count];
    const n = Math.min(200, Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / maxSegment)));
    for (let k = 0; k < n; k += 1) out.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n });
  }
  if (!closed) out.push(points.at(-1));
  return out;
}

/**
 * Bend artwork along a spine: artwork x (within `box`) maps to spine fraction [t0,t1],
 * artwork y (relative to the box centre) becomes an offset along the spine normal.
 */
export function bendOutline(points, closed, box, lookup, { t0 = 0, t1 = 1, scaleY = 1 } = {}) {
  const cy = box.y + box.height / 2;
  return densify(points, closed, Math.max(2, box.width / 80)).map((p) => {
    const u = box.width ? (p.x - box.x) / box.width : 0;
    const at = lookup(t0 + u * (t1 - t0));
    const d = (p.y - cy) * scaleY;
    return { x: at.x - Math.sin(at.angle) * d, y: at.y + Math.cos(at.angle) * d };
  });
}

/**
 * Bristle brush: many fine strokes running side by side along a spine, with per-bristle wobble,
 * width, tone and dry gaps. Deterministic for a given seed.
 * @returns {{points:{x:number,y:number}[], width:number, tone:number, opacity:number}[]}
 */
export function generateBristles(poly, { bristles = 24, width = 24, wobble = 0.5, dryness = 0.3, seed = 7, step = 6 } = {}, random) {
  const rand = random || (() => 0.5);
  const total = polylineLength(poly);
  if (poly.length < 2 || total < 1) return [];
  const lookup = makeSpineLookup(poly);
  const samples = Math.max(3, Math.min(400, Math.round(total / step) + 1));
  const out = [];
  const n = Math.max(1, Math.round(bristles));
  for (let b = 0; b < n; b += 1) {
    const base = n === 1 ? 0 : (b / (n - 1) - 0.5) * width;
    const phase = rand() * Math.PI * 2, freq = 1 + rand() * 3, amp = wobble * width * 0.06 * (0.5 + rand());
    // Dry brush: bristles start late / stop early, and may skip a stretch in the middle.
    const t0 = rand() < dryness ? rand() * 0.2 : 0;
    const t1 = 1 - (rand() < dryness ? rand() * 0.4 : 0);
    const gap = rand() < dryness * 0.6 ? [0.3 + rand() * 0.4, 0] : null;
    if (gap) gap[1] = gap[0] + 0.05 + rand() * 0.2;
    const segments = gap ? [[t0, Math.min(gap[0], t1)], [Math.min(gap[1], t1), t1]] : [[t0, t1]];
    const w = 0.6 + rand() * 1.6, tone = rand() * 2 - 1, opacity = 0.55 + rand() * 0.4;
    for (const [a, z] of segments) {
      if (z - a < 0.04) continue;
      const pts = [];
      const count = Math.max(2, Math.round((z - a) * samples));
      for (let k = 0; k < count; k += 1) {
        const t = a + ((z - a) * k) / (count - 1);
        const at = lookup(t);
        const d = base + Math.sin(phase + t * freq * Math.PI * 2) * amp;
        pts.push({ x: at.x - Math.sin(at.angle) * d, y: at.y + Math.cos(at.angle) * d });
      }
      out.push({ points: pts, width: w, tone, opacity });
    }
  }
  return out;
}
