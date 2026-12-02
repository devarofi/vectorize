import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { createText, shapeBounds } from '../../src/core/document.js';
import { assertDocumentValid, assertShapeCount } from '../helpers/documentAssertions.js';

test('text editing: create, retarget content and typography, respect undo', () => {
  const editor = createEditorTestContext();
  const title = createText({ x: 200, y: 300 }, { content: 'RABBIT LOGO', fontSize: 64, fontWeight: 700, measuredWidth: 380 });
  editor.addShape(title);
  assertShapeCount(editor.document, 1);
  editor.store.select([title.id]);

  editor.store.updateTextGeometry({ text: 'VECTOR LOGO', measuredWidth: 420 });
  let shape = editor.document.layers[0].shapes[0];
  assert.equal(shape.geometry.text, 'VECTOR LOGO');
  assert.equal(shape.geometry.measuredWidth, 420, 'measured width tracks content changes');
  assert.ok(shapeBounds(shape).width >= 420);

  editor.store.updateTextGeometry({ fontSize: 120, anchor: 'middle', letterSpacing: 3, fontWeight: 900, fontFamily: 'Impact, sans-serif' });
  shape = editor.document.layers[0].shapes[0];
  assert.equal(shape.geometry.fontSize, 120);
  assert.equal(shape.geometry.anchor, 'middle');
  assert.equal(shape.geometry.letterSpacing, 3);
  assert.equal(shape.geometry.fontWeight, 900);
  assert.equal(shape.geometry.fontFamily, 'Impact, sans-serif');

  const middleBox = shapeBounds(shape);
  assert.equal(middleBox.x, 200 - 210, 'centered anchor boxes around the insertion point');

  editor.store.undo();
  shape = editor.document.layers[0].shapes[0];
  assert.equal(shape.geometry.text, 'VECTOR LOGO', 'undo restores the typography batch as one entry');
  assert.equal(shape.geometry.fontSize, 64);

  editor.store.undo();
  shape = editor.document.layers[0].shapes[0];
  assert.equal(shape.geometry.text, 'RABBIT LOGO');
  assertDocumentValid(editor.document);
});

test('text moves with the selection like any other shape', () => {
  const editor = createEditorTestContext();
  const slogan = createText({ x: 100, y: 100 }, { content: 'Your Slogan Here', measuredWidth: 160 });
  editor.addShape(slogan);
  editor.store.select([slogan.id]);
  editor.store.nudgeSelected(30, -12);
  const shape = editor.document.layers[0].shapes[0];
  assert.equal(shape.geometry.x, 130);
  assert.equal(shape.geometry.y, 88);
  assertDocumentValid(editor.document);
});