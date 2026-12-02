import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createText,
  estimateTextWidth,
  textBox,
  shapeBounds,
  translateShape,
  createDocument,
  validateDocument,
} from '../../src/core/document.js';
import { hitShape } from '../../src/core/hitTest.js';

test('createText produces a valid text shape with sane defaults', () => {
  const shape = createText({ x: 100, y: 200 }, { content: 'RABBIT LOGO' });
  assert.equal(shape.kind, 'text');
  assert.equal(shape.geometry.x, 100);
  assert.equal(shape.geometry.y, 200);
  assert.equal(shape.geometry.text, 'RABBIT LOGO');
  assert.equal(shape.geometry.anchor, 'start');
  assert.ok(shape.geometry.fontSize > 0);

  const doc = createDocument('Text doc');
  doc.layers[0].shapes.push(structuredClone ? structuredClone(shape) : shape);
  assert.doesNotThrow(() => validateDocument(doc));
});

test('text bounds honour anchor and measured width', () => {
  const base = createText({ x: 100, y: 200 }, { content: 'ABCD', fontSize: 20, measuredWidth: 60 });
  const start = textBox(base.geometry);
  assert.equal(start.x, 100);
  assert.equal(start.width, 60);

  const middle = { ...base.geometry, anchor: 'middle' };
  assert.equal(textBox(middle).x, 70, 'middle anchor shifts by half width');
  const end = { ...base.geometry, anchor: 'end' };
  assert.equal(textBox(end).x, 40, 'end anchor shifts by full width');

  assert.ok(estimateTextWidth('ABCDEFGH', 16) > estimateTextWidth('ABCD', 16), 'estimates grow with content');
  assert.deepEqual(shapeBounds({ kind: 'text', geometry: start === null ? {} : base.geometry }), textBox(base.geometry));
});

test('text translates and hit-tests as a box', () => {
  const shape = createText({ x: 100, y: 200 }, { content: 'CHEESE', fontSize: 20, measuredWidth: 80 });
  translateShape(shape, 25, -10);
  assert.equal(shape.geometry.x, 125);
  assert.equal(shape.geometry.y, 190);

  const box = textBox(shape.geometry);
  assert.equal(hitShape(shape, { x: box.x + 5, y: box.y + 5 }, 4), true);
  assert.equal(hitShape(shape, { x: box.x + box.width + 40, y: box.y + 5 }, 4), false);
});