/**
 * Hit-testing: map a world-space pointer position to the topmost shape
 * under it, and expose bounding-box handles for the selection overlay.
 *
 * Works on plain document data (see core/document.js) — no DOM required.
 */

import { shapeBounds } from './document.js';
import { flattenPathPoints } from './booleans.js';
import { pointInBox, distanceToSegment } from '../utils/geometry.js';

const DEFAULT_TOLERANCE_PX = 6; // screen pixels, converted to world by caller

function cubicPoint(a, b, c, d, t) {
  const u = 1 - t;
  return {
    x: u ** 3 * a.x + 3 * u ** 2 * t * b.x + 3 * u * t ** 2 * c.x + t ** 3 * d.x,
    y: u ** 3 * a.y + 3 * u ** 2 * t * b.y + 3 * u * t ** 2 * c.y + t ** 3 * d.y,
  };
}

function distanceToPathSegment(point, from, to) {
  if (!from.outHandle && !to.inHandle) return distanceToSegment(point, from, to);
  const c1 = from.outHandle || from;
  const c2 = to.inHandle || to;
  let previous = from;
  let distance = Infinity;
  for (let step = 1; step <= 20; step += 1) {
    const current = cubicPoint(from, c1, c2, to, step / 20);
    distance = Math.min(distance, distanceToSegment(point, previous, current));
    previous = current;
  }
  return distance;
}

/**
 * Is `point` (world) inside/touching `shape`?
 * @param {Shape} shape
 * @param {{x:number,y:number}} point world coords
 * @param {number} tol tolerance in world units
 */
export function hitShape(shape, point, tol) {
  if (!shape.visible) return false;
  const g = shape.geometry;
  const strokeTol = tol + (shape.style.strokeWidth || 0) / 2;

  switch (shape.kind) {
    case 'rect': {
      const box = { x: g.x, y: g.y, width: g.width, height: g.height };
      if (shape.style.fill) return pointInBox(point, box, tol);
      // Outline-only rects need a near-edge hit.
      const outer = pointInBox(point, box, strokeTol);
      const inner = pointInBox(point, { ...box, x: box.x + strokeTol, y: box.y + strokeTol, width: Math.max(box.width - strokeTol * 2, 0), height: Math.max(box.height - strokeTol * 2, 0) }, -strokeTol);
      return outer && !inner;
    }
    case 'ellipse': {
      const th = (g.rotation || 0) * Math.PI / 180;
      const c = Math.cos(th), s = Math.sin(th);
      const dx = point.x - g.cx, dy = point.y - g.cy;
      const lx = dx * c + dy * s, ly = -dx * s + dy * c;
      const nx = lx / Math.max(g.rx, 1e-6);
      const ny = ly / Math.max(g.ry, 1e-6);
      const d = nx * nx + ny * ny;
      if (shape.style.fill) return d <= 1 + tol / Math.min(g.rx, g.ry || 1);
      return Math.abs(Math.sqrt(d) - 1) <= strokeTol / Math.min(g.rx, g.ry || 1);
    }
    case 'line': {
      const [a, b] = g.points;
      return distanceToSegment(point, a, b) <= strokeTol;
    }
    case 'path': {
      const pts = g.points;
      if (pts.length < 2) return false;
      // Filled closed path: bbox approximation + even-odd raycast is overkill
      // for the MVP; use segment proximity, plus bbox interior when filled.
      for (let i = 0; i < pts.length - 1; i++) {
        if (distanceToPathSegment(point, pts[i], pts[i + 1]) <= strokeTol) return true;
      }
      if (g.closed && distanceToPathSegment(point, pts[pts.length - 1], pts[0]) <= strokeTol) return true;
      if (shape.style.fill && g.closed) {
        return pointInBox(point, shapeBounds(shape), tol) && pointInPolygon(point, flattenPathPoints(pts));
      }
      return false;
    }
    case 'text': {
      const size = Number.isFinite(g.fontSize) ? g.fontSize : 16;
      const spacing = Number.isFinite(g.letterSpacing) ? g.letterSpacing : 0;
      const chars = String(g.text || '').length;
      const width = Number.isFinite(g.measuredWidth) ? g.measuredWidth : chars * size * 0.6 + Math.max(0, chars - 1) * spacing;
      const shift = g.anchor === 'middle' ? -width / 2 : g.anchor === 'end' ? -width : 0;
      const x = g.x + shift, y = g.y - size * 0.8, height = size * 1.05;
      return point.x >= x - tol && point.x <= x + width + tol && point.y >= y - tol && point.y <= y + height + tol;
    }
    case 'mesh':
      return pointInPolygon(point, flattenPathPoints(g.clip));
    case 'compound': {
      const rings = g.subpaths || [];
      if (!rings.length) return false;
      for (const ring of rings) {
        const pts = ring.points;
        for (let i = 0; i < pts.length - 1; i++) {
          if (distanceToSegment(point, pts[i], pts[i + 1]) <= strokeTol) return true;
        }
        if (ring.closed && pts.length > 1 && distanceToSegment(point, pts[pts.length - 1], pts[0]) <= strokeTol) return true;
      }
      if (shape.style.fill) {
        if (!pointInBox(point, shapeBounds(shape), tol)) return false;
        // Even-odd across every ring so holes are not hit as fill.
        let crossings = 0;
        for (const ring of rings) {
          if (pointInPolygon(point, ring.points)) crossings += 1;
        }
        return crossings % 2 === 1;
      }
      return false;
    }
    default:
      return false;
  }
}

/** Even-odd polygon test used for closed filled paths. */
function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    const intersect = (yi > p.y) !== (yj > p.y) &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Topmost shape at a world point. Shapes are given bottom-to-top; we scan
 * in reverse so later (higher) shapes win.
 *
 * @param {Shape[]} shapes bottom-to-top visible shapes
 * @param {{x:number,y:number}} point world coords
 * @param {number} [tolPx] screen-pixel tolerance
 * @param {number} [scale] current zoom (to convert px -> world units)
 * @returns {Shape|null}
 */
export function hitTest(shapes, point, tolPx = DEFAULT_TOLERANCE_PX, scale = 1) {
  const tol = tolPx / Math.max(scale, 1e-6);
  for (let i = shapes.length - 1; i >= 0; i--) {
    if (hitShape(shapes[i], point, tol)) return shapes[i];
  }
  return null;
}

/**
 * Which shapes intersect a marquee rectangle (selection box drag)?
 * @param {Shape[]} shapes
 * @param {{x,y,width,height}} rect world box
 */
export function shapesInMarquee(shapes, rect) {
  return shapes.filter((s) => {
    const b = shapeBounds(s);
    return !(b.x + b.width < rect.x || b.x > rect.x + rect.width ||
             b.y + b.height < rect.y || b.y > rect.y + rect.height);
  });
}

/* ------------------------------------------------------------------ */
/* Bounding-box handles                                                */
/* ------------------------------------------------------------------ */

export const HANDLE_NAMES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Cursor CSS name for a resize handle. */
export const HANDLE_CURSORS = {
  nw: 'nwse-resize', se: 'nwse-resize',
  ne: 'nesw-resize', sw: 'nesw-resize',
  n: 'ns-resize', s: 'ns-resize',
  e: 'ew-resize', w: 'ew-resize',
};

/**
 * Compute handle anchor points in WORLD space for a box. The renderer can
 * project them with its own viewport without importing viewport math here.
 * @param {Box} box
 * @returns {Record<string,{x:number,y:number}>}
 */
export function worldHandleAnchors(box) {
  const mx = box.x + box.width / 2;
  const my = box.y + box.height / 2;
  const r = box.x + box.width;
  const b = box.y + box.height;
  return {
    nw: { x: box.x, y: box.y }, n: { x: mx, y: box.y }, ne: { x: r, y: box.y },
    e: { x: r, y: my }, se: { x: r, y: b }, s: { x: mx, y: b },
    sw: { x: box.x, y: b }, w: { x: box.x, y: my },
  };
}

/** World-space anchor for the rotation handle, offset in screen pixels. */
export function rotationHandleAnchor(box, scale = 1, offsetPx = 28) {
  return { x: box.x + box.width / 2, y: box.y - offsetPx / Math.max(scale, 1e-6) };
}

/** Pick the rotation handle with a zoom-invariant screen-pixel tolerance. */
export function pickRotationHandle(box, point, scale, tolPx = 9) {
  const anchor = rotationHandleAnchor(box, scale);
  return Math.hypot(point.x - anchor.x, point.y - anchor.y) <= tolPx / Math.max(scale, 1e-6);
}

/** Find which resize handle is under a world point using screen-pixel tolerance. */
export function pickHandle(box, point, scale, tolPx = 8) {
  const anchors = worldHandleAnchors(box);
  const tol = tolPx / Math.max(scale, 1e-6);
  for (const name of HANDLE_NAMES) {
    if (pointInBox(point, { x: anchors[name].x, y: anchors[name].y, width: 0, height: 0 }, tol)) {
      return name;
    }
  }
  return null;
}
