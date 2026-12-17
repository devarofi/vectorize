/**
 * Fur: tapered hair strokes scattered inside an outline.
 *
 * Pure geometry. `generateHairs` returns hair descriptors; the store turns
 * them into stroked paths clipped to the source shape. A seeded generator keeps
 * results reproducible (and testable).
 */
import { pointInRings } from './booleans.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ringsBox = (rings) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const ring of rings) for (const p of ring) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};

/**
 * @param {{x:number,y:number}[][]} rings   outline rings (even-odd)
 * @param {object} o
 * @param {number} [o.count=400]    number of hairs
 * @param {number} [o.length=24]    mean hair length (world units)
 * @param {number} [o.width=1.6]    hair width at the root
 * @param {number} [o.angle=90]     direction in degrees (0 = right, 90 = down)
 * @param {number} [o.spread=18]    random direction jitter (degrees)
 * @param {number} [o.curl=0.35]    sideways bend, as a fraction of length
 * @param {'uniform'|'radial'} [o.flow='uniform']  radial = away from the centre
 * @param {number} [o.seed=1]
 * @returns {{ points: {x:number,y:number}[], width: number, tone: number }[]}
 */
export function generateHairs(rings, o = {}) {
  const { count = 400, length = 24, width = 1.6, angle = 90, spread = 18, curl = 0.35, flow = 'uniform', seed = 1 } = o;
  if (!rings?.length) return [];
  const box = ringsBox(rings);
  if (!(box.width > 0 && box.height > 0)) return [];
  const rand = mulberry32(seed);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const hairs = [];
  let guard = 0;
  while (hairs.length < count && guard < count * 30) {
    guard += 1;
    const root = { x: box.x + rand() * box.width, y: box.y + rand() * box.height };
    if (!pointInRings(root, rings)) continue;
    const base = flow === 'radial' ? Math.atan2(root.y - cy, root.x - cx) : (angle * Math.PI) / 180;
    const dir = base + ((rand() - 0.5) * 2 * spread * Math.PI) / 180;
    const len = length * (0.65 + rand() * 0.7);
    const bend = (rand() - 0.5) * 2 * curl * len;
    const dx = Math.cos(dir), dy = Math.sin(dir);
    const nx = -dy, ny = dx;
    const mid = { x: root.x + dx * len * 0.5 + nx * bend * 0.6, y: root.y + dy * len * 0.5 + ny * bend * 0.6 };
    const tip = { x: root.x + dx * len + nx * bend, y: root.y + dy * len + ny * bend };
    hairs.push({ points: [root, mid, tip], width: width * (0.7 + rand() * 0.6), tone: rand() * 2 - 1 });
  }
  return hairs;
}

/** Lighten (t > 0) or darken (t < 0) a #rrggbb colour. t in [-1, 1]. */
export function toneColor(hex, t) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex || '#808080';
  const n = parseInt(m[1], 16);
  const ch = (shift) => {
    const v = (n >> shift) & 255;
    const out = t >= 0 ? v + (255 - v) * t : v * (1 + t);
    return Math.max(0, Math.min(255, Math.round(out))).toString(16).padStart(2, '0');
  };
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}
