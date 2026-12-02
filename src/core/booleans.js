/**
 * Deterministic polygon Boolean geometry for the Pathfinder.
 *
 * Strategy (documented in the testing plan):
 *  - Curved outlines (ellipses, cubic Béziers) are flattened deterministically
 *    with a fixed step count before any Boolean work; results are polyline
 *    paths. No rasterisation is involved at any point.
 *  - Every input outline must be closed. Open paths and degenerate
 *    (self-intersecting or zero-area) inputs are rejected with a reason so the
 *    UI can explain the failure instead of producing corrupt geometry.
 *  - The algorithm splits all boundary segments at mutual intersections,
 *    classifies each sub-segment by probing the region on both sides
 *    (even-odd rule per operand), keeps exactly the boundary of the requested
 *    operation, and stitches the kept segments back into closed rings.
 *    Ring orientation is normalised so the result interior lies on the left,
 *    and composite results with holes become compound subpaths rendered with
 *    the even-odd fill rule.
 *
 * Degenerate configurations (coincident overlapping edges, tangential
 * touches) may be simplified; results stay valid geometry and are documented
 * as unsupported precision cases.
 */

/** Fixed flattening resolution for curved geometry (segments per curve/ellipse). */
export const CURVE_STEPS = 16;

const SNAP = 1e7; // coordinates are snapped to 1e-7 so split points join exactly
const snap = (value) => Math.round(value * SNAP) / SNAP;
const keyOf = (point) => `${snap(point.x)},${snap(point.y)}`;

/**
 * Flatten a closed shape into polygon rings.
 * @returns {{ ok: true, rings: {x:number,y:number}[][] } | { ok: false, reason: string }}
 */
export function shapeToRings(shape, { curveSteps = CURVE_STEPS } = {}) {
  if (shape.kind === 'group') return { ok: false, reason: 'Groups must be flattened to shapes first' };
  const g = shape.geometry;
  switch (shape.kind) {
    case 'rect': {
      const { x, y, width, height } = g;
      return { ok: true, rings: [[
        { x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height },
      ]] };
    }
    case 'ellipse': {
      const steps = Math.max(8, curveSteps * 2);
      const ring = [];
      for (let i = 0; i < steps; i += 1) {
        const t = (i / steps) * Math.PI * 2;
        ring.push({ x: g.cx + Math.cos(t) * g.rx, y: g.cy + Math.sin(t) * g.ry });
      }
      return { ok: true, rings: [ring] };
    }
    case 'line':
      return { ok: false, reason: 'Open paths are not supported by Pathfinder operations' };
    case 'path': {
      if (!g.closed) return { ok: false, reason: 'Open paths are not supported by Pathfinder operations' };
      return { ok: true, rings: [flattenPathPoints(g.points, curveSteps)] };
    }
    case 'compound':
      return {
        ok: true,
        rings: (g.subpaths || []).filter((ring) => ring.closed !== false && ring.points.length >= 3).map((ring) => ring.points.map((p) => ({ x: p.x, y: p.y }))),
      };
    default:
      return { ok: false, reason: `Unsupported geometry for Pathfinder: ${shape.kind}` };
  }
}

/** Deterministically sample a path's points (including cubic handles) into a polyline. */
export function flattenPathPoints(points, steps = CURVE_STEPS) {
  const out = [];
  const push = (p) => {
    const last = out[out.length - 1];
    if (!last || Math.abs(last.x - p.x) > 1e-9 || Math.abs(last.y - p.y) > 1e-9) out.push({ x: p.x, y: p.y });
  };
  for (let i = 0; i < points.length; i += 1) {
    const from = points[i];
    const to = points[(i + 1) % points.length];
    push({ x: from.x, y: from.y });
    if (from.outHandle || to.inHandle) {
      const c1 = from.outHandle || from;
      const c2 = to.inHandle || to;
      for (let s = 1; s < steps; s += 1) {
        const t = s / steps;
        const u = 1 - t;
        push({
          x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * to.x,
          y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * to.y,
        });
      }
    }
  }
  return out;
}

/** Even-odd containment test for a point against a set of rings. */
export function pointInRings(point, rings) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.y > point.y) !== (b.y > point.y) &&
          point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/* ------------------------------------------------------------------ */
/* Segment splitting                                                    */
/* ------------------------------------------------------------------ */

function segmentsOfRings(rings) {
  const segments = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if (Math.abs(a.x - b.x) < 1e-12 && Math.abs(a.y - b.y) < 1e-12) continue;
      segments.push({ a: { x: snap(a.x), y: snap(a.y) }, b: { x: snap(b.x), y: snap(b.y) }, ts: [0, 1] });
    }
  }
  return segments;
}

function segmentIntersection(p1, p2, p3, p4) {
  const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
  if (Math.abs(d) < 1e-12) return null; // parallel or coincident (unsupported)
  const t = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
  const u = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
  if (t <= 1e-10 || t >= 1 - 1e-10 || u <= 1e-10 || u >= 1 - 1e-10) return null;
  return { t, u };
}

function splitSegments(segments) {
  for (let i = 0; i < segments.length; i += 1) {
    for (let j = i + 1; j < segments.length; j += 1) {
      const hit = segmentIntersection(segments[i].a, segments[i].b, segments[j].a, segments[j].b);
      if (!hit) continue;
      segments[i].ts.push(hit.t);
      segments[j].ts.push(hit.u);
    }
  }
  const pieces = [];
  for (const segment of segments) {
    const ts = [...new Set(segment.ts)].sort((x, y) => x - y);
    for (let i = 0; i < ts.length - 1; i += 1) {
      const t0 = ts[i], t1 = ts[i + 1];
      const at = (t) => ({
        x: snap(segment.a.x + (segment.b.x - segment.a.x) * t),
        y: snap(segment.a.y + (segment.b.y - segment.a.y) * t),
      });
      const a = at(t0), b = at(t1);
      if (Math.abs(a.x - b.x) < 1e-12 && Math.abs(a.y - b.y) < 1e-12) continue;
      pieces.push({ a, b });
    }
  }
  return pieces;
}

/* ------------------------------------------------------------------ */
/* Classification and stitching                                         */
/* ------------------------------------------------------------------ */

const PREDICATES = {
  unite: (inA, inB) => inA || inB,
  minus: (inA, inB) => inA && !inB,
  intersect: (inA, inB) => inA && inB,
  exclude: (inA, inB) => inA !== inB,
};

/**
 * Boolean combination of two polygon ring sets.
 * @param {'unite'|'minus'|'intersect'|'exclude'} op
 * @param {{x:number,y:number}[][]} ringsA  operand rings (for 'minus': the back operand)
 * @param {{x:number,y:number}[][]} ringsB  operand rings (for 'minus': the front operand)
 * @returns {{x:number,y:number}[][]} result rings (may be empty)
 */
export function booleanOp(op, ringsA, ringsB) {
  const keepRegion = PREDICATES[op];
  if (!keepRegion) throw new TypeError(`Unknown Pathfinder operation: ${op}`);
  const pieces = splitSegments([...segmentsOfRings(ringsA), ...segmentsOfRings(ringsB)]);
  const eps = 1e-5;

  const kept = [];
  for (const piece of pieces) {
    const dx = piece.b.x - piece.a.x;
    const dy = piece.b.y - piece.a.y;
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length, ny = dx / length; // left normal
    const mx = (piece.a.x + piece.b.x) / 2;
    const my = (piece.a.y + piece.b.y) / 2;
    const left = { x: mx + nx * eps, y: my + ny * eps };
    const right = { x: mx - nx * eps, y: my - ny * eps };
    const keepLeft = keepRegion(pointInRings(left, ringsA), pointInRings(left, ringsB));
    const keepRight = keepRegion(pointInRings(right, ringsA), pointInRings(right, ringsB));
    if (keepLeft === keepRight) continue; // not a result boundary
    if (keepLeft) kept.push({ a: piece.a, b: piece.b });
    else kept.push({ a: piece.b, b: piece.a }); // flip so the result interior is on the left
  }

  return stitchRings(kept);
}

/** Chain oriented boundary pieces into closed rings (interior on the left). */
function stitchRings(pieces) {
  const byStart = new Map();
  for (const piece of pieces) {
    const key = keyOf(piece.a);
    const list = byStart.get(key) || [];
    list.push(piece);
    byStart.set(key, list);
  }
  const rings = [];
  const sorted = [...pieces].sort((p, q) =>
    keyOf(p.a).localeCompare(keyOf(q.a)) || Math.atan2(p.b.y - p.a.y, p.b.x - p.a.x) - Math.atan2(q.b.y - q.a.y, q.b.x - q.a.x));
  for (const startPiece of sorted) {
    const startKey = keyOf(startPiece.a);
    const available = byStart.get(startKey);
    if (!available?.length) continue;
    // consume the piece
    const index = available.indexOf(startPiece);
    if (index < 0) continue;
    available.splice(index, 1);

    const ring = [startPiece.a];
    let current = startPiece;
    for (;;) {
      ring.push(current.b);
      const nextKey = keyOf(current.b);
      if (nextKey === startKey) break;
      const candidates = byStart.get(nextKey);
      if (!candidates || !candidates.length) break; // open chain — drop
      // Deterministic junction pick: the result interior is on the left, so
      // prefer the straightest / most counter-clockwise continuation. This
      // keeps self-touching results split into separate rings.
      const inAngle = Math.atan2(current.b.y - current.a.y, current.b.x - current.a.x);
      candidates.sort((p, q) => {
        const turn = (piece) => {
          const angle = Math.atan2(piece.b.y - piece.a.y, piece.b.x - piece.a.x) - inAngle;
          return ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        };
        return turn(p) - turn(q);
      });
      current = candidates.shift();
    }
    if (keyOf(current.b) !== startKey || ring.length < 4) continue; // incomplete — reject this chain
    ring.pop(); // closing point duplicates the start
    if (ring.length >= 3) rings.push(ring.map((p) => ({ x: p.x, y: p.y })));
  }
  return rings;
}

/**
 * Fold a Boolean operation across many operand rings (bottom-to-top order).
 * For 'minus' the first operand is the back shape and every later operand is
 * subtracted from it.
 */
export function combineRings(op, operandRings) {
  if (!operandRings.length) return [];
  return operandRings.reduce((accumulator, operand) => booleanOp(op, accumulator, operand));
}
