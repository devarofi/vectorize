/**
 * Deterministic polygon Boolean geometry for the Pathfinder.
 *
 * Strategy (documented in the testing plan):
 *  - Curved outlines (ellipses, cubic Béziers) are flattened deterministically
 *    with a segment count derived from the shape size and a fixed chord
 *    tolerance (see utils/geometry.js) before any Boolean work; results are
 *    polyline paths. No rasterisation is involved at any point.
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

import { cubicSegmentSteps, arcSegmentCount, FLATTEN_TOLERANCE } from '../utils/geometry.js';

/** Minimum flattening resolution for curved geometry (segments per curve/ellipse). */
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
      // Adaptive tessellation: the bigger the ellipse, the more anchors it gets,
      // otherwise a large circle flattens into a visibly faceted polygon.
      const steps = Math.max(Math.max(8, curveSteps * 2), arcSegmentCount(Math.max(Math.abs(g.rx), Math.abs(g.ry))));
      const ring = [];
      const th = (g.rotation || 0) * Math.PI / 180;
      const c = Math.cos(th), s = Math.sin(th);
      for (let i = 0; i < steps; i += 1) {
        const t = (i / steps) * Math.PI * 2;
        const lx = Math.cos(t) * g.rx, ly = Math.sin(t) * g.ry;
        ring.push({ x: g.cx + c * lx - s * ly, y: g.cy + s * lx + c * ly });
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
  const minSteps = Math.max(2, Number(steps) || CURVE_STEPS);
  for (let i = 0; i < points.length; i += 1) {
    const from = points[i];
    const to = points[(i + 1) % points.length];
    push({ x: from.x, y: from.y });
    if (from.outHandle || to.inHandle) {
      const c1 = from.outHandle || from;
      const c2 = to.inHandle || to;
      const segSteps = cubicSegmentSteps(from, c1, c2, to, minSteps, FLATTEN_TOLERANCE);
      for (let s = 1; s < segSteps; s += 1) {
        const t = s / segSteps;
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
  const eps = 1e-9;
  if (t < -eps || t > 1 + eps || u < -eps || u > 1 + eps) return null;
  const tAtEnd = t <= 1e-7 || t >= 1 - 1e-7;
  const uAtEnd = u <= 1e-7 || u >= 1 - 1e-7;
  // Shared corners are already vertices; T-vertices (an endpoint touching
  // the other segment's interior) must split the interior segment so boundary
  // chains stay connected.
  if (tAtEnd && uAtEnd) return null;
  return { t: Math.min(1, Math.max(0, t)), u: Math.min(1, Math.max(0, u)) };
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

  return dedupeRings(stitchRings(dedupePieces(kept)));
}

/** Drop repeated boundary pieces: coincident operands contribute the same edge twice. */
function dedupePieces(pieces) {
  const seen = new Set();
  const unique = [];
  for (const piece of pieces) {
    const key = `${keyOf(piece.a)}>${keyOf(piece.b)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(piece);
  }
  return unique;
}

/** Collapse rings that trace the same closed loop (coincident boundary copies). */
function dedupeRings(rings) {
  const seen = new Set();
  const unique = [];
  for (const ring of rings) {
    const signature = ring.map(keyOf).sort().join('|');
    if (seen.has(signature)) continue;
    seen.add(signature);
    unique.push(ring);
  }
  return unique;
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

/* ------------------------------------------------------------------ */
/* Advanced Pathfinder operations                                      */
/* ------------------------------------------------------------------ */

/**
 * Split one ring set into connected components. Rings whose sample point
 * sits inside an odd number of other rings are holes of their nearest
 * containing outer ring.
 * @param {{x:number,y:number}[][]} rings
 * @returns {{x:number,y:number}[][][]} one ring set per connected component
 */
export function ringComponents(rings) {
  const depth = (ring) => {
    const sample = ring[0];
    let crossings = 0;
    for (const other of rings) {
      if (other === ring) continue;
      if (pointInRings(sample, [other])) crossings += 1;
    }
    return crossings;
  };
  const outers = [];
  const holes = [];
  for (const ring of rings) {
    if (depth(ring) % 2 === 0) outers.push(ring);
    else holes.push(ring);
  }
  const components = outers.map((outer) => [outer]);
  for (const hole of holes) {
    const sample = hole[0];
    // Attach the hole to the containing outer ring with the largest area.
    let best = null;
    let bestArea = -Infinity;
    for (let i = 0; i < outers.length; i += 1) {
      const outer = outers[i];
      if (!pointInRings(sample, [outer])) continue;
      const area = Math.abs(polygonArea(outer));
      if (area > bestArea) { best = i; bestArea = area; }
    }
    if (best !== null) components[best].push(hole);
  }
  return components.filter((component) => component.length);
}

function polygonArea(ring) {
  let area = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/**
 * Divide two ring sets into their overlapping and exclusive regions:
 * [A∩B, A−B, B−A] with empty results dropped.
 */
export function divideTwo(ringsA, ringsB) {
  const parts = [
    booleanOp('intersect', ringsA, ringsB),
    booleanOp('minus', ringsA, ringsB),
    booleanOp('minus', ringsB, ringsA),
  ];
  return parts.filter((part) => part.length);
}

/**
 * N-way divide: partition the union of all operands into disjoint regions.
 * Regions with several disconnected pieces are split into one ring set per
 * connected component so each piece can become its own shape.
 * @param {{x:number,y:number}[][][]} operandRings bottom-to-top operands
 * @returns {{x:number,y:number}[][][]} disjoint region components
 */
export function divideOperands(operandRings) {
  if (!operandRings.length) return [];
  if (operandRings.length === 1) return ringComponents(operandRings[0]);
  let parts = [operandRings[0]];
  for (let i = 1; i < operandRings.length; i += 1) {
    const operand = operandRings[i];
    const next = [];
    for (const region of parts) {
      const shared = booleanOp('intersect', region, operand);
      const exclusive = booleanOp('minus', region, operand);
      if (shared.length) next.push(shared);
      if (exclusive.length) next.push(exclusive);
    }
    let remainder = operand;
    for (let j = 0; j < i; j += 1) remainder = booleanOp('minus', remainder, operandRings[j]);
    if (remainder.length) next.push(remainder);
    parts = next;
  }
  return parts.flatMap(ringComponents);
}

/**
 * Trim: each operand keeps only the parts not hidden by operands above it.
 * @param {{x:number,y:number}[][][]} operandRings bottom-to-top operands
 * @returns {{x:number,y:number}[][][]} surviving pieces, bottom-to-top
 */
export function trimOperands(operandRings) {
  const out = [];
  for (let i = 0; i < operandRings.length; i += 1) {
    let rings = operandRings[i];
    for (let j = i + 1; j < operandRings.length; j += 1) {
      rings = booleanOp('minus', rings, operandRings[j]);
    }
    if (rings.length) out.push(rings);
  }
  return out;
}

/**
 * Crop: the topmost operand is the cookie cutter; the lower operands are
 * united and clipped by it.
 * @param {{x:number,y:number}[][][]} operandRings bottom-to-top operands
 * @returns {{x:number,y:number}[][][]} cropped result rings (0 or 1 set)
 */
export function cropOperands(operandRings) {
  if (operandRings.length < 2) return operandRings.slice();
  const base = combineRings('unite', operandRings.slice(0, -1));
  const top = operandRings[operandRings.length - 1];
  const result = booleanOp('intersect', base, top);
  return result.length ? [result] : [];
}

/**
 * Outline: split every operand boundary at intersections and return the
 * resulting edge segments as open point pairs.
 * @param {{x:number,y:number}[][][]} operandRings
 * @returns {[({x:number,y:number}),({x:number,y:number})][]} edge segments
 */
export function outlineSegments(operandRings) {
  const pieces = splitSegments(segmentsOfRings(operandRings.flat()));
  return pieces.map((piece) => [piece.a, piece.b]);
}

/** Split open or closed polylines at every crossing, as `[a, b]` segments. */
export function splitPolylines(lines) {
  const segments = lines.flatMap((line) => line.slice(1).map((b, i) => ({
    a: { x: snap(line[i].x), y: snap(line[i].y) }, b: { x: snap(b.x), y: snap(b.y) }, ts: [0, 1],
  }))).filter((s) => Math.abs(s.a.x - s.b.x) > 1e-12 || Math.abs(s.a.y - s.b.y) > 1e-12);
  return splitSegments(segments).map((piece) => [piece.a, piece.b]);
}

/** A point inside the ring set: first edge midpoint nudged to its left. */
export function interiorProbePoint(rings) {
  const ring = rings[0];
  if (!ring || ring.length < 2) return ring?.[0] ? { ...ring[0] } : null;
  const a = ring[0], b = ring[1];
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const eps = Math.max(1e-3, length * 1e-3);
  return { x: (a.x + b.x) / 2 - (dy / length) * eps, y: (a.y + b.y) / 2 + (dx / length) * eps };
}
