import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { rect, ellipse, resetFixtureSequence } from '../helpers/shapeFactory.js';
import { assertDocumentValid, assertShapeCount, assertUniqueDocumentIds } from '../helpers/documentAssertions.js';
import { shapeBounds } from '../../src/core/document.js';
import * as store from '../../src/store/editorStore.js';

const red = () => ({ fill: '#ff0000', stroke: null, strokeWidth: 2, opacity: 1 });

test('clipboard: copy + paste keeps the original, offsets the copy and is one undo step', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  const original = rect({ id: 'clip-original', x: 40, y: 60, width: 100, height: 80, style: red() });
  editor.addShape(original);
  const before = editor.snapshot();

  assert.equal(store.copySelected(), true);
  assert.match(store.statusText.peek(), /copied/i);
  assert.deepEqual(editor.snapshot(), before, 'Copy never mutates the document');

  assert.equal(store.pasteClipboard(), true);
  assertShapeCount(editor.document, 2);
  assertUniqueDocumentIds(editor.document);
  assert.equal(editor.selection.length, 1);
  const pasted = editor.selectedShapes[0];
  assert.notEqual(pasted.id, original.id);
  const originalBounds = shapeBounds(editor.document.layers[0].shapes[0]);
  const pastedBounds = shapeBounds(pasted);
  assert.equal(pastedBounds.x, originalBounds.x + 12);
  assert.equal(pastedBounds.y, originalBounds.y + 12);
  assert.equal(pastedBounds.width, originalBounds.width);
  assert.equal(pastedBounds.height, originalBounds.height);
  assert.deepEqual(pasted.style, original.style, 'Paste preserves appearance');

  editor.undo();
  assertShapeCount(editor.document, 1);
  editor.redo();
  assertShapeCount(editor.document, 2);
  assertDocumentValid(editor.document);
});

test('clipboard: cut removes the artwork in one step and paste restores a detached copy', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  const a = rect({ id: 'cut-a', x: 0, y: 0, width: 60, height: 60, style: red() });
  const b = ellipse({ id: 'cut-b', x: 100, y: 0, width: 60, height: 60, style: red() });
  editor.addShapes([a, b]);

  assert.equal(store.cutSelected(), true);
  assertShapeCount(editor.document, 0);
  assert.deepEqual(editor.selection, []);
  assert.match(store.statusText.peek(), /cut/i);
  assert.equal(store.canPaste.peek(), true);

  editor.undo();
  assertShapeCount(editor.document, 2, 'Cut is a single undo step');
  editor.redo();
  assertShapeCount(editor.document, 0);

  assert.equal(store.pasteClipboard(), true);
  assertShapeCount(editor.document, 2);
  assertUniqueDocumentIds(editor.document);
  editor.undo();
  assertShapeCount(editor.document, 0, 'Paste is a single undo step');
  editor.undo();
  assertShapeCount(editor.document, 2, 'Redo/undo stack still reaches the cut checkpoint');
  assertDocumentValid(editor.document);
});

test('clipboard: copying a group pastes a new nested group into the same layer', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  const a = rect({ id: 'grp-a', x: 0, y: 0, width: 40, height: 40, style: red() });
  const b = ellipse({ id: 'grp-b', x: 50, y: 0, width: 40, height: 40, style: red() });
  editor.addShapes([a, b]);
  editor.store.groupSelected('Clipboard group');
  const groupId = editor.selection[0];
  assert.equal(editor.document.layers[0].shapes.length, 1);

  assert.equal(store.copySelected(), true);
  assert.equal(store.pasteClipboard(), true);
  assertShapeCount(editor.document, 2);
  const pasted = editor.selectedShapes[0];
  assert.equal(pasted.kind, 'group');
  assert.notEqual(pasted.id, groupId);
  assert.equal(pasted.name, 'Clipboard group copy');
  assert.equal(pasted.children.length, 2);
  const childIds = pasted.children.map((child) => child.id);
  assert.equal(new Set(childIds).size, 2);
  assert.ok(!childIds.includes('grp-a') && !childIds.includes('grp-b'), 'nested ids are re-issued');
  assertUniqueDocumentIds(editor.document);
  assertDocumentValid(editor.document);

  editor.undo();
  assert.equal(editor.document.layers[0].shapes.length, 1);
  assert.equal(editor.document.layers[0].shapes[0].children.length, 2, 'the original group is untouched');
});

test('clipboard: pasting after the source is deleted falls back to the active layer', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  const shape = rect({ id: 'fallback-shape', x: 10, y: 10, width: 30, height: 30, style: red() });
  editor.addShape(shape);
  editor.store.select([shape.id]);
  store.copySelected();
  editor.store.deleteSelected();
  assertShapeCount(editor.document, 0);

  assert.equal(store.pasteClipboard(), true);
  assertShapeCount(editor.document, 1);
  assert.equal(editor.document.layers[0].shapes[0].geometry.x, 22);
  assertDocumentValid(editor.document);
});

test('clipboard: repeated pastes issue distinct ids without consuming the clipboard', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  editor.addShape(rect({ id: 'multi-shape', x: 0, y: 0, width: 20, height: 20, style: red() }));
  store.copySelected();
  assert.equal(store.pasteClipboard(), true);
  const firstPaste = editor.selection.slice();
  assert.equal(store.pasteClipboard(), true);
  const secondPaste = editor.selection.slice();
  assert.notDeepEqual(firstPaste, secondPaste);
  assertShapeCount(editor.document, 3);
  assertUniqueDocumentIds(editor.document);

  editor.undo();
  assertShapeCount(editor.document, 2);
  assert.equal(store.canPaste.peek(), true, 'undo does not clear the clipboard');
  assert.equal(store.pasteClipboard(), true);
  assertShapeCount(editor.document, 3);
  assertDocumentValid(editor.document);
});

test('clipboard: copy, cut and paste reject empty state without recording history', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  editor.addShape(rect({ id: 'empty-source', x: 0, y: 0, width: 20, height: 20, style: red() }));
  editor.clearSelection();

  assert.equal(store.copySelected(), false);
  assert.match(store.statusText.peek(), /nothing selected to copy/i);
  assert.equal(store.cutSelected(), false);
  assert.match(store.statusText.peek(), /nothing selected to cut/i);
  assertShapeCount(editor.document, 1, 'rejected cut keeps the artwork');

  assert.equal(store.pasteClipboard(), false);
  assert.match(store.statusText.peek(), /clipboard is empty/i);
  assertShapeCount(editor.document, 1);

  // Only the single creation step exists, so one undo empties the document.
  editor.undo();
  assertShapeCount(editor.document, 0);
});