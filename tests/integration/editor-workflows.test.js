import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { rect, ellipse, line, path, resetFixtureSequence } from '../helpers/shapeFactory.js';
import {
  assertDocumentValid,
  assertShapeCount,
  assertShapeExists,
  assertShapeMissing,
  assertUniqueDocumentIds,
} from '../helpers/documentAssertions.js';
import { assertBounds } from '../helpers/geometryAssertions.js';

test('workflow: create primitives on active layer, style them, and preserve document validity', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  editor.addShapes([
    rect({ id: 'workflow-rect', x: 10, y: 20, width: 100, height: 80 }),
    ellipse({ id: 'workflow-ellipse', x: 140, y: 20, width: 80, height: 80 }),
    line({ id: 'workflow-line', start: { x: 10, y: 130 }, end: { x: 220, y: 130 } }),
    path({ id: 'workflow-path', points: [{ x: 20, y: 160 }, { x: 80, y: 190 }, { x: 140, y: 160 }] }),
  ]);
  assertShapeCount(editor.document, 4);
  assertDocumentValid(editor.document);
  assertUniqueDocumentIds(editor.document);
  assert.deepEqual(editor.selection, ['workflow-rect', 'workflow-ellipse', 'workflow-line', 'workflow-path']);

  editor.store.patchSelectedStyle({ fill: '#ff0000', stroke: '#112233', opacity: 0.75 });
  for (const shape of editor.selectedShapes) {
    assert.equal(shape.style.fill, '#ff0000');
    assert.equal(shape.style.stroke, '#112233');
    assert.equal(shape.style.opacity, 0.75);
  }
});

test('workflow: duplicate, align, distribute and arrange keep geometry and selection coherent', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  const a = rect({ id: 'workflow-a', x: 0, y: 0, width: 20, height: 20 });
  const b = rect({ id: 'workflow-b', x: 60, y: 40, width: 20, height: 20 });
  const c = rect({ id: 'workflow-c', x: 140, y: 80, width: 20, height: 20 });
  editor.addShapes([a, b, c]);
  editor.store.select([a.id, b.id, c.id]);

  editor.store.alignSelected('top');
  assert.deepEqual(editor.selectedShapes.map((shape) => shape.geometry.y), [0, 0, 0]);

  editor.store.distributeSelected('x');
  const positions = editor.selectedShapes.map((shape) => shape.geometry.x).sort((x, y) => x - y);
  assert.deepEqual(positions, [0, 70, 140]);

  const originalIds = editor.selection;
  editor.store.duplicateSelected();
  assert.equal(editor.selection.length, 3);
  assert.equal(new Set(editor.selection).size, 3);
  assertShapeCount(editor.document, 6);
  assert.ok(editor.selection.every((id) => !originalIds.includes(id)));
  assertUniqueDocumentIds(editor.document);

  editor.store.arrangeSelected('front');
  const order = editor.document.layers[0].shapes.map((shape) => shape.id);
  assert.deepEqual(order.slice(-3), editor.selection);
});

test('workflow: appearance, transform, undo and redo restore exact document snapshots', () => {
  const editor = createEditorTestContext();
  const shape = rect({ id: 'history-shape', x: 10, y: 20, width: 40, height: 30 });
  editor.addShape(shape);
  const initial = editor.snapshot();

  editor.store.patchSelectedStyle({ fill: '#00aa88', stroke: '#111111', strokeWidth: 5, opacity: 0.4 });
  editor.store.setSelectionBounds({ x: 30, y: 40, width: 80, height: 60 });
  const final = editor.snapshot();

  // Undo transform: appearance remains, geometry returns to its prior bounds.
  editor.undo();
  assert.deepEqual(editor.document.layers[0].shapes[0].geometry, {
    x: 10, y: 20, width: 40, height: 30,
  });
  assert.deepEqual(editor.document.layers[0].shapes[0].style, {
    fill: '#00aa88',
    stroke: '#111111',
    strokeWidth: 5,
    opacity: 0.4,
  });

  // Undo appearance, then redo each command in the original order.
  editor.undo();
  assert.deepEqual(editor.document, initial);
  editor.redo();
  assert.deepEqual(editor.document.layers[0].shapes[0].style, {
    fill: '#00aa88',
    stroke: '#111111',
    strokeWidth: 5,
    opacity: 0.4,
  });
  editor.redo();
  assert.deepEqual(editor.document, final);
});

test('workflow: hide a layer, select all visible artwork, and restore the layer', () => {
  const editor = createEditorTestContext();
  const baseLayer = editor.store.activeLayerId.peek();
  const background = rect({ id: 'background-shape', x: 0, y: 0, width: 300, height: 200 });
  editor.addShape(background, baseLayer);

  editor.store.addLayer('Foreground');
  const foregroundLayer = editor.store.activeLayerId.peek();
  const foreground = ellipse({ id: 'foreground-shape', x: 40, y: 40, width: 60, height: 60 });
  editor.addShape(foreground, foregroundLayer);
  editor.store.toggleLayerVisible(foregroundLayer);
  // Hiding a layer removes only objects belonging to that layer from selection.
  assert.deepEqual(editor.selection, ['background-shape']);
  editor.store.selectAll();
  assert.deepEqual(editor.selection, ['background-shape']);
  assertShapeCount(editor.document, 2);
  assertShapeCount(editor.document, 1, { visibleOnly: true });

  editor.store.toggleLayerVisible(foregroundLayer);
  editor.store.selectAll();
  assert.deepEqual(new Set(editor.selection), new Set(['background-shape', 'foreground-shape']));
});

test('workflow: smooth a selected open path while preserving endpoints and history', () => {
  const editor = createEditorTestContext();
  const curve = path({
    id: 'smooth-path',
    points: [{ x: 0, y: 0 }, { x: 50, y: 100 }, { x: 100, y: 0 }],
  });
  editor.addShape(curve);
  const before = structuredClone(editor.selectedShapes[0].geometry.points);

  editor.store.smoothSelectedPaths();
  const smoothed = editor.selectedShapes[0].geometry.points;
  assert.equal(smoothed.length, 6);
  assert.deepEqual(smoothed[0], before[0]);
  assert.deepEqual(smoothed.at(-1), before.at(-1));

  editor.undo();
  assert.deepEqual(editor.selectedShapes[0].geometry.points, before);
  editor.redo();
  assert.equal(editor.selectedShapes[0].geometry.points.length, 6);
});

test('workflow: set selection bounds scales multiple primitive types consistently', () => {
  const editor = createEditorTestContext();
  const rectangle = rect({ id: 'bounds-rect', x: 0, y: 0, width: 20, height: 20 });
  const circle = ellipse({ id: 'bounds-ellipse', x: 40, y: 10, width: 20, height: 20 });
  editor.addShapes([rectangle, circle]);
  editor.store.select([rectangle.id, circle.id]);
  editor.store.setSelectionBounds({ x: 10, y: 20, width: 120, height: 60 });

  assertBounds(
    { x: editor.selectedShapes[0].geometry.x, y: editor.selectedShapes[0].geometry.y,
      width: editor.selectedShapes[0].geometry.width, height: editor.selectedShapes[0].geometry.height },
    { x: 10, y: 20, width: 40, height: 40 },
  );
  assertBounds(
    { x: editor.selectedShapes[1].geometry.cx - editor.selectedShapes[1].geometry.rx,
      y: editor.selectedShapes[1].geometry.cy - editor.selectedShapes[1].geometry.ry,
      width: editor.selectedShapes[1].geometry.rx * 2, height: editor.selectedShapes[1].geometry.ry * 2 },
    { x: 90, y: 40, width: 40, height: 40 },
  );
});

test('workflow: deleting selection is undoable and restores original identities', () => {
  const editor = createEditorTestContext();
  const first = rect({ id: 'delete-first' });
  const second = rect({ id: 'delete-second', x: 150 });
  editor.addShapes([first, second]);
  editor.store.select([first.id, second.id]);
  editor.store.deleteSelected();

  assertShapeCount(editor.document, 0);
  assertShapeMissing(editor.document, first.id);
  assertShapeMissing(editor.document, second.id);
  editor.undo();
  assertShapeExists(editor.document, first.id);
  assertShapeExists(editor.document, second.id);
  editor.redo();
  assertShapeCount(editor.document, 0);
});
