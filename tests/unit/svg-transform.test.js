import test from 'node:test';
import assert from 'node:assert/strict';

import { parseSvgTransform, multiplyMatrix, applyMatrixToShape, applyMatrixToPoint, IDENTITY_MATRIX } from '../../src/core/svgTransform.js';
import { createRect, createEllipse, createPath, shapeBounds } from '../../src/core/document.js';

test('parseSvgTransform composes translate/scale/rotate/matrix lists', () => {
  assert.deepEqual(parseSvgTransform(''), IDENTITY_MATRIX);
  assert.deepEqual(parseSvgTransform('translate(10, 20)'), [1, 0, 0, 1, 10, 20]);
  assert.deepEqual(parseSvgTransform('scale(2)'), [2, 0, 0, 2, 0, 0]);
  assert.deepEqual(parseSvgTransform('translate(10 20) scale(2)'), [2, 0, 0, 2, 10, 20]);

  const rotated = parseSvgTransform('rotate(90)');
  const point = applyMatrixToPoint(rotated, { x: 1, y: 0 });
  assert.ok(Math.abs(point.x) < 1e-9 && Math.abs(point.y - 1) < 1e-9);

  assert.deepEqual(parseSvgTransform('matrix(1 0 0 1 5 6)'), [1, 0, 0, 1, 5, 6]);
  assert.equal(parseSvgTransform('skewX(45)') !== null, true);

  // Unsupported or malformed input is rejected safely.
  assert.equal(parseSvgTransform('rotate3d(1)'), null);
  assert.equal(parseSvgTransform('translate(abc)'), null);
  assert.equal(parseSvgTransform('matrix(1 2 3)'), null);
});

test('multiplyMatrix matches sequential point application', () => {
  const combined = multiplyMatrix([2, 0, 0, 2, 0, 0], [1, 0, 0, 1, 5, 5]);
  const direct = applyMatrixToPoint(combined, { x: 1, y: 1 });
  assert.deepEqual(direct, { x: 12, y: 12 });
});

test('applyMatrixToShape keeps kinds for axis-aligned transforms and converts otherwise', () => {
  const rectShape = createRect(0, 0, 10, 10);
  applyMatrixToShape(rectShape, [1, 0, 0, 1, 5, 5]);
  assert.equal(rectShape.kind, 'rect');
  assert.deepEqual(shapeBounds(rectShape), { x: 5, y: 5, width: 10, height: 10 });

  const scaled = createEllipse({ x: 0, y: 0, width: 20, height: 10 });
  applyMatrixToShape(scaled, [2, 0, 0, 2, 0, 0]);
  assert.equal(scaled.kind, 'ellipse');
  assert.deepEqual(shapeBounds(scaled), { x: 0, y: 0, width: 40, height: 20 });

  const rotated = createRect(0, 0, 10, 10);
  applyMatrixToShape(rotated, parseSvgTransform('rotate(90)'));
  assert.equal(rotated.kind, 'path', 'rotated rects convert to paths');
  const bounds = shapeBounds(rotated);
  assert.ok(Math.abs(bounds.x + 10) < 1e-9 && Math.abs(bounds.y) < 1e-9);

  const curve = createPath([
    { x: 0, y: 0, outHandle: { x: 5, y: 10 } },
    { x: 20, y: 0, inHandle: { x: 15, y: 10 } },
  ], { closed: false });
  applyMatrixToShape(curve, [1, 0, 0, 1, 0, 5]);
  assert.deepEqual(curve.geometry.points[0], { x: 0, y: 5, outHandle: { x: 5, y: 15 } });
});