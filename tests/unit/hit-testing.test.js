import test from 'node:test';
import assert from 'node:assert/strict';

import { createRect, createEllipse, createLine, createPath } from '../../src/core/document.js';
import { hitShape, hitTest, shapesInMarquee, pickHandle, worldHandleAnchors } from '../../src/core/hitTest.js';

test('hit testing: filled rectangles hit their interior and reject distant points', () => {
  const shape = createRect(10, 10, 40, 30);
  assert.equal(hitShape(shape, { x: 20, y: 20 }, 0), true);
  assert.equal(hitShape(shape, { x: 100, y: 100 }, 0), false);
});

test('hit testing: outline-only rectangles hit edges but not their center', () => {
  const shape = createRect(0, 0, 100, 80, { fill: null, strokeWidth: 2 });
  assert.equal(hitShape(shape, { x: 0, y: 40 }, 2), true);
  assert.equal(hitShape(shape, { x: 50, y: 40 }, 2), false);
});

test('hit testing: ellipse uses normalized ellipse coordinates', () => {
  const shape = createEllipse({ x: 0, y: 0, width: 100, height: 60 });
  assert.equal(hitShape(shape, { x: 50, y: 30 }, 0), true);
  assert.equal(hitShape(shape, { x: 99, y: 59 }, 0), false);
});

test('hit testing: line and open path use segment distance', () => {
  const line = createLine({ x: 0, y: 0 }, { x: 100, y: 0 }, { strokeWidth: 2 });
  const path = createPath([{ x: 0, y: 20 }, { x: 50, y: 40 }, { x: 100, y: 20 }]);
  assert.equal(hitShape(line, { x: 50, y: 1.5 }, 1), true);
  assert.equal(hitShape(line, { x: 50, y: 10 }, 1), false);
  assert.equal(hitShape(path, { x: 50, y: 40 }, 0), true);
});

test('hit testing: closed filled paths include their interior', () => {
  const triangle = createPath(
    [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 100 }],
    { closed: true },
    { fill: '#ff0000' },
  );
  assert.equal(hitShape(triangle, { x: 50, y: 30 }, 0), true);
  assert.equal(hitShape(triangle, { x: 5, y: 90 }, 0), false);
});

test('hit testing: hidden shapes never intercept pointer hits', () => {
  const shape = createRect(0, 0, 100, 100);
  shape.visible = false;
  assert.equal(hitShape(shape, { x: 50, y: 50 }, 0), false);
  assert.equal(hitTest([shape], { x: 50, y: 50 }), null);
});

test('hit testing: topmost shape wins in bottom-to-top order', () => {
  const bottom = createRect(0, 0, 100, 100);
  const top = createEllipse({ x: 20, y: 20, width: 60, height: 60 });
  assert.equal(hitTest([bottom, top], { x: 50, y: 50 }), top);
});

test('hit testing: tolerance scales inversely with zoom', () => {
  const line = createLine({ x: 0, y: 0 }, { x: 100, y: 0 });
  assert.equal(hitTest([line], { x: 50, y: 5 }, 6, 1), line);
  assert.equal(hitTest([line], { x: 50, y: 5 }, 6, 2), null);
});

test('hit testing: marquee selects bounding-box intersections, including touching edges', () => {
  const first = createRect(0, 0, 20, 20);
  const second = createRect(20, 0, 20, 20);
  const third = createRect(50, 50, 10, 10);
  assert.deepEqual(shapesInMarquee([first, second, third], {
    x: 10, y: 0, width: 10, height: 20,
  }), [first, second]);
});

test('hit testing: handle anchors and handle picking use world coordinates', () => {
  const box = { x: 10, y: 20, width: 100, height: 60 };
  assert.deepEqual(worldHandleAnchors(box).se, { x: 110, y: 80 });
  assert.equal(pickHandle(box, { x: 110, y: 80 }, 1), 'se');
  assert.equal(pickHandle(box, { x: 60, y: 50 }, 1), null);
});


test('hit testing follows cubic Bézier curves instead of their straight anchor chord', () => {
  const curve = createPath([
    { x: 0, y: 0, outHandle: { x: 0, y: 100 } },
    { x: 100, y: 0, inHandle: { x: 100, y: 100 } },
  ]);
  assert.equal(hitShape(curve, { x: 50, y: 75 }, 2), true);
  assert.equal(hitShape(curve, { x: 50, y: 0 }, 2), false);
});
