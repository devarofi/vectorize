import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { path, resetFixtureSequence } from '../helpers/shapeFactory.js';
import { assertDocumentValid, assertShapeCount } from '../helpers/documentAssertions.js';

test('live corner lever: setPathAnchorRadius rounds one corner in one undoable step', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  const shape = path({
    id: 'corner-shape',
    points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }],
    closed: true,
  });
  editor.addShape(shape);
  editor.store.select([shape.id]);

  assert.equal(editor.store.setPathAnchorRadius('corner-shape', 1, 20), true);
  let current = editor.document.layers[0].shapes[0];
  assert.equal(current.geometry.points.length, 5, 'corner became two anchors');
  assertDocumentValid(editor.document);
  assertShapeCount(editor.document, 1);

  editor.store.undo();
  current = editor.document.layers[0].shapes[0];
  assert.equal(current.geometry.points.length, 4, 'undo restores the sharp corner');
  assert.equal(current.geometry.points[1].outHandle, undefined);
  assertDocumentValid(editor.document);
});

test('live corner lever refuses degenerate requests', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  const shape = path({
    id: 'corner-shape-2',
    points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }],
    closed: true,
  });
  editor.addShape(shape);
  assert.equal(editor.store.setPathAnchorRadius('corner-shape-2', 1, 0), false, 'zero radius is refused');
  assert.equal(editor.store.setPathAnchorRadius('missing', 1, 10), false, 'unknown shape is refused');
  assertDocumentValid(editor.document);
});