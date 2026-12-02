import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { rect } from '../helpers/shapeFactory.js';
import * as store from '../../src/store/editorStore.js';
import { shapeBounds } from '../../src/core/document.js';

/** Signed-shoelace area over path points or compound subpaths. */
function shapeArea(shape) {
  const rings = shape.kind === 'compound'
    ? (shape.geometry.subpaths || []).map((ring) => ring.points)
    : [shape.geometry.points || []];
  return Math.abs(rings.reduce((total, ring) => {
    let area = 0;
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      area += a.x * b.y - b.x * a.y;
    }
    return total + area / 2;
  }, 0));
}

test('Divide splits two overlapping shapes into three styled regions', () => {
  const editor = createEditorTestContext();
  const a = rect({ id: 'divide-a', x: 0, y: 0, width: 100, height: 100, style: { fill: '#ff0000' } });
  const b = rect({ id: 'divide-b', x: 50, y: 50, width: 100, height: 100, style: { fill: '#0000ff' } });
  editor.addShapes([a, b]);
  editor.store.select([a.id, b.id]);

  assert.equal(store.pathfinderOp('divide'), true);
  assert.equal(editor.document.layers[0].shapes.length, 3, 'three disjoint regions');
  const total = editor.document.layers[0].shapes.reduce((sum, shape) => sum + shapeArea(shape), 0);
  assert.equal(Math.round(total), 17500, 'regions cover the union exactly');
  store.undo();
  assert.equal(editor.document.layers[0].shapes.length, 2);
});

test('Trim keeps the top shape whole and removes hidden parts below', () => {
  const editor = createEditorTestContext();
  const a = rect({ id: 'trim-a', x: 0, y: 0, width: 100, height: 100 });
  const b = rect({ id: 'trim-b', x: 50, y: 50, width: 100, height: 100 });
  editor.addShapes([a, b]);
  editor.store.select([a.id, b.id]);

  assert.equal(store.pathfinderOp('trim'), true);
  const shapes = editor.document.layers[0].shapes;
  assert.equal(shapes.length, 2);
  assert.equal(Math.round(shapeArea(shapes[0])), 7500, 'bottom loses the covered part');
  assert.equal(Math.round(shapeArea(shapes[1])), 10000, 'top stays whole');
});

test('Merge unites same-style areas and trims different-style areas', () => {
  const editor = createEditorTestContext();
  const a = rect({ id: 'merge-a', x: 0, y: 0, width: 100, height: 100, style: { fill: '#ff0000' } });
  const b = rect({ id: 'merge-b', x: 50, y: 50, width: 100, height: 100, style: { fill: '#ff0000' } });
  editor.addShapes([a, b]);
  editor.store.select([a.id, b.id]);
  assert.equal(store.pathfinderOp('merge'), true);
  let shapes = editor.document.layers[0].shapes;
  assert.equal(shapes.length, 1, 'same-style overlap unites');
  assert.equal(Math.round(shapeArea(shapes[0])), 17500);
  store.undo();

  // Different fills stay separate with hidden parts trimmed.
  const editor2 = createEditorTestContext();
  const c = rect({ id: 'merge-c', x: 0, y: 0, width: 100, height: 100, style: { fill: '#ff0000' } });
  const d = rect({ id: 'merge-d', x: 50, y: 50, width: 100, height: 100, style: { fill: '#0000ff' } });
  editor2.addShapes([c, d]);
  editor2.store.select([c.id, d.id]);
  assert.equal(store.pathfinderOp('merge'), true);
  shapes = editor2.document.layers[0].shapes;
  assert.equal(shapes.length, 2, 'different styles stay separate');
  assert.deepEqual(shapes.map((shape) => Math.round(shapeArea(shape))).sort((x, y) => x - y), [7500, 10000]);
});

test('Crop clips the lower artwork with the topmost shape', () => {
  const editor = createEditorTestContext();
  const a = rect({ id: 'crop-a', x: 0, y: 0, width: 100, height: 100 });
  const b = rect({ id: 'crop-b', x: 50, y: 50, width: 100, height: 100 });
  editor.addShapes([a, b]);
  editor.store.select([a.id, b.id]);
  assert.equal(store.pathfinderOp('crop'), true);
  const shapes = editor.document.layers[0].shapes;
  assert.equal(shapes.length, 1);
  assert.equal(Math.round(shapeArea(shapes[0])), 2500);
});

test('Outline converts boundaries into individual open path edges', () => {
  const editor = createEditorTestContext();
  const a = rect({ id: 'outline-a', x: 0, y: 0, width: 100, height: 100 });
  const b = rect({ id: 'outline-b', x: 50, y: 50, width: 100, height: 100 });
  editor.addShapes([a, b]);
  editor.store.select([a.id, b.id]);
  assert.equal(store.pathfinderOp('outline'), true);
  const shapes = editor.document.layers[0].shapes;
  assert.equal(shapes.length, 12, 'crossing square boundaries split into 12 edges');
  assert.ok(shapes.every((shape) => shape.kind === 'path' && !shape.geometry.closed));
  store.undo();
  assert.equal(editor.document.layers[0].shapes.length, 2);
});

test('key-object alignment aligns every other object to its bounds', () => {
  const editor = createEditorTestContext();
  const key = rect({ id: 'key-a', x: 0, y: 0, width: 100, height: 100 });
  const moving = rect({ id: 'key-b', x: 300, y: 240, width: 100, height: 100 });
  editor.addShapes([key, moving]);
  editor.store.select([key.id, moving.id]);

  assert.equal(store.setKeyObject(key.id), true);
  assert.equal(store.alignTarget.peek(), 'keyObject');
  store.alignSelected('left');
  assert.equal(shapeBounds(editor.selectedShapes.find((s) => s.id === key.id)).x, 0);
  assert.equal(shapeBounds(editor.selectedShapes.find((s) => s.id === moving.id)).x, 0, 'moving object aligns to the key object edge');

  store.alignSelected('top');
  assert.equal(shapeBounds(editor.selectedShapes.find((s) => s.id === moving.id)).y, 0);

  // A stale key object falls back to selection bounds gracefully.
  store.setKeyObject(null);
  assert.equal(store.alignTarget.peek(), 'keyObject', 'explicit clearing keeps the target mode');
});

test('renameShape renames an object through one undoable transaction', () => {
  const editor = createEditorTestContext();
  const target = rect({ id: 'rename-a', x: 0, y: 0, width: 10, height: 10 });
  editor.addShape(target);
  assert.equal(store.renameShape('rename-a', 'Battle Star'), true);
  assert.equal(editor.document.layers[0].shapes[0].name, 'Battle Star');
  store.undo();
  assert.equal(editor.document.layers[0].shapes[0].name, 'Fixture Rectangle');
  assert.equal(store.renameShape('rename-a', '   '), false, 'blank names are rejected');
});