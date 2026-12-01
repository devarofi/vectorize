import assert from 'node:assert/strict';
import {
  allShapes,
  findShape,
  validateDocument,
} from '../../src/core/document.js';

export function assertDocumentValid(document) {
  assert.doesNotThrow(() => validateDocument(document));
  return document;
}

export function assertShapeCount(document, expected, { visibleOnly = false } = {}) {
  const count = visibleOnly
    ? allShapes(document).length
    : document.layers.reduce((total, layer) => total + layer.shapes.length, 0);
  assert.equal(count, expected, 'Unexpected document shape count');
}

export function assertShapeExists(document, id) {
  const found = findShape(document, id);
  assert.ok(found, `Expected shape "${id}" to exist`);
  return found.shape;
}

export function assertShapeMissing(document, id) {
  assert.equal(findShape(document, id), null, `Expected shape "${id}" to be absent`);
}

export function assertUniqueDocumentIds(document) {
  const ids = [];
  for (const layer of document.layers) {
    ids.push(layer.id);
    const collect = (nodes) => nodes.forEach((node) => { ids.push(node.id); if (node.kind === 'group') collect(node.children); });
    collect(layer.shapes);
  }
  assert.equal(new Set(ids).size, ids.length, 'Document contains duplicate layer/shape IDs');
}
