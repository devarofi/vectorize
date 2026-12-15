import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectionContours } from '../../src/core/selectionOutline.js';

test('an ellipse is traced by its curve, not its box', () => {
  const [contour] = selectionContours({ kind: 'ellipse', geometry: { cx: 0, cy: 0, rx: 10, ry: 5 } });
  assert.equal(contour.closed, true);
  assert.equal(contour.points.length, 4);
  assert.ok(contour.points.every((p) => p.inHandle && p.outHandle));
});

test('groups trace every visible child', () => {
  const rect = { kind: 'rect', geometry: { x: 0, y: 0, width: 4, height: 4 } };
  const contours = selectionContours({ kind: 'group', children: [rect, { ...rect, visible: false }, rect] });
  assert.equal(contours.length, 2);
});

test('text shows its baseline, following the anchor and matrix', () => {
  const geometry = { x: 100, y: 50, text: 'ab', fontSize: 10, measuredWidth: 20, anchor: 'middle' };
  const [plain] = selectionContours({ kind: 'text', geometry });
  assert.deepEqual(plain.points.map((p) => [p.x, p.y]), [[90, 50], [110, 50]]);
  const [moved] = selectionContours({ kind: 'text', geometry: { ...geometry, matrix: [1, 0, 0, 1, 5, 7] } });
  assert.deepEqual(moved.points.map((p) => [p.x, p.y]), [[95, 57], [115, 57]]);
});
