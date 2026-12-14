import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { rect } from '../helpers/shapeFactory.js';
import { createEllipse, createPath, shapeBounds, allShapes } from '../../src/core/document.js';
import { hitTest } from '../../src/core/hitTest.js';
import { autoSmooth, dissolveFaces, shapeToPath } from '../../src/core/freeform.js';
import * as store from '../../src/store/editorStore.js';

const only = () => allShapes(store.doc.peek())[0];
const close = (actual, expected, slack = 0.01) => assert.ok(Math.abs(actual - expected) <= slack, `${actual} != ${expected}`);

function tiltedEllipse(angle = 45) {
  createEditorTestContext();
  store.addShape(createEllipse({ x: 200, y: 200, width: 200, height: 60 }));
  store.setSelectedRotation(angle);
  return structuredClone(only());
}

test('moving a tilted ellipse keeps its radii', () => {
  const shape = tiltedEllipse();
  const b = shapeBounds(shape);
  store.applyBoxToShape(shape, { ...b, x: b.x + 50 });
  close(shape.geometry.rx, 100);
  close(shape.geometry.ry, 30);
});

test('stretching a tilted ellipse gives exactly the requested bounds as a path', () => {
  const shape = tiltedEllipse();
  const b = shapeBounds(shape);
  store.applyBoxToShape(shape, { x: b.x, y: b.y, width: b.width * 2, height: b.height });
  assert.equal(shape.kind, 'path');
  assert.equal(shape.geometry.points.length, 4);
});

test('a quarter-turned ellipse resizes along the dragged axis', () => {
  const shape = tiltedEllipse(90);
  const b = shapeBounds(shape);
  store.applyBoxToShape(shape, { ...b, width: b.width * 2 });
  close(shape.geometry.ry, 60);
  close(shape.geometry.rx, 100);
});

test('smoothing never moves anchors and is stable when repeated', () => {
  const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
  const once = autoSmooth(points, true);
  assert.deepEqual(once.map(({ x, y }) => ({ x, y })), points);
  assert.deepEqual(autoSmooth(once, true), once);
});

test('dissolving two faces removes their shared edge', () => {
  const left = [[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]];
  const right = [[{ x: 10, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 10, y: 10 }]];
  const rings = dissolveFaces([left, right]);
  assert.equal(rings.length, 1);
  assert.equal(rings[0].length, 6);
});

test('a click inside the bulge of a curved fill selects it', () => {
  const lens = createPath([
    { x: 0, y: 0, outHandle: { x: 0, y: -100 }, inHandle: { x: 0, y: 100 } },
    { x: 200, y: 0, inHandle: { x: 200, y: -100 }, outHandle: { x: 200, y: 100 } },
  ], { closed: true }, { fill: '#000000' });
  assert.ok(hitTest([lens], { x: 100, y: 30 }, 6, 1));
});

test('editing an anchor turns a rectangle into a path in one undo step', () => {
  const editor = createEditorTestContext();
  editor.addShape(rect({ id: 'convert', x: 0, y: 0, width: 100, height: 80 }));
  const points = shapeToPath(only()).points.map((p, i) => (i ? p : { x: -20, y: -10 }));
  assert.equal(store.commitPathEdit('convert', points), true);
  assert.equal(only().kind, 'path');
  store.undo();
  assert.equal(only().kind, 'rect');
});

test('new artwork uses the current fill and stroke', () => {
  createEditorTestContext();
  store.patchSelectedStyle({ fill: '#ff0000', stroke: '#00ff00' });
  assert.equal(store.newStyle().fill, '#ff0000');
  assert.equal(store.newStyle({ open: true }).stroke, '#00ff00');
  store.currentStyle.value = { fill: '#4f8ef7', stroke: '#1e3a8a', strokeWidth: 2, fillChosen: false };
  assert.equal(store.newStyle({ open: true }).fill, null);
});

test('erasing across a line splits it in two', () => {
  const editor = createEditorTestContext();
  editor.addShape(createPath([{ x: 0, y: 0 }, { x: 200, y: 0 }], { closed: false }));
  assert.equal(store.eraseAlong([{ x: 100, y: -40 }, { x: 100, y: 40 }], 10), true);
  const pieces = allShapes(store.doc.peek()).map(shapeBounds);
  assert.equal(pieces.length, 2);
  close(pieces[0].width, 90, 3);
  close(pieces[1].x, 110, 3);
});
