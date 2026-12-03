import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { createPath, createLine } from '../../src/core/document.js';
import { assertDocumentValid, assertShapeCount } from '../helpers/documentAssertions.js';

const shape = (id, points, closed = false) => {
  const s = createPath(points, { closed });
  s.id = id;
  return s;
};

test('Join (Ctrl+J): two open paths merge into one, one path closes itself', () => {
  const editor = createEditorTestContext();
  editor.addShapes([
    shape('j-a', [{ x: 0, y: 0 }, { x: 10, y: 0 }]),
    shape('j-b', [{ x: 10, y: 0 }, { x: 10, y: 10 }]),
    shape('j-c', [{ x: 50, y: 50 }, { x: 60, y: 50 }]),
  ]);
  editor.store.select(['j-a', 'j-b']);
  assert.equal(editor.store.joinSelectedPaths(), true);
  assertShapeCount(editor.document, 2);
  const merged = editor.document.layers[0].shapes[0];
  assert.equal(merged.kind, 'path');
  assert.equal(!merged.geometry.closed, true);
  assert.equal(merged.geometry.points.length, 3);
  assert.equal(editor.selection[0], merged.id, 'the merged path is selected');

  // Single open path: Join closes it.
  editor.store.select([merged.id]);
  assert.equal(editor.store.joinSelectedPaths(), true);
  assert.equal(editor.document.layers[0].shapes[0].geometry.closed, true);
  assertDocumentValid(editor.document);
});

test('Offset Path adds a parallel copy and selects it', () => {
  const editor = createEditorTestContext();
  const square = shape('off-square', [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], true);
  square.geometry.closed = true;
  editor.addShape(square);
  editor.store.select([square.id]);
  assert.equal(editor.store.offsetSelectedPathBy(10), true);
  assertShapeCount(editor.document, 2);
  const offset = editor.document.layers[0].shapes[1];
  assert.equal(offset.name, 'Offset 10px');
  assert.equal(offset.geometry.closed, true);
  const xs = offset.geometry.points.map((p) => p.x);
  assert.ok(Math.min(...xs) < 0, 'outer offset escapes the source box');
  assert.equal(editor.selection[0], offset.id);
  assertDocumentValid(editor.document);
  assert.equal(editor.store.offsetSelectedPathBy(0), false, 'zero distance refused');
});

test('Outline Stroke replaces a stroked line with a filled outline shape', () => {
  const editor = createEditorTestContext();
  const line = createLine({ x: 0, y: 0 }, { x: 100, y: 0 }, { fill: null, stroke: '#222222', strokeWidth: 8 });
  line.id = 'os-line';
  editor.addShape(line);
  editor.store.select([line.id]);
  assert.equal(editor.store.outlineSelectedStroke(), true);
  assertShapeCount(editor.document, 1);
  const outline = editor.document.layers[0].shapes[0];
  assert.equal(outline.kind, 'path');
  assert.equal(outline.geometry.closed, true);
  assert.equal(outline.style.fill, '#222222', 'fill comes from the old stroke');
  assert.equal(outline.style.stroke, null);
  const ys = outline.geometry.points.map((p) => p.y);
  assert.equal(Math.max(...ys) - Math.min(...ys), 8, 'outline keeps the stroke width');
  assertDocumentValid(editor.document);
});