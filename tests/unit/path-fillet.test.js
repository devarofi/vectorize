import test from 'node:test';
import assert from 'node:assert/strict';

import { filletAnchor, cornerWidgetGeometry } from '../../src/core/pathEditing.js';

const square = () => [
  { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 },
];

test('filletAnchor replaces one corner with a quadratic pair', () => {
  const next = filletAnchor(square(), 1, 20, { closed: true });
  assert.equal(next.length, 5);
  // Entry sits 20px back along the incoming edge, exit 20px along the outgoing.
  assert.deepEqual({ x: next[1].x, y: next[1].y }, { x: 80, y: 0 });
  assert.deepEqual({ x: next[2].x, y: next[2].y }, { x: 100, y: 20 });
  // The pulled lever curve passes through the old corner (quadratic control).
  assert.deepEqual(next[1].outHandle, { x: 100, y: 0 });
  assert.deepEqual(next[2].inHandle, { x: 100, y: 0 });
});

test('filletAnchor clamps the radius to the shorter adjacent segment', () => {
  const points = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 40, y: 60 }];
  const next = filletAnchor(points, 1, 999, { closed: true });
  assert.equal(next.length, 4);
  const entry = next[1];
  const distance = Math.hypot(30 - entry.x, 0 - entry.y);
  assert.ok(distance <= 30 * 0.45 + 1e-6, `entry stays within 45% of the segment (${distance.toFixed(2)})`);
});

test('filletAnchor refuses endpoints of open paths and empty radii', () => {
  const open = square();
  assert.equal(filletAnchor(open, 0, 20).length, 4, 'open-path start is guarded');
  assert.equal(filletAnchor(open, 3, 20).length, 4, 'open-path end is guarded');
  assert.equal(filletAnchor(square(), 1, 0).length, 4, 'zero radius is a no-op');
  assert.equal(filletAnchor(square(), 9, 20).length, 4, 'out-of-range index is a no-op');
});

test('cornerWidgetGeometry places the knob on the interior bisector', () => {
  const widget = cornerWidgetGeometry(square(), 1, { closed: true, offset: 10 });
  assert.ok(widget);
  assert.deepEqual(widget.corner, { x: 100, y: 0 });
  assert.ok(Math.abs(widget.knob.x - 110) < 1e-6 || widget.knob.x < 100, 'knob sits on the bisector');
  // For an L corner the bisector points into the interior (down-left).
  assert.ok(widget.bisector.x < 0 && widget.bisector.y > 0);
  assert.ok(Math.abs(widget.knob.x - (100 + widget.bisector.x * 10)) < 1e-6);
  assert.equal(cornerWidgetGeometry(square(), 0, { closed: false }), null, 'open endpoints get no knob');
});