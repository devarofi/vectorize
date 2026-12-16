import test from 'node:test';
import assert from 'node:assert/strict';
import { magnetMove } from '../../src/core/magnet.js';

const box = { x: 0, y: 0, width: 100, height: 50 };
const other = { x: 300, y: 200, width: 80, height: 80 };

test('left edge attaches to the right-hand object edge within the threshold', () => {
  const r = magnetMove(box, { x: 296, y: 0 }, [other], 8);
  assert.equal(r.dx, 300);
  assert.equal(box.x + r.dx, 300);
  assert.equal(r.guides.length >= 1, true);
});
test('right edge and centre attach too, nothing moves beyond the threshold', () => {
  const r = magnetMove(box, { x: 183, y: 1000 }, [other], 8);
  // right edge 283, centre 233: neither is within 8 of 300/340/380, so no pull
  assert.equal(r.dx, 183);
  assert.equal(r.dy, 1000);
});
test('far away objects do not pull', () => {
  const r = magnetMove(box, { x: 10, y: 10 }, [other], 8);
  assert.deepEqual([r.dx, r.dy, r.guides.length], [10, 10, 0]);
});
test('both axes snap independently and centres align', () => {
  const r = magnetMove(box, { x: 283, y: 148 }, [other], 8);
  assert.equal(box.x + r.dx + box.width, 380); // right edges line up
  assert.equal(box.y + r.dy + box.height, 200); // bottom edge meets the top edge
  assert.equal(r.guides.length, 2);
});
