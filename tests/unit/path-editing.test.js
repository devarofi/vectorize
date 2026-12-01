import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cubicPoint,
  insertAnchor,
  moveAnchor,
  moveAnchorHandle,
  normalizePathPoints,
  removeAnchor,
} from '../../src/core/pathEditing.js';

test('anchor movement preserves relative handle offsets', () => {
  const points = [{ x: 10, y: 10, inHandle: { x: 5, y: 10 }, outHandle: { x: 15, y: 10 } }];
  assert.deepEqual(moveAnchor(points, 0, { x: 20, y: 30 }), [{
    x: 20, y: 30, inHandle: { x: 15, y: 30 }, outHandle: { x: 25, y: 30 },
  }]);
});

test('handle movement can mirror the opposite handle around its anchor', () => {
  const points = [{ x: 10, y: 10, inHandle: { x: 0, y: 10 }, outHandle: { x: 20, y: 10 } }];
  assert.deepEqual(moveAnchorHandle(points, 0, 'outHandle', { x: 10, y: 20 }, { mirrored: true }), [{
    x: 10, y: 10, inHandle: { x: 10, y: 0 }, outHandle: { x: 10, y: 20 },
  }]);
});

test('insert and remove anchor preserve open/closed path minimums', () => {
  const points = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }];
  assert.equal(insertAnchor(points, 0, 0.25).length, 4);
  assert.equal(removeAnchor(points, 1).length, 2);
  assert.equal(removeAnchor(points, 1, { closed: true }).length, 3);
  assert.equal(normalizePathPoints([{ x: 1, y: 2 }, { x: NaN, y: 2 }]).length, 1);
});

test('cubicPoint evaluates endpoints and midpoint', () => {
  const p = cubicPoint({ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }, 0.5);
  assert.deepEqual(p, { x: 5, y: 7.5 });
});
