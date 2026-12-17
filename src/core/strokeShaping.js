/**
 * Helpers that make freehand lines feel hand-drawn: stabilisation, taper,
 * pressure-driven width, plus "outline stroke" and shape-based shading.
 */

import { booleanOp, shapeToRings } from './booleans.js';
import { createCompound, createPath, translateShape } from './document.js';
import { widthEdges } from './widthProfile.js';

/**
 * Lazy-string stabiliser: the "brush" only moves when the pointer gets farther
 * than `radius` away, then trails behind it. Larger radius = smoother lines.
 */
export function lazyFollow(current, target, radius) {
  const dx = target.x - current.x, dy = target.y - current.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= radius || distance === 0) return current;
  const pull = (distance - radius) / distance;
  return { x: current.x + dx * pull, y: current.y + dy * pull };
}

/** Moving-average smoothing that keeps both end points where they are. */
export function relax(points, passes = 1) {
  let current = points;
  for (let pass = 0; pass < passes; pass += 1) {
    if (current.length < 3) return current;
    current = current.map((p, i) => (i === 0 || i === current.length - 1 ? p : {
      ...p,
      x: (current[i - 1].x + 2 * p.x + current[i + 1].x) / 4,
      y: (current[i - 1].y + 2 * p.y + current[i + 1].y) / 4,
    }));
  }
  return current;
}

export const TAPER_MODES = ['none', 'both', 'start', 'end'];

/** Width multiplier (0..1) at position t along the stroke for a taper mode. */
export function taperFactor(t, mode = 'none', amount = 0.3, floor = 0.04) {
  if (mode === 'none') return 1;
  const length = Math.min(0.5, Math.max(0.02, amount));
  const ease = (x) => x * x * (3 - 2 * x); // smoothstep
  let factor = 1;
  if (mode === 'both' || mode === 'start') factor = Math.min(factor, ease(Math.min(1, t / length)));
  if (mode === 'both' || mode === 'end') factor = Math.min(factor, ease(Math.min(1, (1 - t) / length)));
  return Math.max(floor, factor);
}

/** Pen pressure (0..1) to a width factor; 0.5 keeps the nominal width. */
export const pressureFactor = (pressure) => 0.25 + 1.5 * Math.min(1, Math.max(0, pressure));

/**
 * Width stops for a freehand stroke. `samples` are the raw pointer samples
 * ({x, y, pressure}); returns null when the stroke can stay a plain stroke.
 */
export function widthStopsFor({ samples, base, taper = 'none', taperAmount = 0.3, usePressure = false, stops = 24 }) {
  const pressured = usePressure && samples.some((s) => s.pressure != null && s.pressure !== samples[0].pressure);
  if (taper === 'none' && !pressured) return null;
  const lengths = [0];
  for (let i = 1; i < samples.length; i += 1) lengths.push(lengths[i - 1] + Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y));
  const total = lengths.at(-1) || 1;
  // Short strokes (nose, lower lids) keep a visible tip instead of fading away entirely.
  const floor = total < base * 6 ? 0.3 : 0.04;
  const pressureAt = (t) => {
    const target = t * total;
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < target) i += 1;
    const span = lengths[i] - lengths[i - 1] || 1;
    const k = Math.min(1, Math.max(0, (target - lengths[i - 1]) / span));
    const a = samples[i - 1].pressure ?? 0.5, b = samples[i].pressure ?? 0.5;
    return a + (b - a) * k;
  };
  return Array.from({ length: stops + 1 }, (_, i) => {
    const t = i / stops;
    const p = pressured ? pressureFactor(pressureAt(t)) : 1;
    return { t, width: Math.round(base * p * taperFactor(t, taper, taperAmount, floor) * 100) / 100 };
  });
}

/**
 * Turn a stroked path into a filled shape of the same look (the "Outline
 * stroke" command). Closed paths become a ring with a hole.
 */
export function outlineStroke(shape) {
  if (shape.kind !== 'path' || !shape.style.stroke || !(shape.style.strokeWidth > 0 || shape.geometry.widths?.length)) return null;
  const { left, right, closed } = widthEdges(shape, 2);
  const style = { fill: shape.style.stroke, stroke: null, strokeWidth: 0, opacity: shape.style.opacity };
  let made;
  if (closed) made = createCompound([{ points: left, closed: true }, { points: right, closed: true }], style);
  else {
    const cap = (from, to, center) => {
      if (shape.style.strokeLinecap !== 'round') return [];
      const radius = Math.hypot(from.x - to.x, from.y - to.y) / 2;
      if (radius < 0.3) return [];
      const start = Math.atan2(from.y - center.y, from.x - center.x);
      return Array.from({ length: 7 }, (_, i) => {
        const a = start + Math.PI * (i + 1) / 8;
        return { x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius };
      });
    };
    const first = { x: (left[0].x + right[0].x) / 2, y: (left[0].y + right[0].y) / 2 };
    const lastIndex = left.length - 1;
    const last = { x: (left[lastIndex].x + right[lastIndex].x) / 2, y: (left[lastIndex].y + right[lastIndex].y) / 2 };
    const ring = [...left, ...cap(left[lastIndex], right[lastIndex], last), ...right.slice().reverse(), ...cap(right[0], left[0], first)];
    made = createPath(ring, { closed: true }, style);
  }
  made.name = `${shape.name || 'Path'} outline`;
  return made;
}

/** Crescent of `shape` left uncovered by a copy shifted by (dx, dy): shape-based shading. */
export function shadeRings(shape, dx, dy) {
  const base = shapeToRings(shape);
  if (!base.ok) return null;
  const shifted = shapeToRings(translateShape(structuredClone(shape), dx, dy));
  if (!shifted.ok) return null;
  const rings = booleanOp('minus', base.rings, shifted.rings);
  return rings.length ? rings : null;
}
