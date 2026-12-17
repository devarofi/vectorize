import test from 'node:test';
import assert from 'node:assert/strict';
import { roughenPoints } from '../../src/core/roughen.js';

const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];

test('roughen adds points and keeps them within the displacement size', () => {
  const out = roughenPoints(square, true, { size: 4, spacing: 10, seed: 5 });
  assert.ok(out.length >= 36);
  const dist = (p) => Math.min(...[[0, p.y], [100, p.y], [p.x, 0], [p.x, 100]].map(([a, b], k) => (k < 2 ? Math.abs(p.x - a) : Math.abs(p.y - b))));
  assert.ok(out.every((p) => dist(p) <= 4.01), 'all points stay within size of the original edge');
  assert.deepEqual(out, roughenPoints(square, true, { size: 4, spacing: 10, seed: 5 }));
});

test('size 0 reproduces the outline', () => {
  const out = roughenPoints(square, true, { size: 0, spacing: 10 });
  assert.ok(out.every((p) => (p.x === 0 || p.x === 100 || p.y === 0 || p.y === 100) || Math.abs(p.x) < 1e-9));
});
