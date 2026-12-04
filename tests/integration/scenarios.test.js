import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { rect, ellipse, path, resetFixtureSequence } from '../helpers/shapeFactory.js';
import { assertDocumentValid, assertShapeCount, assertUniqueDocumentIds } from '../helpers/documentAssertions.js';
import { assertSvgElementCount, assertSvgMarkup } from '../helpers/svgAssertions.js';
import { exportSvg } from '../../src/core/svgExport.js';
import { shapeBounds } from '../../src/core/document.js';

const flat = (overrides = {}) => ({ fill: null, stroke: '#111827', strokeWidth: 2, opacity: 1, ...overrides });

function ringArea(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function ringContains(points, point) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const a = points[i];
    const b = points[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function compoundArea(shape) {
  // Even-odd fill: a ring nested inside an odd number of other rings is a hole,
  // regardless of the winding direction the operation happened to produce.
  const rings = (shape.geometry.subpaths || []).map((ring) => ({ area: ringArea(ring.points), points: ring.points }));
  const total = rings.reduce((sum, ring) => {
    const depth = rings.filter((other) => other !== ring && ringContains(other.points, ring.points[0])).length;
    return sum + (depth % 2 === 0 ? ring.area : -ring.area);
  }, 0);
  return Math.abs(total);
}

function idsIn(markup) {
  return [...markup.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
}

test('scenario: app icon combines a rounded backdrop, a Boolean coin and a spark, then exports', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  const bg = rect({ id: 'icon-bg', x: 56, y: 56, width: 400, height: 400, rx: 88, style: flat({ fill: '#0f172a', stroke: null, strokeWidth: 0 }) });
  const coin = ellipse({ id: 'icon-coin', x: 156, y: 156, width: 200, height: 200, style: flat({ fill: '#fbbf24', stroke: null, strokeWidth: 0 }) });
  const notch = ellipse({ id: 'icon-notch', x: 236, y: 186, width: 80, height: 80, style: flat({ fill: '#fbbf24', stroke: null, strokeWidth: 0 }) });
  editor.addShapes([bg, coin, notch]);

  editor.select([coin.id, notch.id]);
  assert.equal(editor.store.pathfinderOp('minus-front'), true);
  assertShapeCount(editor.document, 2, 'coin and notch merge into one compound');
  const coinShape = editor.selectedShapes[0];
  assert.equal(coinShape.kind, 'compound');
  assert.equal(coinShape.geometry.subpaths.length, 2);
  const expectedArea = Math.PI * (100 * 100 - 40 * 40);
  const area = compoundArea(coinShape);
  assert.ok(Math.abs(area - expectedArea) < expectedArea * 0.01, `coin area ${area} should be ~${expectedArea}`);

  const spark = path({
    id: 'icon-spark',
    points: [
      { x: 384, y: 120 }, { x: 406, y: 176 }, { x: 462, y: 198 }, { x: 406, y: 220 },
      { x: 384, y: 276 }, { x: 362, y: 220 }, { x: 306, y: 198 }, { x: 362, y: 176 },
    ],
    closed: true,
    style: flat({ fill: '#f8fafc', stroke: null, strokeWidth: 0 }),
  });
  editor.addShape(spark);
  editor.store.renameShape(spark.id, 'Spark');

  editor.select([bg.id, coinShape.id, spark.id]);
  assert.equal(editor.store.groupSelected('App icon'), true);
  assertShapeCount(editor.document, 1);
  assert.equal(editor.document.layers[0].shapes[0].name, 'App icon');
  assert.equal(editor.document.layers[0].shapes[0].children.length, 3);
  assertDocumentValid(editor.document);
  assertUniqueDocumentIds(editor.document);

  const markup = exportSvg(editor.document);
  assertSvgMarkup(markup);
  assert.match(markup, /<g id="[^"]+" aria-label="App icon">/);
  assert.match(markup, /<rect x="56" y="56" width="400" height="400" rx="88" ry="0"/);
  assert.match(markup, /fill="#0f172a"/);
  assert.match(markup, /fill="#fbbf24"/);
  assert.match(markup, /fill="#f8fafc"/);
  assert.match(markup, /fill-rule="evenodd"/, 'the coin hole uses even-odd fill');
  assertSvgElementCount(markup, 'path', 2);
  assertSvgElementCount(markup, 'g', 1);
  assert.equal(exportSvg(editor.document), markup, 'export is deterministic');

  editor.undo();
  assertShapeCount(editor.document, 3, 'ungrouping is one undo step');
});

test('scenario: logo lockup duplicates a mark, aligns the copies and exports both groups', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  const dot = ellipse({ id: 'mark-dot', x: 120, y: 120, width: 160, height: 160, style: flat({ fill: '#2563eb', stroke: null, strokeWidth: 0 }) });
  const swoosh = path({
    id: 'mark-swoosh',
    points: [{ x: 200, y: 100 }, { x: 340, y: 160 }, { x: 200, y: 220 }],
    closed: true,
    style: flat({ fill: '#93c5fd', stroke: null, strokeWidth: 0 }),
  });
  editor.addShapes([dot, swoosh]);
  editor.select([dot.id, swoosh.id]);
  assert.equal(editor.store.groupSelected('Mark'), true);
  const markId = editor.selection[0];
  assertShapeCount(editor.document, 1);

  assert.equal(editor.store.copySelected(), true);
  assert.equal(editor.store.pasteClipboard(), true);
  assertShapeCount(editor.document, 2);
  const copyId = editor.selection[0];
  assert.notEqual(copyId, markId);
  assert.equal(editor.selectedShapes[0].name, 'Mark copy');
  const originalBox = shapeBounds(editor.document.layers[0].shapes[0]);
  assert.equal(shapeBounds(editor.selectedShapes[0]).x, originalBox.x + 12);

  editor.select([markId, copyId]);
  editor.store.alignSelected('top');
  const [first, second] = editor.document.layers[0].shapes;
  assert.equal(shapeBounds(first).y, shapeBounds(second).y);
  assert.equal(editor.store.duplicateSelected(), undefined);
  assertShapeCount(editor.document, 4, 'duplicating two groups yields two more groups');

  const markup = exportSvg(editor.document);
  assertSvgMarkup(markup);
  assertSvgElementCount(markup, 'g', 4);
  assertSvgElementCount(markup, 'ellipse', 4);
  assertSvgElementCount(markup, 'path', 4);
  assert.equal(idsIn(markup).length, new Set(idsIn(markup)).size, 'exported ids are unique');
  assert.match(markup, /aria-label="Mark"/);
  assert.match(markup, /aria-label="Mark copy"/);
  assertDocumentValid(editor.document);
  assertUniqueDocumentIds(editor.document);

  editor.undo();
  assertShapeCount(editor.document, 2, 'undo removes the duplicate pair');
  editor.undo();
  assertShapeCount(editor.document, 2, 'undo reverts the alignment, both marks remain');
  editor.undo();
  assertShapeCount(editor.document, 1, 'undo removes the pasted mark');
});

test('scenario: compound cutout keeps its hole through export, release and undo', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  const frame = rect({ id: 'cutout-frame', x: 100, y: 100, width: 240, height: 240, style: flat({ fill: '#dc2626', stroke: null, strokeWidth: 0 }) });
  const hole = ellipse({ id: 'cutout-hole', x: 160, y: 160, width: 120, height: 120, style: flat({ fill: '#dc2626', stroke: null, strokeWidth: 0 }) });
  editor.addShapes([frame, hole]);
  editor.select([frame.id, hole.id]);
  assert.equal(editor.store.makeCompoundPath(), true);
  assertShapeCount(editor.document, 1);
  const compound = editor.selectedShapes[0];
  assert.equal(compound.kind, 'compound');
  assert.equal(compound.geometry.subpaths.length, 2);
  const expected = 240 * 240 - Math.PI * 60 * 60;
  assert.ok(Math.abs(compoundArea(compound) - expected) < expected * 0.01);

  const compoundMarkup = exportSvg(editor.document);
  assertSvgMarkup(compoundMarkup);
  assert.match(compoundMarkup, /fill-rule="evenodd"/);
  assertSvgElementCount(compoundMarkup, 'path', 1);
  const d = compoundMarkup.match(/ d="([^"]+)"/)[1];
  assert.equal((d.match(/M /g) || []).length, 2, 'one move command per ring');
  assert.equal((d.match(/Z/g) || []).length, 2, 'both rings are closed');

  assert.equal(editor.store.releaseCompoundPath(), true);
  assertShapeCount(editor.document, 2);
  const released = exportSvg(editor.document);
  assertSvgElementCount(released, 'path', 2);
  assert.doesNotMatch(released, /fill-rule="evenodd"/);

  editor.undo();
  assertShapeCount(editor.document, 1);
  assert.equal(exportSvg(editor.document), compoundMarkup, 'undo restores the exact compound export');
});

test('scenario: export preserves transforms, strokes, gradients and visibility', () => {
  const editor = createEditorTestContext();
  resetFixtureSequence();
  const panel = rect({ id: 'export-panel', x: 40, y: 40, width: 300, height: 180, rx: 24, ry: 24, style: flat({ fill: '#111827', stroke: null, strokeWidth: 0 }) });
  const badge = ellipse({ id: 'export-badge', x: 420, y: 70, width: 140, height: 90, style: flat({ fill: '#f59e0b', stroke: '#7c2d12', strokeWidth: 4, opacity: 0.85, blendMode: 'multiply' }) });
  badge.geometry.rotation = 30;
  const ribbon = path({
    id: 'export-ribbon',
    points: [
      { x: 60, y: 300, outHandle: { x: 120, y: 240 } },
      { x: 300, y: 300, inHandle: { x: 240, y: 240 } },
    ],
    closed: false,
    style: flat({ fill: null, stroke: '#22c55e', strokeWidth: 6, strokeLinecap: 'round', strokeDasharray: '12 6' }),
  });
  const gradient = ellipse({ id: 'export-gradient', x: 760, y: 80, width: 220, height: 220, style: flat({ fill: '#ef4444', stroke: null, strokeWidth: 0 }) });
  gradient.style.fillGradient = {
    type: 'linear',
    angle: 45,
    stops: [{ offset: 0, color: '#ef4444', opacity: 1 }, { offset: 1, color: '#3b82f6', opacity: 0.4 }],
  };
  const hidden = rect({ id: 'export-hidden', x: 900, y: 400, width: 100, height: 100, style: flat({ fill: '#000000' }) });
  hidden.visible = false;
  editor.addShapes([panel, badge, ribbon, gradient, hidden]);

  const markup = exportSvg(editor.document);
  assertSvgMarkup(markup);
  assert.match(markup, /<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="1280" height="800" viewBox="0 0 1280 800">/);
  assert.match(markup, /<rect x="40" y="40" width="300" height="180" rx="24" ry="24"/);
  assert.match(markup, /<ellipse cx="490" cy="115" rx="70" ry="45" transform="rotate\(30 490 115\)"/);
  assert.match(markup, /stroke-linecap="round"/);
  assert.match(markup, /stroke-dasharray="12 6"/);
  assert.match(markup, /mix-blend-mode:multiply/);
  assert.match(markup, /<linearGradient id="vectorize-gradient-export-gradient"/);
  assert.match(markup, /<stop offset="0%" stop-color="#ef4444" stop-opacity="1"\/>/);
  assert.match(markup, /<stop offset="100%" stop-color="#3b82f6" stop-opacity="0.4"\/>/);
  assert.match(markup, /fill="url\(#vectorize-gradient-export-gradient\)"/);
  assert.match(markup, / C /, 'Bézier handles serialize as C commands');
  assert.doesNotMatch(markup, /export-hidden/, 'hidden shapes are omitted');
  assert.doesNotMatch(markup, /#000000/);
  assert.equal(exportSvg(editor.document), markup, 'export is deterministic');

  editor.store.toggleShapeVisible('export-hidden');
  const revealed = exportSvg(editor.document);
  assertSvgElementCount(revealed, 'rect', 2, 'revealing the hidden rect adds it back');
  assert.match(revealed, /<rect x="900" y="400" width="100" height="100"/);
  assertDocumentValid(editor.document);
});