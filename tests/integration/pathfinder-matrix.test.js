import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { rect, ellipse } from '../helpers/shapeFactory.js';
import * as store from '../../src/store/editorStore.js';

const RED = { fill: '#ff0000', stroke: null, strokeWidth: 1, opacity: 1 };
const BLUE = { fill: '#0000ff', stroke: null, strokeWidth: 1, opacity: 1 };

function ringArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area / 2);
}

function subpathAreas(shape) {
  if (shape.kind === 'compound') return (shape.geometry.subpaths || []).map((ring) => ringArea(ring.points));
  return [ringArea(shape.geometry.points || [])];
}

/** Signed ring area; hole rings wind the opposite way from their outer ring. */
function signedArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/** Even-odd artwork area: outer rings add up, holes subtract. */
function shapeArea(shape) {
  const rings = shape.kind === 'compound'
    ? (shape.geometry.subpaths || []).map((ring) => ring.points)
    : [shape.geometry.points || []];
  return Math.abs(rings.reduce((total, ring) => total + signedArea(ring), 0));
}

/** Build a two-operand scene (bottom first) and apply one Pathfinder operation. */
function apply(op, operands) {
  const editor = createEditorTestContext();
  editor.addShapes(operands);
  editor.store.select(operands.map((shape) => shape.id));
  const ok = store.pathfinderOp(op);
  return { editor, ok, shapes: editor.document.layers[0].shapes };
}

const bottomRed = (id, extra = {}) => rect({ id, x: 0, y: 0, width: 100, height: 100, style: { ...RED }, ...extra });
const topBlue = (id, extra = {}) => rect({ id, x: 0, y: 0, width: 100, height: 100, style: { ...BLUE }, ...extra });

test('coincident operands collapse to a single ring for Unite and Intersect', () => {
  for (const op of ['unite', 'intersect']) {
    const { editor, ok, shapes } = apply(op, [bottomRed(`${op}-back`), topBlue(`${op}-front`)]);
    assert.equal(ok, true, op);
    assert.equal(shapes.length, 1, `${op} produces one shape`);
    assert.equal(shapes[0].kind, 'compound', `${op} result is a compound`);
    assert.equal(shapes[0].geometry.subpaths.length, 1, `${op} keeps one outline ring (no fake hole)`);
    assert.equal(Math.round(shapeArea(shapes[0])), 10000, `${op} covers the shared square once`);
    assert.equal(shapes[0].style.fill, '#0000ff', `${op} adopts the topmost appearance`);
    assert.deepEqual(editor.selection, [shapes[0].id], `${op} selects only its result`);
    editor.undo();
    assert.equal(editor.document.layers[0].shapes.length, 2, `${op} is one undo step`);
  }
});

test('coincident operands leave the document untouched for Minus Front and Exclude', () => {
  for (const op of ['minus', 'exclude']) {
    const operands = [bottomRed(`${op}-back`), topBlue(`${op}-front`)];
    const { editor, ok, shapes } = apply(op, operands);
    assert.equal(ok, false, `${op} rejects empty geometry`);
    assert.match(store.statusText.peek(), /nothing changed/i, `${op} explains the no-op`);
    assert.deepEqual(shapes.map((shape) => shape.id), operands.map((shape) => shape.id), `${op} keeps operands`);
    assert.equal(editor.selection.length, 2, `${op} keeps the selection`);
    // A rejected operation must not push history: one undo skips past the
    // no-op and removes the original shapes.
    assert.equal(store.canUndo.peek(), true);
    editor.undo();
    assert.equal(editor.document.layers[0].shapes.length, 0, `${op} recorded no history step`);
  }
});

test('edge-touching operands share only a boundary and leave the document untouched', () => {
  const operands = [
    rect({ id: 'touch-a', x: 0, y: 0, width: 100, height: 100, style: { ...RED } }),
    rect({ id: 'touch-b', x: 100, y: 0, width: 100, height: 100, style: { ...BLUE } }),
  ];
  const { editor, ok, shapes } = apply('intersect', operands);
  assert.equal(ok, false, 'a shared edge has no area');
  assert.match(store.statusText.peek(), /nothing changed/i);
  assert.equal(shapes.length, 2);
  assert.equal(editor.selection.length, 2);
});

test('disjoint operands: Unite and Merge keep both boundaries, Minus consumes the front, Trim keeps both', () => {
  const disjoint = (prefix) => [
    rect({ id: `${prefix}-a`, x: 0, y: 0, width: 100, height: 100, style: { ...RED } }),
    rect({ id: `${prefix}-b`, x: 200, y: 0, width: 100, height: 100, style: { ...BLUE } }),
  ];

  const united = apply('unite', disjoint('u'));
  assert.equal(united.ok, true);
  assert.equal(united.shapes.length, 1);
  assert.equal(united.shapes[0].geometry.subpaths.length, 2, 'disjoint union keeps two rings');
  assert.equal(Math.round(shapeArea(united.shapes[0])), 20000);

  const merged = apply('merge', disjoint('m'));
  assert.equal(merged.ok, true);
  assert.equal(merged.shapes.length, 2, 'Merge keeps different styles as separate shapes');
  assert.deepEqual(merged.shapes.map((shape) => Math.round(shapeArea(shape))), [10000, 10000]);

  const mergedSameStyle = apply('merge', [
    bottomRed('ms-a'),
    rect({ id: 'ms-b', x: 200, y: 0, width: 100, height: 100, style: { ...RED } }),
  ]);
  assert.equal(mergedSameStyle.shapes.length, 1, 'Merge unites disjoint shapes with matching styles');
  assert.equal(mergedSameStyle.shapes[0].geometry.subpaths.length, 2);

  const trimmed = apply('trim', disjoint('t'));
  assert.equal(trimmed.ok, true);
  assert.equal(trimmed.shapes.length, 2, 'Trim keeps visible operands');
  assert.deepEqual(trimmed.shapes.map((shape) => Math.round(shapeArea(shape))), [10000, 10000]);

  const subtracted = apply('minus', disjoint('s'));
  assert.equal(subtracted.ok, true);
  assert.equal(subtracted.shapes.length, 1, 'the front operand is consumed even when it does not overlap');
  assert.equal(Math.round(shapeArea(subtracted.shapes[0])), 10000);
  assert.equal(subtracted.shapes[0].style.fill, '#ff0000', 'Minus Front keeps the back appearance');
});

test('containment: Unite absorbs, Intersect keeps the inner shape, Minus punches a hole', () => {
  const nested = (prefix) => [
    bottomRed(`${prefix}-outer`),
    rect({ id: `${prefix}-inner`, x: 25, y: 25, width: 50, height: 50, style: { ...BLUE } }),
  ];

  const united = apply('unite', nested('cu'));
  assert.equal(united.ok, true);
  assert.equal(united.shapes[0].geometry.subpaths.length, 1, 'contained operand leaves no extra ring');
  assert.equal(Math.round(shapeArea(united.shapes[0])), 10000);

  const intersected = apply('intersect', nested('ci'));
  assert.equal(intersected.ok, true);
  assert.equal(Math.round(shapeArea(intersected.shapes[0])), 2500);

  const subtracted = apply('minus', nested('cm'));
  assert.equal(subtracted.ok, true);
  assert.equal(subtracted.shapes[0].geometry.subpaths.length, 2, 'outer boundary plus hole');
  assert.deepEqual(subpathAreas(subtracted.shapes[0]).map(Math.round), [10000, 2500]);
  assert.equal(Math.round(shapeArea(subtracted.shapes[0])), 7500);
});

test('curved subtraction keeps a smooth hole within the flattening tolerance', () => {
  const { ok, shapes } = apply('minus', [
    bottomRed('hole-rect'),
    ellipse({ id: 'hole-ellipse', x: 40, y: 40, width: 20, height: 20, style: { ...BLUE } }),
  ]);
  assert.equal(ok, true);
  assert.equal(shapes[0].geometry.subpaths.length, 2);
  const [outer, hole] = subpathAreas(shapes[0]).sort((a, b) => b - a);
  assert.equal(Math.round(outer), 10000);
  assert.ok(Math.abs(hole - Math.PI * 100) < 8, `hole area ${hole} tracks the true circle`);
  assert.ok(Math.round(shapeArea(shapes[0])) < 10000, 'even-odd area excludes the hole');

  // Every hole edge must stay within tolerance of the true circle so big
  // curved results never show facets at high zoom.
  const ring = shapes[0].geometry.subpaths.sort((a, b) => ringArea(a.points) - ringArea(b.points))[0].points;
  const center = { x: 50, y: 50 };
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const sagitta = 10 - Math.hypot(mid.x - center.x, mid.y - center.y);
    assert.ok(sagitta <= 0.25, `hole chord stays within tolerance (sagitta ${sagitta})`);
  }
});

test('multi-operand Unite and Divide agree on the union of three chained squares', () => {
  const chained = (prefix) => [
    rect({ id: `${prefix}-1`, x: 0, y: 0, width: 100, height: 100, style: { ...RED } }),
    rect({ id: `${prefix}-2`, x: 50, y: 0, width: 100, height: 100, style: { ...BLUE } }),
    rect({ id: `${prefix}-3`, x: 100, y: 0, width: 100, height: 100, style: { ...RED } }),
  ];

  const united = apply('unite', chained('mu'));
  assert.equal(united.ok, true);
  assert.equal(united.shapes.length, 1);
  assert.equal(Math.round(shapeArea(united.shapes[0])), 20000);

  const divided = apply('divide', chained('md'));
  assert.equal(divided.ok, true);
  assert.equal(divided.shapes.length, 4, 'three operands with two overlaps make four regions');
  assert.deepEqual(divided.shapes.map((shape) => Math.round(shapeArea(shape))), [5000, 5000, 5000, 5000]);
  assert.equal(divided.shapes.reduce((total, shape) => total + shapeArea(shape), 0), 20000, 'regions tile the union');
  for (const shape of divided.shapes) {
    assert.ok(['#ff0000', '#0000ff'].includes(shape.style.fill), 'region styles come from the operands');
  }
});

test('operation style attribution matches Illustrator conventions', () => {
  const overlap = (prefix) => [
    bottomRed(`${prefix}-back`),
    rect({ id: `${prefix}-front`, x: 50, y: 50, width: 100, height: 100, style: { ...BLUE } }),
  ];

  assert.equal(apply('unite', overlap('st-u')).shapes[0].style.fill, '#0000ff', 'Unite takes the topmost style');
  assert.equal(apply('intersect', overlap('st-i')).shapes[0].style.fill, '#0000ff', 'Intersect takes the topmost style');
  assert.equal(apply('exclude', overlap('st-e')).shapes[0].style.fill, '#0000ff', 'Exclude takes the topmost style');
  assert.equal(apply('minus', overlap('st-m')).shapes[0].style.fill, '#ff0000', 'Minus Front keeps the back style');
  assert.equal(apply('crop', overlap('st-c')).shapes[0].style.fill, '#ff0000', 'Crop keeps the bottom style');

  const trimmed = apply('trim', overlap('st-t'));
  assert.deepEqual(trimmed.shapes.map((shape) => shape.style.fill), ['#ff0000', '#0000ff'], 'Trim keeps each operand style');

  const mergedSame = apply('merge', [    bottomRed('sm-1'),    rect({ id: 'sm-2', x: 50, y: 50, width: 100, height: 100, style: { ...RED } }),  ]);
  assert.equal(mergedSame.shapes.length, 1, 'Merge unites matching styles');
  const mergedDifferent = apply('merge', overlap('smd'));
  assert.equal(mergedDifferent.shapes.length, 2, 'Merge keeps different styles apart');

  const outlined = apply('outline', overlap('st-o'));
  assert.ok(outlined.shapes.length > 0);
  assert.ok(outlined.shapes.every((shape) => shape.style.fill === null), 'Outline produces unfilled edges');
  assert.ok(outlined.shapes.every((shape) => shape.style.stroke === '#0000ff'), 'Outline strokes use the topmost appearance');
});

test('every applied operation is one undo step and selects only its results', () => {
  for (const op of ['unite', 'minus', 'intersect', 'exclude', 'divide', 'crop']) {
    const operands = [
      bottomRed(`${op}-back`),
      rect({ id: `${op}-front`, x: 50, y: 50, width: 100, height: 100, style: { ...BLUE } }),
    ];
    const { editor, ok, shapes } = apply(op, operands);
    assert.equal(ok, true, op);
    assert.ok(shapes.length >= 1, op);
    assert.deepEqual(editor.selection, shapes.map((shape) => shape.id), `${op} selects its results only`);
    editor.undo();
    assert.deepEqual(editor.document.layers[0].shapes.map((shape) => shape.id), operands.map((shape) => shape.id), `${op} undoes in one step`);
    editor.redo();
    assert.equal(editor.document.layers[0].shapes.length, shapes.length, `${op} redoes`);
  }
});