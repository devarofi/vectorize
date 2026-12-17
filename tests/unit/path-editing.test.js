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

import { anchorMode, setAnchorMode } from '../../src/core/pathEditing.js';

const corner = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];

test('Smooth pulls collinear handles out of a corner; Corner removes them', () => {
  const [, a] = setAnchorMode(corner, [1], 'smooth');
  assert.equal(anchorMode(a), 'smooth');
  const cross = (a.inHandle.x - a.x) * (a.outHandle.y - a.y) - (a.inHandle.y - a.y) * (a.outHandle.x - a.x);
  assert.ok(Math.abs(cross) < 1e-6);
  const [, b] = setAnchorMode([corner[0], a, corner[2]], [1], 'corner');
  assert.equal(b.inHandle, undefined);
  assert.equal(anchorMode(b), 'corner');
});

test('smooth point: dragging one handle swings the other but keeps its length', () => {
  const pts = setAnchorMode(corner, [1], 'smooth');
  const before = Math.hypot(pts[1].inHandle.x - 100, pts[1].inHandle.y);
  const moved = moveAnchorHandle(pts, 1, 'outHandle', { x: 100, y: 80 })[1];
  assert.equal(Math.hypot(moved.inHandle.x - 100, moved.inHandle.y), before);
  assert.ok(Math.abs(moved.inHandle.x - 100) < 1e-9 && moved.inHandle.y < 0);
});

test('symmetric point: the opposite handle mirrors length and direction', () => {
  const pts = setAnchorMode(corner, [1], 'symmetric');
  const moved = moveAnchorHandle(pts, 1, 'outHandle', { x: 100, y: 60 })[1];
  assert.deepEqual([moved.inHandle.x, moved.inHandle.y], [100, -60]);
});

test('cusp / Alt-drag: handles move independently', () => {
  const pts = setAnchorMode(corner, [1], 'smooth');
  const moved = moveAnchorHandle(pts, 1, 'outHandle', { x: 160, y: 10 }, { independent: true })[1];
  assert.deepEqual(moved.inHandle, pts[1].inHandle);
  assert.equal(anchorMode(moved), 'cusp');
});

test('an open path end point only gets the handle that faces its neighbour', () => {
  const [a] = setAnchorMode(corner, [0], 'smooth');
  assert.equal(a.inHandle, undefined);
  assert.ok(a.outHandle);
});

import { handleVisibleSet, anchorsInBox } from '../../src/core/pathEditing.js';

test('handles show only for picked anchors and their neighbours', () => {
  assert.equal(handleVisibleSet(5, []), null);
  assert.deepEqual([...handleVisibleSet(5, [2])].sort(), [1, 2, 3]);
  assert.deepEqual([...handleVisibleSet(5, [0], { closed: true })].sort(), [0, 1, 4]);
  assert.deepEqual([...handleVisibleSet(5, [0])].sort(), [0, 1]);
});
test('anchorsInBox returns the indices inside a box', () => {
  const pts = [{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 200, y: 10 }];
  assert.deepEqual(anchorsInBox(pts, { x: -5, y: -5, width: 100, height: 100 }), [0, 1]);
});
test('anchor mode survives resizing a path', async () => {
  const { createPath, resizeShapeToBox } = await import('../../src/core/document.js');
  const path = createPath([{ x: 0, y: 0 }, { x: 100, y: 0, mode: 'smooth', inHandle: { x: 80, y: 0 }, outHandle: { x: 120, y: 0 } }, { x: 100, y: 100 }], {});
  resizeShapeToBox(path, { x: 0, y: 0, width: 400, height: 400 });
  assert.equal(path.geometry.points[1].mode, 'smooth');
});

test('bendSegment pulls the curve through the target without moving anchors', async () => {
  const { bendSegment, nearestSegment, cubicPoint } = await import('../../src/core/pathEditing.js');
  const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
  const seg = nearestSegment(pts, { x: 50, y: 3 }, { tolerance: 8 });
  assert.equal(seg.index, 0);
  assert.ok(Math.abs(seg.t - 0.5) < 0.05);
  const out = bendSegment(pts, 0, seg.t, { x: 50, y: -40 });
  assert.deepEqual([out[0].x, out[0].y, out[1].x, out[1].y], [0, 0, 100, 0]);
  const mid = cubicPoint(out[0], out[0].outHandle, out[1].inHandle, out[1], seg.t);
  assert.ok(Math.abs(mid.x - 50) < 1.5 && Math.abs(mid.y + 40) < 1.5, JSON.stringify(mid));
  assert.equal(nearestSegment(pts, { x: 50, y: 60 }, { tolerance: 8 }), null);
});
