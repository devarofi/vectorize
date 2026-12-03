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
});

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

export function moveAnchorHandle(points, index, handle, position, { mirrored = false } = {}) {
  const next = normalizePathPoints(points);
  const anchor = next[index];
  if (!anchor || !['inHandle', 'outHandle'].includes(handle) ||
      !Number.isFinite(position?.x) || !Number.isFinite(position?.y)) return next;
  const dx = position.x - anchor.x;
  const dy = position.y - anchor.y;
  anchor[handle] = { x: position.x, y: position.y };
  const opposite = handle === 'inHandle' ? 'outHandle' : 'inHandle';
  if (mirrored) anchor[opposite] = { x: anchor.x - dx, y: anchor.y - dy };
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
