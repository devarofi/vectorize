import test from 'node:test';
import assert from 'node:assert/strict';

import { joinPaths, offsetRing, strokeOutline } from '../../src/core/pathCommands.js';

test('joinPaths merges two chains at the nearest endpoint pair and drops the duplicate', () => {
  const a = { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], closed: false };
  const b = { points: [{ x: 10, y: 0 }, { x: 10, y: 10 }], closed: false };
  const merged = joinPaths(a, b);
  assert.equal(merged.length, 3, 'shared vertex appears once');
  assert.deepEqual(merged.map((p) => [p.x, p.y]), [[0, 0], [10, 0], [10, 10]]);
  // Reversed input still finds the same junction.
  const reversed = joinPaths(a, { points: b.points.slice().reverse(), closed: false });
  assert.deepEqual(reversed.map((p) => [p.x, p.y]), [[0, 0], [10, 0], [10, 10]]);
  assert.equal(joinPaths({ ...a, closed: true }, b), null, 'closed operands are refused');
});

test('offsetRing moves a square outward by the requested distance', () => {
  const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
  const out = offsetRing(square, 10);
  assert.equal(out.length, 4);
  // Bounding box grows by ~10 on each side.
  const xs = out.map((p) => p.x), ys = out.map((p) => p.y);
  assert.ok(Math.min(...xs) < -5 && Math.max(...xs) > 105, 'outer offset grows the box');
  const inside = offsetRing(square, -10);
  const ixs = inside.map((p) => p.x), iys = inside.map((p) => p.y);
  assert.ok(Math.min(...ixs) > 0 && Math.max(...ixs) < 100, 'negative offset shrinks the box');
  assert.equal(offsetRing(square, 0), null, 'zero distance refused');
  assert.equal(offsetRing(square.slice(0, 2), 10), null, 'ring needs 3+ points');
});

test('strokeOutline wraps a polyline into an even-width closed ring', () => {
  const line = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  const ring = strokeOutline(line, 8);
  assert.equal(ring.length, 4, 'two edge points mirrored = 4 ring points');
  const ys = ring.map((p) => p.y);
  assert.deepEqual(Math.min(...ys), -4);
  assert.deepEqual(Math.max(...ys), 4);
  assert.equal(strokeOutline(line, 0), null, 'zero width refused');
});