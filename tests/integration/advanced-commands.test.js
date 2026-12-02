import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { rect, path as pathFixture } from '../helpers/shapeFactory.js';
import * as store from '../../src/store/editorStore.js';
import { shapeBounds, createRect, createPath } from '../../src/core/document.js';
import { pointInRings } from '../../src/core/booleans.js';

test('nine-point reference anchors rotate and reflect around the chosen pivot', () => {
  const editor = createEditorTestContext();
  const square = rect({ id: 'anchor-square', x: 0, y: 0, width: 100, height: 100 });
  editor.addShape(square);

  // Rotate 90° around the top-left corner: the square swings to its left.
  store.setTransformAnchor('top-left');
  store.rotateSelectedBy(90);
  let shape = editor.selectedShapes[0];
  const bounds = shapeBounds(shape);
  assert.ok(Math.abs(bounds.x + 100) < 1e-6, 'rotated square spans left of the pivot');
  assert.ok(Math.abs(bounds.y) < 1e-6, 'pivot corner stays fixed');
  store.undo();

  // Reflect around the top-left corner flips across that point.
  store.setTransformAnchor('top-left');
  store.reflectSelected('horizontal');
  shape = editor.selectedShapes[0];
  assert.ok(Math.abs(shapeBounds(shape).x + 100) < 1e-6);
  store.undo();

  store.setTransformAnchor('center');
});

test('numeric shear deforms the selection around the reference point', () => {
  const editor = createEditorTestContext();
  const square = rect({ id: 'shear-square', x: 0, y: 0, width: 100, height: 100 });
  editor.addShape(square);
  store.setTransformAnchor('top-left');
  assert.equal(store.setSelectedShear(45), true);
  const shape = editor.selectedShapes[0];
  const bounds = shapeBounds(shape);
  assert.ok(Math.abs(bounds.x) < 1e-6, 'pivot column stays fixed');
  assert.ok(Math.abs(bounds.width - 200) < 1e-6, '100 px height shears x by 100·tan(45°)');
  store.undo();
  assert.deepEqual(shapeBounds(editor.selectedShapes[0]), { x: 0, y: 0, width: 100, height: 100 });
  store.setTransformAnchor('center');
});

test('Transform Each scales and rotates around each object center and supports copy', () => {
  const editor = createEditorTestContext();
  const a = rect({ id: 'each-a', x: 0, y: 0, width: 20, height: 20 });
  const b = rect({ id: 'each-b', x: 100, y: 0, width: 20, height: 20 });
  editor.addShapes([a, b]);
  editor.store.select([a.id, b.id]);

  assert.equal(store.transformEach({ dx: 10, dy: 0, scale: 2 }), true);
  const [first, second] = editor.selectedShapes;
  assert.deepEqual(shapeBounds(first), { x: 0, y: -10, width: 40, height: 40 }, 'scaled around own center then moved');
  assert.deepEqual(shapeBounds(second), { x: 100, y: -10, width: 40, height: 40 });
  store.undo();

  // Copy mode inserts transformed duplicates and selects them.
  assert.equal(store.transformEach({ dx: 5, dy: 5 }, { copy: true }), true);
  assert.equal(editor.selection.length, 2);
  assert.equal(editor.document.layers[0].shapes.length, 4);

  // Transform Again repeats the recorded transform.
  store.select([a.id]);
  const before = shapeBounds(editor.selectedShapes[0]);
  assert.equal(store.transformAgain(), true);
  const after = shapeBounds(editor.selectedShapes[0]);
  assert.equal(after.x, before.x + 5);
  assert.equal(after.y, before.y + 5);
});

test('alignment targets cover selection bounds, key object and artboard', () => {
  const editor = createEditorTestContext();
  const a = rect({ id: 'align-a', x: 5, y: 0, width: 10, height: 10 });
  const b = rect({ id: 'align-b', x: 100, y: 50, width: 10, height: 10 });
  editor.addShapes([a, b]);
  editor.store.select([a.id, b.id]);

  store.setAlignTarget('selection');
  store.alignSelected('top');
  assert.equal(shapeBounds(editor.selectedShapes[0]).y, 0);
  assert.equal(shapeBounds(editor.selectedShapes[1]).y, 0);
  store.undo();

  // Key object: the last selected object stays put.
  store.setAlignTarget('keyObject');
  editor.store.select([a.id, b.id]);
  store.alignSelected('top');
  const [left, right] = editor.selectedShapes;
  assert.equal(shapeBounds(right).y, 50, 'key object does not move');
  assert.equal(shapeBounds(left).y, 50);
  store.undo();

  // Artboard: a single object can align against the document bounds.
  store.setAlignTarget('artboard');
  editor.store.select([a.id]);
  store.alignSelected('left');
  assert.equal(shapeBounds(editor.selectedShapes[0]).x, 0);
  store.undo();
  store.setAlignTarget('selection');
});

test('locked objects leave selection and cannot be reselected', () => {
  const editor = createEditorTestContext();
  const a = rect({ id: 'lock-a', x: 0, y: 0, width: 10, height: 10 });
  const b = rect({ id: 'lock-b', x: 40, y: 0, width: 10, height: 10 });
  editor.addShapes([a, b]);
  assert.equal(store.toggleShapeLock(b.id), true);
  assert.deepEqual(editor.selection, ['lock-a'], 'the locked object is removed from selection');

  editor.store.select([a.id, b.id]);
  assert.deepEqual(editor.selection, [a.id], 'locked objects cannot be selected');

  assert.equal(store.toggleShapeLock(b.id), true);
  editor.store.select([b.id]);
  assert.deepEqual(editor.selection, [b.id]);
});

test('isolation mode restricts selectable shapes and can be exited', () => {
  const editor = createEditorTestContext();
  const a = rect({ id: 'iso-a', x: 0, y: 0, width: 10, height: 10 });
  const b = rect({ id: 'iso-b', x: 40, y: 0, width: 10, height: 10 });
  editor.addShapes([a, b]);
  editor.store.select([a.id, b.id]);
  store.groupSelected();
  const groupId = editor.selection[0];
  const outside = rect({ id: 'iso-outside', x: 90, y: 0, width: 10, height: 10 });
  editor.addShape(outside);

  assert.equal(store.enterIsolation(groupId), true);
  const selectable = store.selectableShapes().map((shape) => shape.id).sort();
  assert.deepEqual(selectable, ['iso-a', 'iso-b']);
  const isoIds = store.isolationIdSet();
  assert.ok(isoIds.has(groupId) && isoIds.has('iso-a') && isoIds.has('iso-outside') === false);

  assert.equal(store.exitIsolation(), true);
  assert.equal(store.isolationIdSet(), null);
  assert.equal(store.selectableShapes().length, 3);
});

test('moveShapeTo reorders nodes and rejects group cycles', () => {
  const editor = createEditorTestContext();
  const a = rect({ id: 'move-a', x: 0, y: 0, width: 10, height: 10 });
  const b = rect({ id: 'move-b', x: 40, y: 0, width: 10, height: 10 });
  editor.addShapes([a, b]);
  assert.equal(store.moveShapeTo(a.id, null, 1), true);
  assert.deepEqual(editor.document.layers[0].shapes.map((node) => node.id), ['move-b', 'move-a']);
  store.undo();
  assert.deepEqual(editor.document.layers[0].shapes.map((node) => node.id), ['move-a', 'move-b']);

  // Moving a group into its own descendant is rejected without mutation.
  editor.store.select([a.id, b.id]);
  store.groupSelected();
  const groupId = editor.selection[0];
  const before = editor.snapshot();
  assert.equal(store.moveShapeTo(groupId, 'move-a', 0), false);
  assert.deepEqual(editor.document, before);
});

test('Pathfinder Unite/Minus Front/Intersect/Exclude build compound results', () => {
  const editor = createEditorTestContext();
  const back = rect({ id: 'pf-back', x: 0, y: 0, width: 40, height: 40 });
  const front = rect({ id: 'pf-front', x: 20, y: 10, width: 40, height: 20 });
  editor.addShapes([back, front]);

  editor.store.select([back.id, front.id]);
  assert.equal(store.pathfinderOp('unite'), true);
  let result = editor.selectedShapes[0];
  assert.equal(result.kind, 'compound');
  assert.equal(result.name, 'Unite');
  assert.equal(result.geometry.subpaths.length, 1);
  store.undo();

  editor.store.select([back.id, front.id]);
  assert.equal(store.pathfinderOp('minus-front'), true);
  result = editor.selectedShapes[0];
  assert.equal(result.geometry.subpaths.length, 1, 'the chip leaves one concave ring');
  store.undo();

  editor.store.select([back.id, front.id]);
  assert.equal(store.pathfinderOp('intersect'), true);
  result = editor.selectedShapes[0];
  const rings = result.geometry.subpaths.map((ring) => ring.points);
  assert.equal(pointInRings({ x: 30, y: 20 }, rings), true);
  assert.equal(pointInRings({ x: 5, y: 5 }, rings), false);
  store.undo();

  editor.store.select([back.id, front.id]);
  assert.equal(store.pathfinderOp('exclude'), true);
  result = editor.selectedShapes[0];
  assert.equal(result.geometry.subpaths.length, 2);
  store.undo();

  // Unsupported operands are rejected with a status message and no mutation.
  const openPath = createPath([{ x: 0, y: 0 }, { x: 10, y: 10 }], { closed: false });
  editor.addShape(openPath);
  editor.store.select([back.id, openPath.id]);
  const before = editor.snapshot();
  assert.equal(store.pathfinderOp('unite'), false);
  assert.match(store.statusText.peek(), /open paths/i);
  assert.deepEqual(editor.document, before);
});

test('compound path make and release round-trip geometry', () => {
  const editor = createEditorTestContext();
  const outer = rect({ id: 'cp-outer', x: 0, y: 0, width: 40, height: 40 });
  const inner = rect({ id: 'cp-inner', x: 10, y: 10, width: 20, height: 20 });
  editor.addShapes([outer, inner]);
  editor.store.select([outer.id, inner.id]);

  assert.equal(store.makeCompoundPath(), true);
  const compound = editor.selectedShapes[0];
  assert.equal(compound.kind, 'compound');
  assert.equal(compound.geometry.subpaths.length, 2);

  assert.equal(store.releaseCompoundPath(), true);
  assert.equal(editor.selection.length, 2);
  assert.ok(editor.selectedShapes.every((shape) => shape.kind === 'path'));
  store.undo();
  assert.equal(editor.document.layers[0].shapes[0].kind, 'compound');
});

test('clipping masks group with a topmost mask and release back to siblings', () => {
  const editor = createEditorTestContext();
  const art = rect({ id: 'clip-art', x: 0, y: 0, width: 40, height: 40 });
  const mask = rect({ id: 'clip-mask', x: 10, y: 10, width: 20, height: 20 });
  editor.addShapes([art, mask]);
  editor.store.select([art.id, mask.id]);

  assert.equal(store.makeClippingMask(), true);
  const group = editor.selectedShapes[0];
  assert.equal(group.kind, 'group');
  assert.equal(group.clip, true);
  assert.deepEqual(group.children.map((child) => child.id), ['clip-art', 'clip-mask'], 'topmost object is the mask');

  assert.equal(store.releaseClippingMask(), true);
  assert.deepEqual(editor.selection, ['clip-art', 'clip-mask']);
  assert.equal(editor.document.layers[0].shapes.length, 2);
});

test('lockSelected and unlockAll manage document locks in single history entries', () => {
  const editor = createEditorTestContext();
  const a = rect({ id: 'lock-a', x: 0, y: 0, width: 10, height: 10 });
  const b = rect({ id: 'lock-b', x: 20, y: 0, width: 10, height: 10 });
  editor.addShapes([a, b]);
  editor.store.select([a.id, b.id]);

  assert.equal(store.lockSelected(), true);
  assert.deepEqual(editor.selection, [], 'locking removes objects from the selection');
  assert.ok(editor.document.layers[0].shapes.every((shape) => shape.locked === true));

  store.undo();
  assert.ok(editor.document.layers[0].shapes.every((shape) => !shape.locked), 'one undo reverts both locks');

  store.unlockAll();
  assert.ok(editor.document.layers[0].shapes.every((shape) => !shape.locked));
});

test('isolateSelection enters isolation for the enclosing group only', () => {
  const editor = createEditorTestContext();
  const a = rect({ id: 'iso-a', x: 0, y: 0, width: 10, height: 10 });
  const b = rect({ id: 'iso-b', x: 20, y: 0, width: 10, height: 10 });
  editor.addShapes([a, b]);
  editor.store.select([a.id, b.id]);
  store.groupSelected();
  const groupId = editor.selectedShapes[0].id;

  editor.store.select(['iso-a']);
  assert.equal(store.isolateSelection(), true);
  assert.equal(store.isolationId.peek(), groupId);
  const inside = store.isolationIdSet();
  assert.ok(inside.has('iso-a') && inside.has('iso-b') && inside.has(groupId));

  assert.equal(store.exitIsolation(), true);
  assert.equal(store.isolationId.peek(), null);

  // Selecting an ungrouped object cannot isolate.
  const loose = rect({ id: 'iso-loose', x: 60, y: 0, width: 5, height: 5 });
  editor.addShape(loose);
  editor.store.select(['iso-loose']);
  assert.equal(store.isolateSelection(), false);
});
