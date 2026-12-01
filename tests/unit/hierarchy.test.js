import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectNodeIds,
  findNode,
  flattenNodes,
  groupNodes,
  isGroup,
  ungroupNode,
} from '../../src/core/hierarchy.js';
import { allShapes, createDocument, createRect, findShape, validateDocument } from '../../src/core/document.js';

const shape = (id) => ({ id, kind: 'rect', name: id, visible: true, geometry: {}, style: {} });

test('groups preserve sibling order and can be nested', () => {
  const original = [shape('a'), shape('b'), shape('c')];
  const first = groupNodes(original, ['a', 'b']);
  assert.ok(first.group);
  assert.deepEqual(first.nodes.map((node) => node.id), [first.group.id, 'c']);
  assert.deepEqual(first.group.children.map((node) => node.id), ['a', 'b']);

  const nested = groupNodes(first.nodes, [first.group.id, 'c']);
  assert.ok(isGroup(nested.group));
  assert.deepEqual(collectNodeIds(nested.nodes), [nested.group.id, first.group.id, 'a', 'b', 'c']);
  assert.equal(findNode(nested.nodes, 'b').node.id, 'b');
});

test('ungroup restores children at the original stacking position', () => {
  const nodes = [shape('bottom'), shape('a'), shape('b'), shape('top')];
  const grouped = groupNodes(nodes, ['a', 'b']);
  const result = ungroupNode(grouped.nodes, grouped.group.id);
  assert.deepEqual(result.nodes.map((node) => node.id), ['bottom', 'a', 'b', 'top']);
  assert.deepEqual(result.children.map((node) => node.id), ['a', 'b']);
});

test('flattening respects visibility and optional group entries', () => {
  const group = {
    id: 'g', kind: 'group', name: 'Group', visible: true,
    children: [shape('a'), { ...shape('hidden'), visible: false }],
  };
  assert.deepEqual(flattenNodes([group]).map((node) => node.id), ['a']);
  assert.deepEqual(flattenNodes([group], { includeGroups: true }).map((node) => node.id), ['g', 'a']);
  assert.deepEqual(flattenNodes([{ ...group, visible: false }]), []);
});

test('grouping rejects partial, duplicate and single-node selections without mutation', () => {
  const nodes = [shape('a'), shape('b')];
  assert.equal(groupNodes(nodes, ['missing', 'a']).group, null);
  assert.equal(groupNodes(nodes, ['a']).group, null);
  assert.deepEqual(nodes.map((node) => node.id), ['a', 'b']);
});


test('document model validates nested groups and resolves their descendants', () => {
  const document = createDocument();
  const first = createRect(0, 0, 20, 20);
  const second = createRect(30, 0, 20, 20);
  const group = { id: 'document-group', kind: 'group', name: 'Pair', visible: true, locked: false, children: [first, second] };
  document.layers[0].shapes.push(group);

  const validated = validateDocument(document);
  assert.equal(findShape(validated, first.id).shape.id, first.id);
  assert.equal(findShape(validated, first.id).parent.id, group.id);
  assert.deepEqual(allShapes(validated).map((node) => node.id), [first.id, second.id]);

  group.visible = false;
  assert.deepEqual(allShapes(document), []);
  assert.deepEqual(allShapes(validateDocument(document)), []);
});

test('document validation rejects duplicate IDs inside nested groups', () => {
  const document = createDocument();
  const duplicate = createRect(0, 0, 20, 20);
  document.layers[0].shapes.push({
    id: 'duplicate-group', kind: 'group', name: 'Invalid', visible: true, locked: false,
    children: [duplicate, { ...duplicate }],
  });
  assert.throws(() => validateDocument(document), /Duplicate document ID/);
});
