import test from 'node:test';
import assert from 'node:assert/strict';
import { nearestGuide, rulerStep, snapBoxToGuides, snapPointToGuides, validGuides } from '../../src/core/guides.js';

const guides = [{ id: 'a', axis: 'x', position: 100 }, { id: 'b', axis: 'y', position: 50 }];

test('points snap to guides within tolerance, per axis', () => {
  assert.deepEqual(snapPointToGuides({ x: 103, y: 80 }, guides, 5), { x: 100, y: 80, snappedX: true, snappedY: false });
  assert.equal(nearestGuide(guides, 'x', 110, 5), null);
});

test('a moved box snaps by its left, centre or right edge', () => {
  const box = { x: 0, y: 0, width: 40, height: 20 };
  assert.equal(snapBoxToGuides(box, { x: 62, y: 0 }, guides, 4).x, 60); // right edge 102 -> 100
  assert.equal(snapBoxToGuides(box, { x: 82, y: 0 }, guides, 4).x, 80); // centre 102 -> 100
  assert.equal(snapBoxToGuides(box, { x: 30, y: 0 }, guides, 4).x, 30);
  assert.equal(snapBoxToGuides(box, { x: 0, y: 42 }, guides, 4).y, 40); // bottom 62? no: top 42,mid 52 -> 50
});

test('validation and ruler steps', () => {
  assert.equal(validGuides(guides), true);
  assert.equal(validGuides([{ id: 'x', axis: 'z', position: 1 }]), false);
  assert.equal(validGuides([{ id: 'x', axis: 'x', position: NaN }]), false);
  assert.equal(rulerStep(1), 100);
  assert.equal(rulerStep(4), 20);
  assert.ok(rulerStep(0.1) >= 500);
});
