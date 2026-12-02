import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { rect } from '../helpers/shapeFactory.js';
import * as store from '../../src/store/editorStore.js';

const ringArea = (ring) => {
  let area = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
};

const faceArea = (rings) => {
  const sorted = [...rings].sort((a, b) => ringArea(b) - ringArea(a));
  return sorted.reduce((total, ring, index) => total + (index === 0 ? ringArea(ring) : -ringArea(ring)), 0);
};

function overlapContext() {
  const editor = createEditorTestContext();
  const a = rect({ id: 'sb-a', x: 0, y: 0, width: 100, height: 100 });
  const b = rect({ id: 'sb-b', x: 50, y: 50, width: 100, height: 100 });
  editor.addShapes([a, b]);
  editor.store.select([a.id, b.id]);
  return editor;
}

const faceWithArea = (faces, area) => faces.find((face) => Math.round(faceArea(face)) === area);

test('shapeBuilderRegions detects the three faces of overlapping shapes', () => {
  overlapContext();
  const faces = store.shapeBuilderRegions();
  assert.equal(faces.length, 3);
  assert.ok(faceWithArea(faces, 2500));
  assert.equal(faces.filter((face) => Math.round(faceArea(face)) === 7500).length, 2);
});

test('queued regions merge into one shape as a single undoable step', () => {
  const editor = overlapContext();
  const faces = store.shapeBuilderRegions();
  const overlap = faceWithArea(faces, 2500);
  const exclusive = faces.find((face) => Math.round(faceArea(face)) === 7500);

  assert.equal(store.shapeBuilderToggle(overlap), true);
  assert.equal(store.shapeBuilderToggle(exclusive), true);
  assert.equal(store.shapeBuilderPending.peek().length, 2);
  assert.equal(store.shapeBuilderToggle(overlap), false, 'toggling again dequeues');
  assert.equal(store.shapeBuilderPending.peek().length, 1);

  assert.equal(store.shapeBuilderCommit(), true);
  assert.equal(store.shapeBuilderPending.peek().length, 0, 'queue is cleared after commit');
  assert.equal(editor.document.layers[0].shapes.length, 1);
  assert.equal(Math.round(faceArea([editor.document.layers[0].shapes[0].geometry.points])), 7500);

  store.undo();
  assert.equal(editor.document.layers[0].shapes.length, 2, 'one undo restores both operands');
});

test('discarding queued regions leaves the document untouched', () => {
  const editor = overlapContext();
  const faces = store.shapeBuilderRegions();
  store.shapeBuilderToggle(faces[0]);
  assert.equal(store.shapeBuilderDiscard(), true);
  assert.equal(store.shapeBuilderPending.peek().length, 0);
  assert.equal(editor.document.layers[0].shapes.length, 2);
});

test('subtracting an unqueued region erases it from the artwork', () => {
  const editor = overlapContext();
  const overlap = faceWithArea(store.shapeBuilderRegions(), 2500);
  assert.equal(store.shapeBuilderSubtract(overlap), true);
  const shapes = editor.document.layers[0].shapes;
  assert.equal(shapes.length, 1, 'the remaining artwork stays one shape with a hole');
  const rings = shapes[0].kind === 'compound'
    ? shapes[0].geometry.subpaths.map((entry) => entry.points)
    : [shapes[0].geometry.points];
  assert.equal(rings.length, 2, 'outer boundary plus the removed region hole');
  store.undo();
  assert.equal(editor.document.layers[0].shapes.length, 2);
});

test('subtracting a queued region only dequeues it', () => {
  const editor = overlapContext();
  const overlap = faceWithArea(store.shapeBuilderRegions(), 2500);
  store.shapeBuilderToggle(overlap);
  assert.equal(store.shapeBuilderSubtract(overlap), true);
  assert.equal(store.shapeBuilderPending.peek().length, 0);
  assert.equal(editor.document.layers[0].shapes.length, 2, 'artwork untouched');
});

test('switching tools commits queued Shape Builder regions', () => {
  const editor = overlapContext();
  const overlap = faceWithArea(store.shapeBuilderRegions(), 2500);
  store.setActiveTool('shapeBuilder');
  store.shapeBuilderToggle(overlap);
  store.setActiveTool('select');
  assert.equal(store.activeTool.peek(), 'select');
  assert.equal(store.shapeBuilderPending.peek().length, 0);
  assert.equal(editor.document.layers[0].shapes.length, 1, 'the queued merge committed on tool switch');
});