import test from 'node:test';
import assert from 'node:assert/strict';
import { generateHairs, toneColor } from '../../src/core/fur.js';
import { pointInRings } from '../../src/core/booleans.js';

const square = [[{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]];

test('hairs are rooted inside the outline and are reproducible', () => {
  const a = generateHairs(square, { count: 120, seed: 7 });
  const b = generateHairs(square, { count: 120, seed: 7 });
  assert.equal(a.length, 120);
  assert.deepEqual(a, b);
  assert.ok(a.every((h) => pointInRings(h.points[0], square)));
  assert.notDeepEqual(a, generateHairs(square, { count: 120, seed: 8 }));
});

test('uniform flow follows the angle; radial flow points away from the centre', () => {
  const down = generateHairs(square, { count: 60, angle: 90, spread: 0, curl: 0, seed: 3 });
  assert.ok(down.every((h) => h.points[2].y > h.points[0].y && Math.abs(h.points[2].x - h.points[0].x) < 1e-6));
  const radial = generateHairs(square, { count: 60, flow: 'radial', spread: 0, curl: 0, seed: 3 });
  assert.ok(radial.every((h) => Math.hypot(h.points[2].x - 50, h.points[2].y - 50) > Math.hypot(h.points[0].x - 50, h.points[0].y - 50)));
});

test('toneColor lightens and darkens', () => {
  assert.equal(toneColor('#808080', 1), '#ffffff');
  assert.equal(toneColor('#808080', -1), '#000000');
  assert.equal(toneColor('#808080', 0), '#808080');
});
