import test from 'node:test';
import assert from 'node:assert/strict';
import { warpPoint, envelopeDistort, recognizeShape, ENVELOPES } from '../../src/core/distort.js';

const box = { x: 0, y: 0, width: 100, height: 100 };
test('warpPoint keeps corners for arc and is finite for every preset', () => {
  for (const t of ENVELOPES) for (const a of [-1, 0.5, 1]) {
    const p = warpPoint({ x: 30, y: 70 }, box, t, a);
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  }
  const left = warpPoint({ x: 0, y: 50 }, box, 'arc', 1);
  assert.equal(left.y, 50);
  const mid = warpPoint({ x: 50, y: 50 }, box, 'arc', 1);
  assert.ok(mid.y < 50);
});
test('envelopeDistort densifies a rectangle', () => {
  const rect = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
  const out = envelopeDistort(rect, true, 'wave', 0.5, box);
  assert.ok(out.length > 20);
});
test('Shaper recognises line, circle, rectangle, triangle', () => {
  const line = Array.from({ length: 20 }, (_, i) => ({ x: i * 10, y: i * 5 + (i % 2) }));
  assert.equal(recognizeShape(line).kind, 'line');
  const circle = Array.from({ length: 40 }, (_, i) => ({ x: 50 + 40 * Math.cos(i / 40 * 6.28) + (i % 3), y: 50 + 38 * Math.sin(i / 40 * 6.28) }));
  circle.push({ ...circle[0] });
  assert.equal(recognizeShape(circle).kind, 'ellipse');
  const edge = (a, b, n) => Array.from({ length: n }, (_, i) => ({ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n }));
  const R = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }, { x: 0, y: 60 }];
  const rect = [...edge(R[0], R[1], 10), ...edge(R[1], R[2], 8), ...edge(R[2], R[3], 10), ...edge(R[3], R[0], 8), R[0]];
  assert.equal(recognizeShape(rect).kind, 'rect');
  const T = [{ x: 0, y: 100 }, { x: 50, y: 0 }, { x: 100, y: 100 }];
  const tri = [...edge(T[0], T[1], 10), ...edge(T[1], T[2], 10), ...edge(T[2], T[0], 10), T[0]];
  const r = recognizeShape(tri);
  assert.equal(r.kind, 'polygon');
  assert.equal(r.points.length, 3);
});

import { makeSpineLookup, bendOutline } from '../../src/core/spine.js';
test('bendOutline wraps artwork along a spine', () => {
  const lookup = makeSpineLookup([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]);
  const art = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 10 }, { x: 0, y: 10 }];
  const out = bendOutline(art, true, { x: 0, y: 0, width: 100, height: 10 }, lookup);
  assert.ok(out.length > 8 && out.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  const end = out.reduce((m, p) => (p.y > m.y ? p : m));
  assert.ok(end.y > 90); // reached the bent leg
});

import { puppetDisplace } from '../../src/core/distort.js';
test('puppetDisplace follows the pulled pin and keeps far corners', () => {
  const box = { x: 0, y: 0, width: 100, height: 100 };
  const pins = [{ at: { x: 50, y: 50 }, dx: 20, dy: 0 }];
  const near = puppetDisplace({ x: 52, y: 50 }, pins, box);
  assert.ok(near.x > 60);
  const corner = puppetDisplace({ x: 0, y: 0 }, pins, box);
  assert.ok(Math.abs(corner.x) < 2 && Math.abs(corner.y) < 2);
  assert.deepEqual(puppetDisplace({ x: 5, y: 5 }, [], box), { x: 5, y: 5 });
});

import { meshWarpPoint, emptyMesh, meshGrid } from '../../src/core/distort.js';
test('mesh warp: zero offsets are identity, an offset pulls nearby points', () => {
  const box = { x: 0, y: 0, width: 100, height: 100 };
  const flat = emptyMesh(2, 2);
  assert.deepEqual(meshWarpPoint({ x: 33, y: 71 }, box, 2, 2, flat), { x: 33, y: 71 });
  const moved = emptyMesh(2, 2);
  moved[4] = { dx: 20, dy: -10 }; // centre control point
  const centre = meshWarpPoint({ x: 50, y: 50 }, box, 2, 2, moved);
  assert.deepEqual(centre, { x: 70, y: 40 });
  const corner = meshWarpPoint({ x: 0, y: 0 }, box, 2, 2, moved);
  assert.deepEqual(corner, { x: 0, y: 0 });
  assert.equal(meshGrid(box, 2, 2).length, 9);
});

import { generateBristles } from '../../src/core/spine.js';
import { mulberry32 } from '../../src/core/fur.js';
test('generateBristles is deterministic and stays near the spine', () => {
  const spine = [{ x: 0, y: 0 }, { x: 200, y: 0 }];
  const a = generateBristles(spine, { bristles: 10, width: 20, dryness: 0.5 }, mulberry32(3));
  const b = generateBristles(spine, { bristles: 10, width: 20, dryness: 0.5 }, mulberry32(3));
  assert.deepEqual(a, b);
  assert.ok(a.length >= 10);
  for (const s of a) for (const p of s.points) assert.ok(Math.abs(p.y) <= 20 && p.x >= -1 && p.x <= 201);
  assert.deepEqual(generateBristles([{ x: 0, y: 0 }], {}, mulberry32(1)), []);
});
