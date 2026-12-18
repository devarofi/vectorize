/** Reusable symbol definitions and editable placed instances. */
import { nextId } from './id.js';
import { boundsOfNodes, centerOf } from './shapeMap.js';
import { translateShape } from './document.js';

export function createSymbolDefinition(nodes, name = 'Symbol') {
  if (!Array.isArray(nodes) || !nodes.length) throw new TypeError('A symbol needs at least one selected object');
  return { id: nextId('symbol-definition'), name: String(name || 'Symbol').trim().slice(0, 64) || 'Symbol', children: structuredClone(nodes) };
}

export function instantiateSymbol(definition, at) {
  if (!definition || !Array.isArray(definition.children) || !definition.children.length) throw new TypeError('Invalid symbol definition');
  const children = structuredClone(definition.children);
  const assignIds = (node) => { node.id = nextId(node.kind || 'object'); if (node.kind === 'group') (node.children || []).forEach(assignIds); };
  children.forEach(assignIds);
  const bounds = boundsOfNodes(children);
  const center = bounds ? centerOf(bounds) : at;
  children.forEach((child) => translateShape(child, at.x - center.x, at.y - center.y));
  return { id: nextId('group'), kind: 'group', name: definition.name || 'Symbol', visible: true, locked: false, symbolInstance: true, symbolDefinitionId: definition.id, children };
}

export function validateSymbolLibrary(value) {
  return Array.isArray(value) && value.length <= 100 && value.every((item) => item && typeof item.id === 'string' && typeof item.name === 'string' && Array.isArray(item.children) && item.children.length > 0);
}