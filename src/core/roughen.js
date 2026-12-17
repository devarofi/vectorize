/**
 * Roughen: displace an outline along its normal so a hard silhouette becomes a
 * fuzzy, furry one (Illustrator's Effect ▸ Distort ▸ Roughen).
 * Pure; seeded for reproducibility.
 */
import { flattenPathPoints } from './pathCommands.js';
import { mulberry32 } from './fur.js';

/** Even-spaced samples along a polyline. */
function sampleEvenly(poly, closed, spacing) {
  const pts = closed ? [...poly, poly[0]] : poly;
  const out = [{ ...pts[0] }];
  let carry = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    let d = spacing - carry;
    while (d <= seg) {
      const t = d / seg;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      d += spacing;
    }
    carry = seg - (d - spacing);
  }
  if (closed && out.length > 1 && Math.hypot(out[0].x - out.at(-1).x, out[0].y - out.at(-1).y) < spacing * 0.4) out.pop();
  return out;
}

/**
 * @param {{x:number,y:number,inHandle?:object,outHandle?:object}[]} points
 * @param {boolean} closed
 * @param {{size?:number, spacing?:number, seed?:number}} o  size = max displacement, spacing = distance between jittered points
 * @returns {{x:number,y:number}[]} a new polyline (corner points)
 */
export function roughenPoints(points, closed, { size = 3, spacing = 8, seed = 1 } = {}) {
  const flat = flattenPathPoints(points, { closed, steps: 14 });
  if (!flat || flat.length < 2) return null;
  const poly = closed && flat.length > 1 && Math.hypot(flat[0].x - flat.at(-1).x, flat[0].y - flat.at(-1).y) < 1e-6 ? flat.slice(0, -1) : flat;
  const samples = sampleEvenly(poly, closed, Math.max(1, spacing));
  if (samples.length < 3) return null;
  const rand = mulberry32(seed);
  const n = samples.length;
  return samples.map((p, i) => {
    const prev = samples[closed ? (i + n - 1) % n : Math.max(0, i - 1)];
    const next = samples[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const tx = next.x - prev.x, ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    const offset = (rand() * 2 - 1) * size;
    return { x: p.x + (-ty / len) * offset, y: p.y + (tx / len) * offset };
  });
}
