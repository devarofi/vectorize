/**
 * Planar region detection for the Shape Builder tool.
 *
 * The Boolean engine already splits operand boundaries at crossings and
 * T-vertices (see `outlineSegments`). This module walks the resulting
 * half-edge rotation system to enumerate every BOUNDED face of the
 * arrangement and returns each face as an even-odd ring set: one outer ring
 * plus any hole rings.
 *
 * Pure and deterministic: no DOM, no store, no document objects.
 */
import { outlineSegments } from './booleans.js';

const EPS_AREA = 1e-6;

/**
 * Detect the bounded faces formed by overlapping operand boundaries.
 * @param {{x:number,y:number}[][][]} operandRings bottom-to-top operands
 * @returns {{x:number,y:number}[][][]} face ring sets (outer ring + holes)
 */
export function detectRegions(operandRings) {
  return regionsFromSegments(outlineSegments(operandRings));
}

/**
 * Detect bounded faces from pre-split undirected boundary segments.
 * @param {[({x:number,y:number}),({x:number,y:number})][]} segments
 * @returns {{x:number,y:number}[][][]} face ring sets
 */
export function regionsFromSegments(segments) {
  const cycles = walkFaceCycles(segments);
  const outers = [];
  const holes = [];
  for (const cycle of cycles) {
    const area = signedArea(cycle);
    if (Math.abs(area) <= EPS_AREA) continue; // sliver between coincident edges
    if (area > 0) outers.push({ ring: cycle, area });
    else holes.push({ ring: cycle, area: -area });
  }
  const faces = outers.map((outer) => [outer.ring]);
  for (const hole of holes) {
    const probe = faceSideProbe(hole.ring);
    if (!probe) continue;
    let best = -1;
    let bestArea = Infinity;
    for (let i = 0; i < outers.length; i += 1) {
      const outer = outers[i];
      if (outer.area >= bestArea) continue;
      if (pointInRing(probe, outer.ring)) { best = i; bestArea = outer.area; }
    }
    // Unattached negative cycles bound the infinite face — ignore them.
    if (best >= 0) faces[best].push(hole.ring);
  }
  return faces;
}

/**
 * Canonical identity for a face ring set so hover/selection of regions stays
 * stable across recomputation (order-insensitive, rotation-insensitive).
 */
export function regionKeyOf(rings) {
  const norm = (p) => `${Math.round(p.x * 100) / 100},${Math.round(p.y * 100) / 100}`;
  const encoded = rings.map((ring) => {
    const points = ring.map(norm);
    let best = 0;
    for (let i = 1; i < points.length; i += 1) if (points[i] < points[best]) best = i;
    return [...points.slice(best), ...points.slice(0, best)].join(' ');
  });
  encoded.sort();
  return encoded.join('|');
}

/* ------------------------------------------------------------------ */
/* Half-edge face traversal                                            */
/* ------------------------------------------------------------------ */

function walkFaceCycles(segments) {
  const keyOf = (p) => `${p.x},${p.y}`;
  // Coincident boundary pieces (shared edges between touching shapes) would
  // otherwise create zero-width sliver faces and mis-pair the rotation; keep
  // one representative per geometric undirected edge.
  const seen = new Set();
  const unique = [];
  for (const [a, b] of segments) {
    const ka = keyOf(a);
    const kb = keyOf(b);
    if (ka === kb) continue;
    const edgeKey = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    if (seen.has(edgeKey)) continue;
    seen.add(edgeKey);
    unique.push([a, b]);
  }
  const halfEdges = [];
  for (const [a, b] of unique) {
    const forward = { from: a, to: b, angle: Math.atan2(b.y - a.y, b.x - a.x) };
    const backward = { from: b, to: a, angle: Math.atan2(a.y - b.y, a.x - b.x) };
    forward.twin = backward;
    backward.twin = forward;
    halfEdges.push(forward, backward);
  }
  const rotations = new Map();
  for (const he of halfEdges) {
    const list = rotations.get(keyOf(he.from)) || [];
    list.push(he);
    rotations.set(keyOf(he.from), list);
  }
  for (const list of rotations.values()) {
    list.sort((p, q) => p.angle - q.angle || keyOf(p.to).localeCompare(keyOf(q.to)));
  }

  const used = new Set();
  const cycles = [];
  for (const start of halfEdges) {
    if (used.has(start)) continue;
    const cycle = [start.from];
    let he = start;
    for (let guard = 0; guard <= halfEdges.length + 1; guard += 1) {
      used.add(he);
      cycle.push(he.to);
      const list = rotations.get(keyOf(he.to)) || [];
      const twinIndex = list.indexOf(he.twin);
      const next = twinIndex < 0 ? null : list[(twinIndex - 1 + list.length) % list.length];
      if (!next || next === start) break; // loop closed
      if (used.has(next)) break; // malformed rotation — bail out safely
      he = next;
    }
    if (cycle.length >= 4) {
      const last = cycle[cycle.length - 1];
      if (keyOf(last) === keyOf(cycle[0])) cycle.pop();
      cycles.push(cycle.map((p) => ({ x: p.x, y: p.y })));
    }
  }
  return cycles;
}

function signedArea(ring) {
  let area = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/** A point on the face's side (left) of the cycle's first edge. */
function faceSideProbe(ring) {
  if (!ring || ring.length < 2) return null;
  const a = ring[0];
  const b = ring[1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const eps = Math.max(1e-3, length * 1e-3);
  return {
    x: (a.x + b.x) / 2 - (dy / length) * eps,
    y: (a.y + b.y) / 2 + (dx / length) * eps,
  };
}

function pointInRing(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if ((a.y > point.y) !== (b.y > point.y) &&
        point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}