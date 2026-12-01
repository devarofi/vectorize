/**
 * Hierarchical object-tree primitives.
 *
 * Groups are containers, not drawable shapes. They retain child order and
 * can be nested. These pure helpers deliberately avoid renderer/store state
 * so document mutations can be tested independently and recorded as one
 * history transaction by the editor store.
 */

import { nextId } from './id.js';

export function isGroup(node) {
  return node?.kind === 'group' && Array.isArray(node.children);
}

export function walkNodes(nodes, visit, parent = null, path = []) {
  for (let index = 0; index < (nodes || []).length; index += 1) {
    const node = nodes[index];
    const nextPath = [...path, index];
    visit(node, { parent, index, path: nextPath });
    if (isGroup(node)) walkNodes(node.children, visit, node, nextPath);
  }
}

export function findNode(nodes, id) {
  let found = null;
  walkNodes(nodes, (node, location) => {
    if (!found && node.id === id) found = { node, ...location };
  });
  return found;
}

export function flattenNodes(nodes, { includeGroups = false, visibleOnly = true } = {}) {
  const result = [];
  const visit = (items, ancestorsVisible = true) => {
    for (const node of items || []) {
      const visible = ancestorsVisible && node.visible !== false;
      if (visibleOnly && !visible) continue;
      if (isGroup(node)) {
        if (includeGroups) result.push(node);
        visit(node.children, visible);
      } else {
        result.push(node);
      }
    }
  };
  visit(nodes);
  return result;
}

export function groupNodes(nodes, ids, name = 'Group') {
  const selected = new Set(ids || []);
  if (selected.size < 2) return { nodes, group: null };
  const indexes = [];
  nodes.forEach((node, index) => { if (selected.has(node.id)) indexes.push(index); });
  if (indexes.length !== selected.size) return { nodes, group: null };
  const first = indexes[0];
  const children = nodes.filter((node) => selected.has(node.id));
  const group = {
    id: nextId('group'),
    kind: 'group',
    name: String(name || 'Group').slice(0, 80),
    visible: true,
    locked: false,
    children,
  };
  const next = nodes.filter((node) => !selected.has(node.id));
  next.splice(first, 0, group);
  return { nodes: next, group };
}

export function ungroupNode(nodes, groupId) {
  const index = nodes.findIndex((node) => node.id === groupId && isGroup(node));
  if (index < 0) return { nodes, children: null };
  const [group] = nodes.splice(index, 1);
  nodes.splice(index, 0, ...group.children);
  return { nodes, children: group.children };
}

export function mapNodeTree(nodes, mapper) {
  return (nodes || []).map((node) => {
    const mapped = isGroup(node)
      ? { ...node, children: mapNodeTree(node.children, mapper) }
      : node;
    return mapper(mapped) || mapped;
  });
}

export function collectNodeIds(nodes, ids = []) {
  walkNodes(nodes, (node) => ids.push(node.id));
  return ids;
}
