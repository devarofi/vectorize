import test from 'node:test';
import assert from 'node:assert/strict';
import { blendOutlines, lerpHex, resampleClosed } from '../../src/core/blend.js';

const box = (x, y, s) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }];
const centroid = (pts) => ({ x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length });

test('blend produces N steps whose centroid and size move linearly', () => {
  const steps = blendOutlines(box(0, 0, 100), box(300, 0, 200), 3);
  assert.equal(steps.length, 3);
  const cx = steps.map((s) => centroid(s).x);
  assert.ok(Math.abs(cx[0] - 137.5) < 2 && Math.abs(cx[1] - 225) < 2 && Math.abs(cx[2] - 312.5) < 2, cx.join(','));
  const width = (pts) => Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
  assert.ok(width(steps[1]) > width(steps[0]) && width(steps[2]) > width(steps[1]));
});

test('opposite winding does not twist the intermediate shapes', () => {
  const steps = blendOutlines(box(0, 0, 100), [...box(0, 0, 100)].reverse(), 1);
  const w = Math.max(...steps[0].map((p) => p.x)) - Math.min(...steps[0].map((p) => p.x));
  assert.ok(w > 90, `width ${w}`);
});

test('lerpHex and resampleClosed', () => {
  assert.equal(lerpHex('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(resampleClosed(box(0, 0, 10), 8).length, 8);
});
