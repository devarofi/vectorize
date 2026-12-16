/** Variable-width strokes: turns a path plus width stops into a filled outline. */

import { flattenOutline, resample } from './freeform.js';
import { fmt } from '../utils/format.js';

/** Samples along the path with their position `t` (0..1) by length. */
export function lengthSamples(points, closed, step = 3) {
  const flat = flattenOutline(points, closed);
  const dense = resample(closed ? [...flat, flat[0]] : flat, step);
  let total = 0;
  const lengths = dense.map((p, i) => (total += i ? Math.hypot(p.x - dense[i - 1].x, p.y - dense[i - 1].y) : 0));
  return dense.map((p, i) => ({ x: p.x, y: p.y, t: total ? lengths[i] / total : 0 }));
}

export function widthAt(stops, base, t) {
  const all = [...stops].sort((a, b) => a.t - b.t);
  if (!all.length || all[0].t > 0) all.unshift({ t: 0, width: base });
  if (all.at(-1).t < 1) all.push({ t: 1, width: base });
  const next = all.findIndex((stop) => stop.t >= t);
  if (next <= 0) return all[0].width;
  const a = all[next - 1], b = all[next];
  return a.width + (b.width - a.width) * ((t - a.t) / (b.t - a.t || 1));
}

/** Left/right edge points of the stroked area of a path shape. */
export function widthEdges(shape, step = 3) {
  const { points, closed, widths = [] } = shape.geometry;
  const samples = lengthSamples(points, closed, step);
  const count = samples.length;
  const left = [], right = [];
  samples.forEach((p, i) => {
    const a = samples[i - 1] || (closed ? samples[count - 2] : p);
    const b = samples[i + 1] || (closed ? samples[1] : p);
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const half = widthAt(widths, shape.style.strokeWidth, p.t) / 2;
    const nx = -(b.y - a.y) / length * half, ny = (b.x - a.x) / length * half;
    left.push({ x: p.x + nx, y: p.y + ny });
    right.push({ x: p.x - nx, y: p.y - ny });
  });
  return { left, right, closed };
}

/** SVG path data of the stroked area of `shape` (needs geometry.widths). */
export function widthOutline(shape) {
  const { left, right, closed } = widthEdges(shape);
  const line = (list) => list.map((p, i) => `${i ? 'L' : 'M'} ${fmt(p.x)} ${fmt(p.y)}`).join(' ');
  if (closed) return `${line(left)} Z ${line(right.reverse())} Z`;
  return `${line([...left, ...right.reverse()])} Z`;
}
