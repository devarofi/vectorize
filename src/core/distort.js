/** Envelope-distort presets and Shaper recognition. Pure geometry. */
import { flattenPathPoints } from './pathCommands.js';

export const ENVELOPES = ['arc', 'arch', 'bulge', 'wave', 'flag', 'twist', 'squeeze'];

/** Warp a point inside `box` (x,y,width,height) by envelope `type` and amount (-1..1). */
export function warpPoint(p, box, type, amount = 0.5) {
  const u = box.width ? (p.x - box.x) / box.width : 0.5;   // 0..1 across
  const v = box.height ? (p.y - box.y) / box.height : 0.5; // 0..1 down
  const cx = u - 0.5, cy = v - 0.5;
  let dx = 0, dy = 0;
  const h = box.height, w = box.width;
  switch (type) {
    case 'arc': dy = -amount * h * (1 - 4 * cx * cx) * 0.5; break;
    case 'arch': dy = -amount * h * (1 - 4 * cx * cx) * (1 - v) * 1.0; break;
    case 'bulge': { const k = 1 + amount * (1 - 4 * cy * cy) * 0.6; dx = cx * w * (k - 1); const k2 = 1 + amount * (1 - 4 * cx * cx) * 0.6; dy = cy * h * (k2 - 1); break; }
    case 'wave': dy = amount * h * 0.35 * Math.sin(u * Math.PI * 2); break;
    case 'flag': dy = amount * h * 0.3 * Math.sin(u * Math.PI * 2) * (0.3 + u); break;
    case 'twist': { const a = amount * (1 - Math.hypot(cx, cy) * 1.4) * Math.PI / 2; const c = Math.cos(a), s = Math.sin(a); dx = (cx * c - cy * s - cx) * w; dy = (cx * s + cy * c - cy) * h; break; }
    case 'squeeze': dx = -cx * w * amount * (1 - 4 * cy * cy) * 0.8; break;
    default: break;
  }
  return { x: p.x + dx, y: p.y + dy };
}

/** Flatten a path densely and warp every vertex (result is a polyline). */
export function envelopeDistort(points, closed, type, amount, box, { steps = 24, minSegment = 6, warp = null } = {}) {
  const flat = flattenPathPoints(points, { closed, steps });
  const dense = [];
  const pts = closed && flat.length > 1 && Math.hypot(flat[0].x - flat.at(-1).x, flat[0].y - flat.at(-1).y) < 1e-6 ? flat.slice(0, -1) : flat;
  const count = pts.length;
  const last = closed ? count : count - 1;
  for (let i = 0; i < last; i += 1) {
    const a = pts[i], b = pts[(i + 1) % count];
    const n = Math.min(60, Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / minSegment)));
    for (let k = 0; k < n; k += 1) dense.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n });
  }
  if (!closed) dense.push(pts.at(-1));
  return dense.map((p) => (warp ? warp(p) : warpPoint(p, box, type, amount)));
}

/* ---------------- Shaper ---------------- */
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function hull(points) {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop(); lower.push(p); }
  const upper = [];
  for (const p of [...pts].reverse()) { while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop(); upper.push(p); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function simplifyRing(ring, tol) {
  // Douglas-Peucker on a closed ring split at the two farthest points.
  const dp = (pts) => {
    if (pts.length < 3) return pts;
    const a = pts[0], b = pts.at(-1);
    let idx = -1, max = 0;
    for (let i = 1; i < pts.length - 1; i += 1) {
      const d = Math.abs((b.x - a.x) * (a.y - pts[i].y) - (a.x - pts[i].x) * (b.y - a.y)) / (dist(a, b) || 1);
      if (d > max) { max = d; idx = i; }
    }
    return max > tol ? [...dp(pts.slice(0, idx + 1)).slice(0, -1), ...dp(pts.slice(idx))] : [a, b];
  };
  let i0 = 0, j0 = 1, best = -1;
  for (let i = 0; i < ring.length; i += 1) for (let j = i + 1; j < ring.length; j += 1) { const d = dist(ring[i], ring[j]); if (d > best) { best = d; i0 = i; j0 = j; } }
  const one = ring.slice(i0, j0 + 1), two = [...ring.slice(j0), ...ring.slice(0, i0 + 1)];
  return [...dp(one).slice(0, -1), ...dp(two).slice(0, -1)];
}

/**
 * Recognise a rough stroke. Returns {kind:'line'|'ellipse'|'rect'|'polygon', ...} or null.
 */
export function recognizeShape(stroke) {
  if (!Array.isArray(stroke) || stroke.length < 4) return null;
  const xs = stroke.map((p) => p.x), ys = stroke.map((p) => p.y);
  const box = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  const diag = Math.hypot(box.width, box.height) || 1;
  const length = stroke.slice(1).reduce((s, p, i) => s + dist(p, stroke[i]), 0);
  const ends = dist(stroke[0], stroke.at(-1));
  // Straight line: path length close to end-to-end.
  if (ends / (length || 1) > 0.93) return { kind: 'line', from: stroke[0], to: stroke.at(-1) };
  // Closed loop?
  if (ends > Math.max(length * 0.2, diag * 0.25)) return null;
  const ring = stroke;
  const cx = ring.reduce((s, p) => s + p.x, 0) / ring.length, cy = ring.reduce((s, p) => s + p.y, 0) / ring.length;
  const radii = ring.map((p) => Math.hypot((p.x - cx) / ((box.width / 2) || 1), (p.y - cy) / ((box.height / 2) || 1)));
  const mean = radii.reduce((s, r) => s + r, 0) / radii.length;
  const dev = Math.sqrt(radii.reduce((s, r) => s + (r - mean) ** 2, 0) / radii.length) / (mean || 1);
  if (dev < 0.09) return { kind: 'ellipse', box };
  const poly = simplifyRing(hull(ring).length >= 3 ? ring : ring, diag * 0.04);
  if (poly.length === 4) {
    const edges = poly.map((p, i) => ({ x: poly[(i + 1) % 4].x - p.x, y: poly[(i + 1) % 4].y - p.y }));
    const right = edges.every((e, i) => { const n = edges[(i + 1) % 4]; const c = Math.abs(e.x * n.x + e.y * n.y) / ((Math.hypot(e.x, e.y) * Math.hypot(n.x, n.y)) || 1); return c < 0.35; });
    if (right) return { kind: 'rect', box };
  }
  if (poly.length >= 3 && poly.length <= 8) return { kind: 'polygon', points: poly };
  return null;
}

/**
 * Puppet-warp displacement: inverse-distance weighting over pins (each with its own displacement),
 * plus weak zero-displacement anchors at the artwork box corners so the rest of the artwork stays put.
 */
export function puppetDisplace(p, pins, box, anchorWeight = 0.2) {
  let wx = 0, wy = 0, ws = 0;
  const add = (at, dx, dy, strength) => {
    const d2 = (p.x - at.x) ** 2 + (p.y - at.y) ** 2;
    const w = strength / (d2 + 1);
    wx += w * dx; wy += w * dy; ws += w;
  };
  for (const pin of pins) add(pin.at, pin.dx, pin.dy, 1);
  const corners = [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]];
  for (const [x, y] of corners) add({ x, y }, 0, 0, anchorWeight);
  return ws ? { x: p.x + wx / ws, y: p.y + wy / ws } : { x: p.x, y: p.y };
}

/* ---------------- Mesh envelope ---------------- */
const smooth = (t) => t * t * (3 - 2 * t);

/** Zero offsets for a grid of rows x cols cells ((rows+1)*(cols+1) control points, row-major). */
export const emptyMesh = (rows, cols) => Array.from({ length: (rows + 1) * (cols + 1) }, () => ({ dx: 0, dy: 0 }));

/** Control point positions (undisplaced) for the mesh grid. */
export function meshGrid(box, rows, cols) {
  const out = [];
  for (let r = 0; r <= rows; r += 1) for (let c = 0; c <= cols; c += 1) out.push({ x: box.x + (box.width * c) / cols, y: box.y + (box.height * r) / rows });
  return out;
}

/** Warp by bilinear interpolation (smoothstep-eased) of control point offsets. */
export function meshWarpPoint(p, box, rows, cols, offsets) {
  const u = box.width ? Math.min(1, Math.max(0, (p.x - box.x) / box.width)) * cols : 0;
  const v = box.height ? Math.min(1, Math.max(0, (p.y - box.y) / box.height)) * rows : 0;
  const c0 = Math.min(cols - 1, Math.floor(u)), r0 = Math.min(rows - 1, Math.floor(v));
  const fu = smooth(u - c0), fv = smooth(v - r0);
  const at = (r, c) => offsets[r * (cols + 1) + c] || { dx: 0, dy: 0 };
  const a = at(r0, c0), b = at(r0, c0 + 1), c = at(r0 + 1, c0), d = at(r0 + 1, c0 + 1);
  const mix = (k) => (a[k] * (1 - fu) + b[k] * fu) * (1 - fv) + (c[k] * (1 - fu) + d[k] * fu) * fv;
  return { x: p.x + mix('dx'), y: p.y + mix('dy') };
}
