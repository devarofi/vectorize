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
