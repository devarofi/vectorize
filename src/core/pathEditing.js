/**
 * Pure path-anchor editing helpers.
 *
 * Path points remain compatible with the existing {x,y} polyline format.
 * Optional inHandle/outHandle vectors are stored relative to each anchor,
 * allowing the renderer and hit-test engine to adopt cubic segments without
 * changing legacy documents.
 */

const clonePoint = (point) => ({
  x: Number(point.x),
  y: Number(point.y),
  ...(point.inHandle ? { inHandle: { x: Number(point.inHandle.x), y: Number(point.inHandle.y) } } : {}),
  ...(point.outHandle ? { outHandle: { x: Number(point.outHandle.x), y: Number(point.outHandle.y) } } : {}),
  ...(['corner', 'smooth', 'symmetric', 'cusp'].includes(point.mode) ? { mode: point.mode } : {}),
});

const EPS = 1e-6;
const length = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const live = (anchor, handle) => handle && length(anchor, handle) > EPS;

/**
 * How an anchor behaves when a handle is dragged:
 *  corner    no handles
 *  smooth    handles stay on one line (each keeps its own length)
 *  symmetric handles stay on one line and have equal length
 *  cusp      handles move independently
 * An explicit `mode` wins; otherwise it is inferred from the geometry.
 */
export function anchorMode(point) {
  if (point.mode) return point.mode;
  const i = live(point, point.inHandle) ? point.inHandle : null;
  const o = live(point, point.outHandle) ? point.outHandle : null;
  if (!i && !o) return 'corner';
  if (!i || !o) return 'cusp';
  const ax = i.x - point.x, ay = i.y - point.y, bx = o.x - point.x, by = o.y - point.y;
  const cross = ax * by - ay * bx;
  const dot = ax * bx + ay * by;
  const collinear = Math.abs(cross) <= 1e-3 * Math.hypot(ax, ay) * Math.hypot(bx, by) && dot < 0;
  if (!collinear) return 'cusp';
  return Math.abs(Math.hypot(ax, ay) - Math.hypot(bx, by)) < 1e-3 ? 'symmetric' : 'smooth';
}

/** Convert the anchors at `indices` to a corner, smooth, symmetric or cusp point. */
export function setAnchorMode(points, indices, mode, { closed = false } = {}) {
  const next = normalizePathPoints(points);
  const count = next.length;
  for (const index of indices) {
    const a = next[index];
    if (!a) continue;
    if (mode === 'corner') { delete a.inHandle; delete a.outHandle; a.mode = 'corner'; continue; }
    if (mode === 'cusp') { a.mode = 'cusp'; continue; }
    const prev = closed || index > 0 ? next[(index - 1 + count) % count] : null;
    const following = closed || index < count - 1 ? next[(index + 1) % count] : null;
    let inH = live(a, a.inHandle) ? a.inHandle : null;
    let outH = live(a, a.outHandle) ? a.outHandle : null;
    if (!inH && !outH) {
      // Pull handles out along the line between the neighbours (auto-smooth).
      const from = prev || a, to = following || a;
      let dx = to.x - from.x, dy = to.y - from.y;
      const norm = Math.hypot(dx, dy);
      if (norm < EPS) continue;
      dx /= norm; dy /= norm;
      if (prev) inH = { x: a.x - dx * length(a, prev) / 3, y: a.y - dy * length(a, prev) / 3 };
      if (following) outH = { x: a.x + dx * length(a, following) / 3, y: a.y + dy * length(a, following) / 3 };
    } else if (!inH || !outH) {
      // One-sided curve: mirror it so the point is smooth on both sides.
      const only = inH || outH;
      const mirror = { x: 2 * a.x - only.x, y: 2 * a.y - only.y };
      if (inH) outH = following || closed ? mirror : null; else inH = prev || closed ? mirror : null;
    } else {
      // Both handles exist: put them on one line, along the outgoing direction.
      const dirX = outH.x - a.x, dirY = outH.y - a.y, d = Math.hypot(dirX, dirY);
      const li = length(a, inH), lo = d;
      const target = mode === 'symmetric' ? (li + lo) / 2 : null;
      const lenIn = target ?? li, lenOut = target ?? lo;
      inH = { x: a.x - dirX / d * lenIn, y: a.y - dirY / d * lenIn };
      outH = { x: a.x + dirX / d * lenOut, y: a.y + dirY / d * lenOut };
    }
    if (mode === 'symmetric' && inH && outH) {
      const target = (length(a, inH) + length(a, outH)) / 2;
      const dx = outH.x - a.x, dy = outH.y - a.y, d = Math.hypot(dx, dy) || 1;
      inH = { x: a.x - dx / d * target, y: a.y - dy / d * target };
      outH = { x: a.x + dx / d * target, y: a.y + dy / d * target };
    }
    if (inH) a.inHandle = inH; else delete a.inHandle;
    if (outH) a.outHandle = outH; else delete a.outHandle;
    a.mode = mode;
  }
  return next;
}

export function normalizePathPoints(points) {
  if (!Array.isArray(points)) return [];
  return points.filter((point) => Number.isFinite(point?.x) && Number.isFinite(point?.y)).map(clonePoint);
}

export function moveAnchor(points, index, position) {
  const next = normalizePathPoints(points);
  if (!next[index] || !Number.isFinite(position?.x) || !Number.isFinite(position?.y)) return next;
  const dx = position.x - next[index].x;
  const dy = position.y - next[index].y;
  next[index].x = position.x;
  next[index].y = position.y;
  for (const key of ['inHandle', 'outHandle']) {
    if (next[index][key]) {
      next[index][key].x += dx;
      next[index][key].y += dy;
    }
  }
  return next;
}

export function moveAnchorHandle(points, index, handle, position, { mirrored = false, independent = false } = {}) {
  const next = normalizePathPoints(points);
  const anchor = next[index];
  if (!anchor || !['inHandle', 'outHandle'].includes(handle) ||
      !Number.isFinite(position?.x) || !Number.isFinite(position?.y)) return next;
  const mode = anchorMode(anchor);
  const opposite = handle === 'inHandle' ? 'outHandle' : 'inHandle';
  const oldOpposite = anchor[opposite];
  const dx = position.x - anchor.x;
  const dy = position.y - anchor.y;
  anchor[handle] = { x: position.x, y: position.y };
  if (independent) {
    // Alt: break the tie between the two handles.
    if (oldOpposite) anchor.mode = 'cusp';
    return next;
  }
  const mirror = mirrored || mode === 'symmetric';
  if (mirror) anchor[opposite] = { x: anchor.x - dx, y: anchor.y - dy };
  else if (mode === 'smooth' && live(anchor, oldOpposite)) {
    const d = Math.hypot(dx, dy);
    if (d > EPS) {
      const keep = length(anchor, oldOpposite);
      anchor[opposite] = { x: anchor.x - dx / d * keep, y: anchor.y - dy / d * keep };
    }
  }
  return next;
}

export function insertAnchor(points, segmentIndex, t = 0.5, { closed = false } = {}) {
  const next = normalizePathPoints(points);
  const segmentCount = closed ? next.length : next.length - 1;
  if (segmentIndex < 0 || segmentIndex >= segmentCount || next.length < 2) return next;
  const a = next[segmentIndex], b = next[(segmentIndex + 1) % next.length];
  const ratio = Math.max(0, Math.min(1, Number(t) || 0));
  const lerp = (p, q) => ({ x: p.x + (q.x - p.x) * ratio, y: p.y + (q.y - p.y) * ratio });
  if (!a.outHandle && !b.inHandle) {
    next.splice(segmentIndex + 1, 0, lerp(a, b));
    return next;
  }
  // De Casteljau subdivision keeps the original cubic curve exactly intact.
  const p0 = a, p1 = a.outHandle || a, p2 = b.inHandle || b, p3 = b;
  const q0 = lerp(p0, p1), q1 = lerp(p1, p2), q2 = lerp(p2, p3);
  const r0 = lerp(q0, q1), r1 = lerp(q1, q2);
  const anchor = lerp(r0, r1);
  a.outHandle = q0;
  b.inHandle = q2;
  next.splice(segmentIndex === next.length - 1 && closed ? next.length : segmentIndex + 1, 0, { ...anchor, inHandle: r0, outHandle: r1 });
  return next;
}

export function removeAnchor(points, index, { closed = false } = {}) {
  const next = normalizePathPoints(points);
  const minimum = closed ? 3 : 2;
  if (next.length <= minimum || index < 0 || index >= next.length) return next;
  next.splice(index, 1);
  return next;
}

export function cubicPoint(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

/**
 * Round one corner ("live corner" fillet): the anchor at `index` is replaced
 * by two anchors joined through a quadratic whose control point is the old
 * corner, producing a smooth fillet pulled from the vertex. Radius clamps to
 * the shorter adjacent segment. Returns a new points array.
 */
export function filletAnchor(points, index, radius, { closed = false } = {}) {
  const next = normalizePathPoints(points);
  const n = next.length;
  if (n < 3 || index < 0 || index >= n || !Number.isFinite(radius)) return next;
  if (!closed && (index === 0 || index === n - 1)) return next;
  const corner = next[index];
  const prev = next[(index - 1 + n) % n];
  const nxt = next[(index + 1) % n];
  const inVec = corner.inHandle
    ? { x: corner.x - corner.inHandle.x, y: corner.y - corner.inHandle.y }
    : { x: corner.x - prev.x, y: corner.y - prev.y };
  const outVec = corner.outHandle
    ? { x: corner.outHandle.x - corner.x, y: corner.outHandle.y - corner.y }
    : { x: nxt.x - corner.x, y: nxt.y - corner.y };
  const lenIn = Math.hypot(inVec.x, inVec.y);
  const lenOut = Math.hypot(outVec.x, outVec.y);
  if (!lenIn || !lenOut) return next;
  const r = Math.min(Math.abs(radius), lenIn * 0.45, lenOut * 0.45);
  if (!(r > 0)) return next;
  const entry = {
    x: corner.x - (inVec.x / lenIn) * r,
    y: corner.y - (inVec.y / lenIn) * r,
    outHandle: { x: corner.x, y: corner.y },
  };
  const exit = {
    x: corner.x + (outVec.x / lenOut) * r,
    y: corner.y + (outVec.y / lenOut) * r,
    inHandle: { x: corner.x, y: corner.y },
  };
  const result = next.slice();
  result.splice(index, 1, entry, exit);
  return result;
}

/**
 * Where the "live corner" lever knob belongs for one vertex: the knob sits
 * on the interior angle bisector at `offset` world units from the corner.
 */
export function cornerWidgetGeometry(points, index, { closed = false, offset = 18 } = {}) {
  const next = normalizePathPoints(points);
  const n = next.length;
  if (n < 3 || index < 0 || index >= n) return null;
  if (!closed && (index === 0 || index === n - 1)) return null;
  const corner = next[index];
  const prev = next[(index - 1 + n) % n];
  const nxt = next[(index + 1) % n];
  const inVec = { x: corner.x - prev.x, y: corner.y - prev.y };
  const outVec = { x: nxt.x - corner.x, y: nxt.y - corner.y };
  const lenIn = Math.hypot(inVec.x, inVec.y) || 1;
  const lenOut = Math.hypot(outVec.x, outVec.y) || 1;
  let bis = { x: -inVec.x / lenIn + outVec.x / lenOut, y: -inVec.y / lenIn + outVec.y / lenOut };
  const len = Math.hypot(bis.x, bis.y);
  if (!len) return null;
  bis = { x: bis.x / len, y: bis.y / len };
  return {
    corner: { x: corner.x, y: corner.y },
    bisector: bis,
    knob: { x: corner.x + bis.x * offset, y: corner.y + bis.y * offset },
  };
}

/**
 * Anchors whose handles are shown: the picked anchors and their neighbours
 * (Illustrator behaviour). Returns null when nothing is picked (show all).
 */
export function handleVisibleSet(count, picked, { closed = false } = {}) {
  if (!picked || !picked.length) return null;
  const set = new Set();
  for (const i of picked) {
    set.add(i);
    if (closed || i > 0) set.add((i - 1 + count) % count);
    if (closed || i < count - 1) set.add((i + 1) % count);
  }
  return set;
}

/** Indices of anchors inside a world-space box. */
export function anchorsInBox(points, box) {
  const out = [];
  points.forEach((p, i) => {
    if (p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height) out.push(i);
  });
  return out;
}

/**
 * Nearest point on any segment of the path: `{ index, t, point, distance }`
 * or null when nothing lies within `tolerance` (world units).
 */
export function nearestSegment(points, at, { closed = false, tolerance = Infinity } = {}) {
  const count = closed ? points.length : points.length - 1;
  let best = null;
  for (let index = 0; index < count; index += 1) {
    const a = points[index], b = points[(index + 1) % points.length];
    const curved = live(a, a.outHandle) || live(b, b.inHandle);
    const c1 = a.outHandle || a, c2 = b.inHandle || b;
    for (let step = 0; step <= 60; step += 1) {
      const t = step / 60;
      const p = curved ? cubicPoint(a, c1, c2, b, t) : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const distance = Math.hypot(at.x - p.x, at.y - p.y);
      if (distance <= tolerance && (!best || distance < best.distance)) best = { index, t, point: p, distance };
    }
  }
  return best;
}

/**
 * Drag a curve segment: the point at parameter `t` of segment `index` is pulled
 * to `to` by moving both control handles (Illustrator's Direct Selection
 * segment drag). Anchors never move; smooth/symmetric neighbours follow.
 */
export function bendSegment(points, index, t, to, { closed = false } = {}) {
  const next = normalizePathPoints(points);
  const n = next.length;
  const j = (index + 1) % n;
  if (index < 0 || index >= (closed ? n : n - 1)) return next;
  const a = next[index], b = next[j];
  const third = (p, q) => ({ x: p.x + (q.x - p.x) / 3, y: p.y + (q.y - p.y) / 3 });
  const p1 = live(a, a.outHandle) ? a.outHandle : third(a, b);
  const p2 = live(b, b.inHandle) ? b.inHandle : third(b, a);
  const tt = Math.min(0.85, Math.max(0.15, t));
  const from = cubicPoint(a, p1, p2, b, t);
  const k = 1 / (3 * tt * (1 - tt));
  const dx = (to.x - from.x) * k, dy = (to.y - from.y) * k;
  let out = moveAnchorHandle(next, index, 'outHandle', { x: p1.x + dx, y: p1.y + dy });
  out = moveAnchorHandle(out, j, 'inHandle', { x: p2.x + dx, y: p2.y + dy });
  return out;
}
