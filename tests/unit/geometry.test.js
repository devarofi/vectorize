import test from 'node:test';
import assert from 'node:assert/strict';

import {
  boxFromCorners,
  pointInBox,
  unionBoxes,
  unionAll,
  distanceToSegment,
  snapToGrid,
  resizeBox,
} from '../../src/utils/geometry.js';
import {
  createRect,
  createEllipse,
  createLine,
  createPath,
  shapeBounds,
  translateShape,
  resizeShapeToBox,
} from '../../src/core/document.js';
import { assertApproximately, assertBounds } from '../helpers/geometryAssertions.js';

test('geometry: boxFromCorners normalizes every drag direction', () => {
  assert.deepEqual(boxFromCorners({ x: 30, y: 40 }, { x: 10, y: 5 }), {
    x: 10, y: 5, width: 20, height: 35,
  });
});

test('geometry: pointInBox includes edges and applies tolerance symmetrically', () => {
  const box = { x: 10, y: 20, width: 30, height: 40 };
  assert.equal(pointInBox({ x: 10, y: 20 }, box), true);
  assert.equal(pointInBox({ x: 9, y: 20 }, box), false);
  assert.equal(pointInBox({ x: 9, y: 20 }, box, 1), true);
});

test('geometry: union and unionAll cover the complete input extent', () => {
  assert.deepEqual(unionBoxes(
    { x: 10, y: 10, width: 20, height: 20 },
    { x: 0, y: 25, width: 30, height: 10 },
  ), { x: 0, y: 10, width: 30, height: 25 });
  assert.deepEqual(unionAll([
    { x: 10, y: 10, width: 5, height: 5 },
    { x: -5, y: 0, width: 10, height: 20 },
  ]), { x: -5, y: 0, width: 20, height: 20 });
  assert.equal(unionAll([]), null);
});

test('geometry: distanceToSegment clamps projection to endpoints', () => {
  assertApproximately(distanceToSegment(
    { x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 },
  ), 3);
  assertApproximately(distanceToSegment(
    { x: -3, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 },
  ), 5);
  assertApproximately(distanceToSegment(
    { x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 },
  ), 5);
});

test('geometry: snapToGrid supports disabled and enabled snapping', () => {
  assert.equal(snapToGrid(13, 0), 13);
  assert.equal(snapToGrid(13, 5), 15);
  assert.equal(snapToGrid(-13, 5), -15);
});

test('geometry: resizeBox supports edge crossing and keeps corner aspect ratio', () => {
  assert.deepEqual(resizeBox(
    { x: 10, y: 10, width: 20, height: 10 },
    'nw',
    { x: 25, y: 15 },
  ), { x: 30, y: 20, width: 5, height: 5 });
  const resized = resizeBox(
    { x: 0, y: 0, width: 100, height: 50 },
    'se',
    { x: 50, y: 10 },
    { keepAspect: true },
  );
  assertApproximately(resized.width / resized.height, 2);
  assert.equal(resized.x, 0);
  assert.equal(resized.y, 0);
});

test('geometry: primitive bounds and translation preserve shape dimensions', () => {
  const shapes = [
    createRect(10, 20, 30, 40),
    createEllipse({ x: 10, y: 20, width: 30, height: 40 }),
    createLine({ x: 10, y: 20 }, { x: 40, y: 60 }),
    createPath([{ x: 10, y: 20 }, { x: 25, y: 35 }, { x: 40, y: 60 }]),
  ];
  for (const shape of shapes) {
    const before = shapeBounds(shape);
    translateShape(shape, 7, -3);
    const after = shapeBounds(shape);
    assertBounds(after, { x: before.x + 7, y: before.y - 3, width: before.width, height: before.height });
  }
});

test('geometry: resizeShapeToBox maps primitives and paths to the requested bounds', () => {
  const shapes = [
    createRect(0, 0, 10, 20),
    createEllipse({ x: 0, y: 0, width: 10, height: 20 }),
    createLine({ x: 0, y: 0 }, { x: 10, y: 20 }),
    createPath([{ x: 0, y: 0 }, { x: 10, y: 20 }]),
  ];
  const target = { x: 50, y: 60, width: 40, height: 80 };
  for (const shape of shapes) {
    resizeShapeToBox(shape, target);
    assertBounds(shapeBounds(shape), target);
  }
});
