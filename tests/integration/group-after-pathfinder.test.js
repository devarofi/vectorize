import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { rect, ellipse, resetFixtureSequence } from '../helpers/shapeFactory.js';
import { assertDocumentValid, assertShapeCount, assertUniqueDocumentIds } from '../helpers/documentAssertions.js';

test('silhouette workflow: unite → group with detail slivers → move as one → ungroup back', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  editor.addShapes([
    ellipse({ id: 'sil-body', x: 0, y: 0, width: 300, height: 300 }),
    ellipse({ id: 'sil-head', x: 200, y: -150, width: 180, height: 180 }),
    ellipse({ id: 'sil-ear', x: 250, y: -320, width: 60, height: 220 }),
  ]);
  editor.store.pathfinderOp('unite');
  assertShapeCount(editor.document, 1);
  const compoundId = editor.document.layers[0].shapes[0].id;
  assert.equal(editor.document.layers[0].shapes[0].kind, 'compound');

  editor.addShapes([
    rect({ id: 'sil-sliver1', x: 120, y: 200, width: 8, height: 90 }),
    rect({ id: 'sil-sliver2', x: 40, y: 220, width: 8, height: 70 }),
  ]);
  editor.store.select([compoundId, 'sil-sliver1', 'sil-sliver2']);
  assert.equal(editor.store.groupSelected('Silhouette'), true);
  assert.equal(editor.selection.length, 1, 'selection becomes the whole group');

  const group = editor.document.layers[0].shapes.find((shape) => shape.kind === 'group');
  assert.ok(group, 'group node created after pathfinder');
  assert.equal(group.children.length, 3);
  assert.equal(group.children[0].kind, 'compound', 'compound survives one level inside the group');

  editor.store.nudgeSelected(50, 25);
  const moved = editor.document.layers[0].shapes.find((shape) => shape.kind === 'group');
  assert.equal(moved.children[0].kind, 'compound', 'silhouette moves as one unit');

  assert.equal(editor.store.ungroupSelected(), true, 'ungroup works after pathfinder');
  assertShapeCount(editor.document, 3);
  const flat = editor.document.layers[0].shapes;
  assert.equal(flat[0].kind, 'compound', 'compound restored below the slivers');
  assert.equal(flat[1].id, 'sil-sliver1');
  assert.equal(flat[2].id, 'sil-sliver2');
  assert.equal(editor.selection.length, 3, 'every piece is selected and independently selectable again');
  assertDocumentValid(editor.document);
  assertUniqueDocumentIds(editor.document);
});

test('pathfinder runs on members inside a group and the group can be ungrouped afterwards', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  editor.addShapes([
    ellipse({ id: 'grp-body', x: 0, y: 0, width: 300, height: 300 }),
    ellipse({ id: 'grp-head', x: 200, y: -150, width: 180, height: 180 }),
    rect({ id: 'grp-holder', x: 500, y: 500, width: 10, height: 10 }),
  ]);
  editor.store.select(['grp-body', 'grp-head']);
  editor.store.groupSelected('Silhouette');
  const groupId = editor.selection[0];

  editor.store.select(['grp-body', 'grp-head']);
  assert.equal(editor.store.pathfinderOp('minus-front'), true, 'boolean operands resolved inside the group');
  const group = editor.document.layers[0].shapes.find((shape) => shape.id === groupId);
  assert.equal(group.children.length, 1);
  assert.equal(group.children[0].kind, 'compound', 'compound produced inside the group');
  assert.ok(editor.document.layers[0].shapes.some((shape) => shape.id === 'grp-holder'), 'sibling outside untouched');

  editor.store.select([groupId]);
  assert.equal(editor.store.ungroupSelected(), true);
  assert.ok(editor.document.layers[0].shapes.some((shape) => shape.kind === 'compound'), 'compound selectable at top level');
  assertDocumentValid(editor.document);
});

test('boolean operands spanning a group boundary are rejected safely', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  editor.addShapes([
    ellipse({ id: 'xb-in', x: 0, y: 0, width: 200, height: 200 }),
    ellipse({ id: 'xb-in2', x: 100, y: 0, width: 200, height: 200 }),
    ellipse({ id: 'xb-out', x: 400, y: 0, width: 200, height: 200 }),
  ]);
  editor.store.select(['xb-in', 'xb-in2']);
  editor.store.groupSelected('Pair');
  editor.store.select(['xb-in', 'xb-out']);
  assert.equal(editor.store.pathfinderOp('unite'), false, 'cross-parent operands refused');
  assertShapeCount(editor.document, 2);
  const group = editor.document.layers[0].shapes.find((shape) => shape.kind === 'group');
  assert.equal(group.children.length, 2, 'group content untouched after the refusal');
  assertDocumentValid(editor.document);
});

test('locking a selected group locks the group node and unlockAll releases it', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  editor.addShapes([
    ellipse({ id: 'lock-body', x: 0, y: 0, width: 300, height: 300 }),
    ellipse({ id: 'lock-head', x: 200, y: -150, width: 180, height: 180 }),
  ]);
  assert.equal(editor.store.groupSelected('Locked logo'), true);
  const groupId = editor.selection[0];
  assert.equal(editor.store.lockSelected(), true);
  assert.equal(editor.selection.length, 0, 'locking clears the selection');

  const group = editor.document.layers[0].shapes.find((shape) => shape.id === groupId);
  assert.equal(group.locked, true, 'group node itself is marked locked');
  assert.ok(group.children.every((child) => child.locked !== true), 'children stay unlocked individually');
  assert.equal(editor.store.isNodeLocked(groupId), true);
  assert.equal(editor.store.isNodeLocked(group.children[0].id), true, 'children inherit the lock');
  editor.store.selectAll();
  assert.equal(editor.selection.length, 0, 'select all skips a locked group');

  editor.store.unlockAll();
  const unlocked = editor.document.layers[0].shapes.find((shape) => shape.id === groupId);
  assert.equal(unlocked.locked, false);
  assert.equal(editor.store.isNodeLocked(unlocked.children[0].id), false);
  editor.store.selectAll();
  assert.equal(editor.selection.length, 2, 'group content is selectable again');

  editor.store.clearSelection();
  assert.equal(editor.store.ungroupSelected(), false, 'ungroup needs the group to be selected');
  editor.store.select([groupId]);
  assert.equal(editor.store.ungroupSelected(), true);
  assertShapeCount(editor.document, 2);
  assertDocumentValid(editor.document);
});
