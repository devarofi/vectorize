import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from './helpers/editorTestContext.js';
import { createBasicShapeFixture } from './fixtures/basic-shapes.js';
import {
  assertDocumentValid,
  assertShapeCount,
  assertShapeExists,
  assertUniqueDocumentIds,
} from './helpers/documentAssertions.js';
import { assertShapeBounds } from './helpers/geometryAssertions.js';
import { assertSvgMarkup, assertSvgElementCount } from './helpers/svgAssertions.js';

test('testing foundation: fixtures create valid, measurable document objects', () => {
  const editor = createEditorTestContext();
  const fixture = createBasicShapeFixture();

  editor.addShapes([
    fixture.rectangle,
    fixture.circle,
    fixture.diagonal,
    fixture.triangle,
  ]);

  assertDocumentValid(editor.document);
  assertUniqueDocumentIds(editor.document);
  assertShapeCount(editor.document, 4);
  assertShapeExists(editor.document, 'fixture-rectangle');
  assertShapeBounds(fixture.rectangle, { x: 10, y: 20, width: 120, height: 80 });
  assert.equal(editor.selectedShapes.length, 4);
});

test('testing foundation: create → fill/stroke → transform → undo/redo scenario', () => {
  const editor = createEditorTestContext();
  const rectangle = createBasicShapeFixture().rectangle;

  editor.addShape(rectangle);
  editor.store.patchSelectedStyle({
    fill: '#ff0000',
    stroke: '#111111',
    strokeWidth: 4,
    opacity: 0.75,
  });

  editor.store.setSelectionBounds({ x: 30, y: 40, width: 240, height: 160 });

  let shape = assertShapeExists(editor.document, rectangle.id);
  assertShapeBounds(shape, { x: 30, y: 40, width: 240, height: 160 });
  assert.equal(shape.style.fill, '#ff0000');
  assert.equal(shape.style.stroke, '#111111');
  assert.equal(shape.style.strokeWidth, 4);
  assert.equal(shape.style.opacity, 0.75);
  assertDocumentValid(editor.document);

  editor.undo();
  shape = assertShapeExists(editor.document, rectangle.id);
  assertShapeBounds(shape, { x: 10, y: 20, width: 120, height: 80 });
  assert.equal(shape.style.fill, '#ff0000');

  editor.redo();
  shape = assertShapeExists(editor.document, rectangle.id);
  assertShapeBounds(shape, { x: 30, y: 40, width: 240, height: 160 });
  assert.equal(shape.style.fill, '#ff0000');
});

test('testing foundation: every test context starts with a fresh document and history', () => {
  const first = createEditorTestContext();
  first.addShape(createBasicShapeFixture().rectangle);
  assertShapeCount(first.document, 1);

  const second = createEditorTestContext();
  assertShapeCount(second.document, 0);
  assert.equal(second.selection.length, 0);
  assert.equal(second.store.history.canUndo, false);
});

test('SVG assertion helpers reject unsafe or malformed markup', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="10" height="10"/></svg>';
  assertSvgMarkup(svg);
  assertSvgElementCount(svg, 'rect', 1);
  assert.throws(() => assertSvgMarkup('<svg><script>alert(1)</script></svg>'));
  assert.throws(() => assertSvgMarkup('<svg><rect onclick="alert(1)"/></svg>'));
});
