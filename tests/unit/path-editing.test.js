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


test('inserting an anchor on a cubic segment preserves the curve by subdivision', () => {
  const points = [
    { x: 0, y: 0, outHandle: { x: 0, y: 100 } },
    { x: 100, y: 0, inHandle: { x: 100, y: 100 } },
  ];
  const originalMidpoint = cubicPoint(points[0], points[0].outHandle, points[1].inHandle, points[1], 0.5);
  const inserted = insertAnchor(points, 0, 0.5);
  assert.deepEqual({ x: inserted[1].x, y: inserted[1].y }, originalMidpoint);
  assert.deepEqual(
    cubicPoint(inserted[0], inserted[0].outHandle, inserted[1].inHandle, inserted[1], 1),
    originalMidpoint,
  );
  assert.deepEqual(
    cubicPoint(inserted[1], inserted[1].outHandle, inserted[2].inHandle, inserted[2], 0),
    originalMidpoint,
  );
});


test('closed paths can insert an anchor on the closing segment', () => {
  const points = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }];
  const inserted = insertAnchor(points, 2, 0.5, { closed: true });
  assert.equal(inserted.length, 4);
  assert.deepEqual(inserted.at(-1), { x: 10, y: 10 });
});
