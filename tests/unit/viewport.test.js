import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createViewport,
  screenToWorld,
  worldToScreen,
  panBy,
  zoomAt,
  wheelZoomFactor,
  zoomPercent,
  MIN_ZOOM,
  MAX_ZOOM,
} from '../../src/core/viewport.js';
import { assertApproximately } from '../helpers/geometryAssertions.js';

test('viewport: world and screen conversions are inverse mappings', () => {
  const viewport = { x: 120, y: -40, scale: 2.5, width: 800, height: 600 };
  const world = { x: 32, y: 48 };
  const screen = worldToScreen(viewport, world);
  assert.deepEqual(screen, { x: 200, y: 80 });
  assert.deepEqual(screenToWorld(viewport, screen), world);
});

test('viewport: pan changes screen offset without changing zoom', () => {
  const initial = createViewport({ width: 400, height: 300 });
  const next = panBy(initial, 25, -15);
  assert.equal(next.x, initial.x + 25);
  assert.equal(next.y, initial.y - 15);
  assert.equal(next.scale, initial.scale);
  assert.equal(initial.x, 48);
});

test('viewport: zoomAt keeps the world point under the cursor stationary', () => {
  const initial = { x: 80, y: 40, scale: 1, width: 800, height: 600 };
  const anchor = { x: 250, y: 180 };
  const worldBefore = screenToWorld(initial, anchor);
  const zoomed = zoomAt(initial, anchor, 2);
  const worldAfter = screenToWorld(zoomed, anchor);
  assertApproximately(worldAfter.x, worldBefore.x);
  assertApproximately(worldAfter.y, worldBefore.y);
  assert.equal(zoomed.scale, 2);
});

test('viewport: zoom is clamped to supported minimum and maximum', () => {
  const initial = createViewport();
  assert.equal(zoomAt(initial, { x: 0, y: 0 }, 0.00001).scale, MIN_ZOOM);
  assert.equal(zoomAt(initial, { x: 0, y: 0 }, 1000).scale, MAX_ZOOM);
});

test('viewport: wheel zoom and percentage helpers are deterministic', () => {
  assert.equal(wheelZoomFactor(0), 1);
  assert.ok(wheelZoomFactor(-100) > 1);
  assert.ok(wheelZoomFactor(100) < 1);
  assert.equal(zoomPercent(1.25), 125);
});

import { rotateView, panBy as panByRot, zoomAt as zoomAtRot, screenToWorld as s2w, worldToScreen as w2s, viewTransform } from '../../src/core/viewport.js';
test('rotated viewport round-trips, keeps its centre and zooms about the anchor', () => {
  const vp0 = { x: 40, y: 30, scale: 2, width: 800, height: 600 };
  const centreWorld = s2w(vp0, { x: 400, y: 300 });
  const vp = rotateView(vp0, 30);
  assert.equal(vp.rotation, 30);
  const c = s2w(vp, { x: 400, y: 300 });
  assert.ok(Math.abs(c.x - centreWorld.x) < 1e-6 && Math.abs(c.y - centreWorld.y) < 1e-6);
  const p = { x: 123, y: 77 };
  const back = s2w(vp, w2s(vp, p));
  assert.ok(Math.abs(back.x - p.x) < 1e-6 && Math.abs(back.y - p.y) < 1e-6);
  const anchor = { x: 200, y: 450 };
  const before = s2w(vp, anchor);
  const zoomed = zoomAtRot(vp, anchor, 1.5);
  const after = s2w(zoomed, anchor);
  assert.ok(Math.abs(after.x - before.x) < 1e-6 && Math.abs(after.y - before.y) < 1e-6);
  const panned = panByRot(vp, 50, 0);
  const moved = w2s(panned, p), orig = w2s(vp, p);
  assert.ok(Math.abs(moved.x - orig.x - 50) < 1e-6 && Math.abs(moved.y - orig.y) < 1e-6);
  assert.equal(rotateView(vp, 0, { absolute: true }).rotation, 0);
  assert.match(viewTransform(vp), /^rotate\(30 400 300\) translate/);
  assert.doesNotMatch(viewTransform(vp0), /rotate/);
});
