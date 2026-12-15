/**
 * Pure geometry behind the freeform tools: curve smoothing, outline
 * conversion, Shape Builder face dissolving, erasing and parametric shapes.
 */
import { distanceToSegment } from '../utils/geometry.js';
import { flattenPathPoints, pointInRings } from './booleans.js';

const KAPPA = 0.5522847498;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const xy = (p) => ({ x: p.x, y: p.y });

/** Ramer-Douglas-Peucker reduction of an open polyline. Endpoints are kept. */
export function simplifyPoints(points, tolerance) {
  if (points.length <= 2) return points.slice();
  const first = points[0], last = points[points.length - 1];
  let worst = 0, at = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const d = distanceToSegment(points[i], first, last);
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tolerance) return [first, last];
  return [
    ...simplifyPoints(points.slice(0, at + 1), tolerance).slice(0, -1),
    ...simplifyPoints(points.slice(at), tolerance),
  ];
}

/**
 * Give every anchor Catmull-Rom Bézier handles. Anchors never move, so the
 * path cannot shrink and applying it twice gives the same result.
 * `only` limits the change to the listed anchor indexes.
 */
export function autoSmooth(points, closed = false, only = null) {
  const n = points.length;
  return points.map((point, i) => {
    if (only && !only.has(i)) return point;
    const out = xy(point);
    if (n < 3) return out;
    const prev = closed ? points[(i - 1 + n) % n] : points[i - 1];
    const next = closed ? points[(i + 1) % n] : points[i + 1];
    if (!prev || !next) return out;
    const tx = (next.x - prev.x) / 6, ty = (next.y - prev.y) / 6;
    out.inHandle = { x: point.x - tx, y: point.y - ty };
    out.outHandle = { x: point.x + tx, y: point.y + ty };
    return out;
  });
}

/** Per-corner radii [top-left, top-right, bottom-right, bottom-left], shrunk so neighbours never overlap. */
export function cornerRadii(g) {
  const raw = Array.isArray(g.radii) ? g.radii : [g.rx || 0, g.rx || 0, g.rx || 0, g.rx || 0];
  const [tl, tr, br, bl] = raw.map((r) => Math.max(0, Number(r) || 0));
  const factor = Math.min(1,
    tl + tr > 0 ? g.width / (tl + tr) : 1, bl + br > 0 ? g.width / (bl + br) : 1,
    tl + bl > 0 ? g.height / (tl + bl) : 1, tr + br > 0 ? g.height / (tr + br) : 1);
  return [tl, tr, br, bl].map((r) => r * factor);
}

function roundedRectPoints(g) {
  const { x, y, width: w, height: h } = g;
  const [tl, tr, br, bl] = cornerRadii(g);
  const k = (r) => r * KAPPA;
  const pts = [];
  const add = (px, py, inH, outH) => pts.push({ x: px, y: py, ...(inH ? { inHandle: { x: inH[0], y: inH[1] } } : {}), ...(outH ? { outHandle: { x: outH[0], y: outH[1] } } : {}) });
  if (tl) { add(x, y + tl, null, [x, y + tl - k(tl)]); add(x + tl, y, [x + tl - k(tl), y], null); } else add(x, y);
  if (tr) { add(x + w - tr, y, null, [x + w - tr + k(tr), y]); add(x + w, y + tr, [x + w, y + tr - k(tr)], null); } else add(x + w, y);
  if (br) { add(x + w, y + h - br, null, [x + w, y + h - br + k(br)]); add(x + w - br, y + h, [x + w - br + k(br), y + h], null); } else add(x + w, y + h);
  if (bl) { add(x + bl, y + h, null, [x + bl - k(bl), y + h]); add(x, y + h - bl, [x, y + h - bl + k(bl)], null); } else add(x, y + h);
  return pts;
}

/** A rectangle with per-corner radii draws and exports as a path; everything else is unchanged. */
export function renderableShape(shape) {
  if (shape?.kind !== 'rect' || !Array.isArray(shape.geometry.radii)) return shape;
  return { ...shape, kind: 'path', geometry: { closed: true, points: roundedRectPoints(shape.geometry) } };
}

/** Editable anchor outline of a rect, ellipse, line or path (null otherwise). */
export function shapeToPath(shape) {
  const g = shape?.geometry;
  if (!g) return null;
  if (shape.kind === 'path') return { points: g.points, closed: !!g.closed };
  if (shape.kind === 'line') return { points: g.points.map(xy), closed: false };
  if (shape.kind === 'rect') {
    if (Array.isArray(g.radii)) return { closed: true, points: roundedRectPoints(g) };
    const { x, y, width: w, height: h } = g;
    const rx = Math.min(g.rx || 0, w / 2), ry = Math.min(g.ry || g.rx || 0, h / 2);
    if (!rx || !ry) {
      return { closed: true, points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] };
    }
    const kx = rx * KAPPA, ky = ry * KAPPA;
    const a = (px, py, key, hx, hy) => ({ x: px, y: py, [key]: { x: hx, y: hy } });
    return {
      closed: true,
      points: [
        a(x + rx, y, 'inHandle', x + rx - kx, y),
        a(x + w - rx, y, 'outHandle', x + w - rx + kx, y),
        a(x + w, y + ry, 'inHandle', x + w, y + ry - ky),
        a(x + w, y + h - ry, 'outHandle', x + w, y + h - ry + ky),
        a(x + w - rx, y + h, 'inHandle', x + w - rx + kx, y + h),
        a(x + rx, y + h, 'outHandle', x + rx - kx, y + h),
        a(x, y + h - ry, 'inHandle', x, y + h - ry + ky),
        a(x, y + ry, 'outHandle', x, y + ry - ky),
      ],
    };
  }
  if (shape.kind === 'ellipse') {
    const th = (g.rotation || 0) * Math.PI / 180;
    const c = Math.cos(th), s = Math.sin(th);
    const at = (lx, ly) => ({ x: g.cx + c * lx - s * ly, y: g.cy + s * lx + c * ly });
    const points = [0, 1, 2, 3].map((q) => {
      const t = (q * Math.PI) / 2;
      const px = Math.cos(t) * g.rx, py = Math.sin(t) * g.ry;
      const dx = -Math.sin(t) * g.rx * KAPPA, dy = Math.cos(t) * g.ry * KAPPA;
      return { ...at(px, py), inHandle: at(px - dx, py - dy), outHandle: at(px + dx, py + dy) };
    });
    return { points, closed: true };
  }
  return null;
}

/** Dense polyline along a path, honouring curves; open paths stay open. */
export function flattenOutline(points, closed) {
  if (closed) return flattenPathPoints(points);
  const out = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const segment = flattenPathPoints([
      { ...xy(points[i]), outHandle: points[i].outHandle },
      { ...xy(points[i + 1]), inHandle: points[i + 1].inHandle },
    ]);
    // flattenPathPoints also walks the closing edge; stop at the far anchor.
    const end = segment.findIndex((p) => dist(p, points[i + 1]) < 1e-9);
    out.push(...segment.slice(i ? 1 : 0, end < 0 ? segment.length : end + 1));
  }
  return out;
}

/**
 * Merge adjacent Shape Builder faces: edges shared by two faces cancel and the
 * rest is stitched back into rings. Faces must come from one arrangement, with
 * outer rings and holes wound in opposite directions.
 */
export function dissolveFaces(faces) {
  const key = (p) => `${p.x},${p.y}`;
  const edges = new Map();
  for (const face of faces) {
    for (const ring of face) {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        const twin = `${key(b)}>${key(a)}`;
        if (edges.has(twin)) edges.delete(twin);
        else edges.set(`${key(a)}>${key(b)}`, [a, b]);
      });
    }
  }
  const starts = new Map();
  for (const edge of edges.values()) {
    const list = starts.get(key(edge[0])) || [];
    list.push(edge);
    starts.set(key(edge[0]), list);
  }
  const rings = [];
  for (const list of starts.values()) {
    while (list.length) {
      let edge = list.pop();
      const origin = key(edge[0]);
      const ring = [xy(edge[0])];
      while (edge && key(edge[1]) !== origin) {
        ring.push(xy(edge[1]));
        edge = starts.get(key(edge[1]))?.pop();
      }
      if (edge && ring.length >= 3) rings.push(ring);
    }
  }
  return rings;
}

/** Polygon covering a round eraser dragged from `a` to `b`. */
export function capsule(a, b, radius, index = 0) {
  // Neighbouring capsules differ very slightly so their edges never coincide,
  // which the Boolean engine does not support.
  const r = radius * (1 + (index % 7) * 2e-4);
  const phase = (index % 5) * 0.011 + 0.003;
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const steps = 10;
  const arc = (c, from) => Array.from({ length: steps + 1 }, (_, i) => {
    const t = from + phase + (Math.PI * i) / steps;
    return { x: c.x + Math.cos(t) * r, y: c.y + Math.sin(t) * r };
  });
  return [...arc(b, angle - Math.PI / 2), ...arc(a, angle + Math.PI / 2)];
}

export function distanceToTrail(point, trail) {
  if (trail.length === 1) return dist(point, trail[0]);
  let best = Infinity;
  for (let i = 0; i < trail.length - 1; i += 1) {
    best = Math.min(best, distanceToSegment(point, trail[i], trail[i + 1]));
  }
  return best;
}

/** Evenly spaced samples so tests against a trail cannot skip over it. */
export function resample(polyline, step) {
  const out = [xy(polyline[0])];
  for (let i = 1; i < polyline.length; i += 1) {
    const a = polyline[i - 1], b = polyline[i];
    const count = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let n = 1; n <= count; n += 1) {
      out.push({ x: a.x + ((b.x - a.x) * n) / count, y: a.y + ((b.y - a.y) * n) / count });
    }
  }
  return out;
}

/** Does the eraser trail touch these filled rings at all? */
export function trailTouchesRings(trail, rings, radius) {
  if (trail.some((p) => pointInRings(p, rings))) return true;
  return rings.some((ring) => resample([...ring, ring[0]], Math.max(radius / 2, 0.5))
    .some((p) => distanceToTrail(p, trail) <= radius));
}

/** Regular polygon or star centred on `center`, first vertex at `angle`. */
export function radialPoints(center, radius, sides, angle = -Math.PI / 2, inner = null) {
  const count = inner == null ? sides : sides * 2;
  return Array.from({ length: count }, (_, i) => {
    const t = angle + (i * Math.PI * 2) / count;
    const r = inner != null && i % 2 ? radius * inner : radius;
    return { x: center.x + Math.cos(t) * r, y: center.y + Math.sin(t) * r };
  });
}

/** Quarter-ellipse arc from `start` to `end`, as Illustrator's Arc tool draws. */
export function quarterArc(start, end) {
  const dx = end.x - start.x, dy = end.y - start.y;
  return [
    { x: start.x, y: start.y, outHandle: { x: start.x + dx * KAPPA, y: start.y } },
    { x: end.x, y: end.y, inHandle: { x: end.x, y: end.y - dy * KAPPA } },
  ];
}
