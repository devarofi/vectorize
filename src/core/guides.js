/**
 * Ruler guides: infinite horizontal/vertical lines stored on the document.
 * Pure helpers (snapping, validation) shared by the store, renderer and tools.
 */
export const GUIDE_AXES = ['x', 'y'];

export function validGuides(guides) {
  return guides == null || (Array.isArray(guides) && guides.length <= 500 && guides.every((g) =>
    g && typeof g.id === 'string' && GUIDE_AXES.includes(g.axis) && Number.isFinite(g.position)));
}

/** Nearest guide of `axis` within `tolerance` of `value`, or null. */
export function nearestGuide(guides, axis, value, tolerance) {
  let best = null;
  for (const g of guides || []) {
    if (g.axis !== axis) continue;
    const d = Math.abs(g.position - value);
    if (d <= tolerance && (!best || d < best.distance)) best = { guide: g, distance: d };
  }
  return best?.guide ?? null;
}

/** Snap a point to guides (each axis independently). */
export function snapPointToGuides(point, guides, tolerance) {
  const gx = nearestGuide(guides, 'x', point.x, tolerance), gy = nearestGuide(guides, 'y', point.y, tolerance);
  return { x: gx ? gx.position : point.x, y: gy ? gy.position : point.y, snappedX: !!gx, snappedY: !!gy };
}

/**
 * Adjust a move delta so a box's left/centre/right (top/middle/bottom) edge
 * lands on a guide when within `tolerance`.
 */
export function snapBoxToGuides(box, delta, guides, tolerance) {
  const fit = (axis, start, size, d) => {
    let best = null;
    for (const offset of [0, size / 2, size]) {
      const g = nearestGuide(guides, axis, start + offset + d, tolerance);
      if (g) { const adj = g.position - (start + offset); if (!best || Math.abs(adj - d) < Math.abs(best - d)) best = adj; }
    }
    return best;
  };
  const sx = fit('x', box.x, box.width, delta.x), sy = fit('y', box.y, box.height, delta.y);
  return { x: sx ?? delta.x, y: sy ?? delta.y, snappedX: sx != null, snappedY: sy != null };
}

/** A "nice" tick step in world units so that ticks stay >= `minPx` apart on screen. */
export function rulerStep(scale, minPx = 56) {
  const raw = minPx / Math.max(scale, 1e-9);
  const pow = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}
