import assert from 'node:assert/strict';
import { shapeBounds } from '../../src/core/document.js';
import { pointInBox } from '../../src/utils/geometry.js';

export function assertApproximately(actual, expected, tolerance = 1e-6, message) {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
    message || `Expected ${actual} to be within ${tolerance} of ${expected}`,
  );
}

export function assertBounds(actual, expected, tolerance = 1e-6) {
  for (const key of ['x', 'y', 'width', 'height']) {
    assertApproximately(actual?.[key], expected[key], tolerance, `Unexpected bounds.${key}`);
  }
}

export function assertShapeBounds(shape, expected, tolerance = 1e-6) {
  assertBounds(shapeBounds(shape), expected, tolerance);
}

export function assertPointInBox(point, box, expected = true, tolerance = 0) {
  assert.equal(pointInBox(point, box, tolerance), expected);
}
