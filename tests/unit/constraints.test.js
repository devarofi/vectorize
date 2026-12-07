import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SHIFT_ANGLE_STEP,
  SHIFT_ROTATE_STEP,
  snapAngle,
  constrainDirection,
  squareDelta,
  constrainVector,
  isZeroVector,
} from '../../src/core/constraints.js';

const close = (actual, expected, message) => assert.ok(
  Math.abs(actual - expected) < 1e-9,
  `${message || 'value'}: expected ${expected}, received ${actual}`,
);

test('shift constants use the 45 degree Illustrator increment', () => {
  assert.equal(SHIFT_ROTATE_STEP, 45);
  assert.equal(SHIFT_ANGLE_STEP, 45);
});

test('snapAngle rounds to the nearest 45 degree multiple', () => {
  const cases = [[0, 0], [10, 0], [30, 45], [-10, 0], [-30, -45], [45, 45], [-45, -45],
    [89, 90], [91, 90], [179, 180], [-179, 180], [359, 0], [-359, 0], [270, -90], [-270, 90]];
  for (const [input, expected] of cases) close(snapAngle(input), expected, `snap(${input})`);
});

test('snapAngle resolves exact halfway ties symmetrically away from zero', () => {
  const cases = [[22.5, 45], [-22.5, -45], [67.5, 90], [-67.5, -90],
    [112.5, 135], [-112.5, -135], [157.5, 180], [-157.5, 180]];
  for (const [input, expected] of cases) close(snapAngle(input), expected, `tie ${input}`);
});

test('snapAngle normalises into (-180, 180] and honours custom steps', () => {
  close(snapAngle(180), 180);
  close(snapAngle(-180), 180);
  close(snapAngle(540), 180);
  close(snapAngle(-540), 180);
  close(snapAngle(22, 15), 15);
  close(snapAngle(23, 15), 30);
  close(snapAngle(23, 90), 0);
  close(snapAngle(68, 90), 90);
});

test('snapAngle rejects non-finite input and non-positive steps', () => {
  assert.equal(snapAngle(Number.NaN), null);
  assert.equal(snapAngle(Number.POSITIVE_INFINITY), null);
  assert.equal(snapAngle('45'), null);
  assert.equal(snapAngle(30, 0), null);
  assert.equal(snapAngle(30, -45), null);
});

test('constrainDirection preserves length and lands on 45 degree directions', () => {
  const cases = [
    { dx: 100, dy: 5, degrees: 0 },
    { dx: 100, dy: 100, degrees: 45 },
    { dx: 5, dy: 100, degrees: 90 },
    { dx: -100, dy: 95, degrees: 135 },
    { dx: -100, dy: 3, degrees: 180 },
    { dx: -100, dy: -95, degrees: -135 },
    { dx: -5, dy: -100, degrees: -90 },
    { dx: 100, dy: -95, degrees: -45 },
  ];
  for (const { dx, dy, degrees } of cases) {
    const constrained = constrainDirection({ x: dx, y: dy });
    close(Math.hypot(constrained.x, constrained.y), Math.hypot(dx, dy), `length for ${degrees}deg`);
    const actual = Math.atan2(constrained.y, constrained.x) * 180 / Math.PI;
    // Compare headings modulo a full turn: +/-180 describe the same direction.
    const difference = ((actual - degrees) % 360 + 540) % 360 - 180;
    close(difference, 0, `direction for ${degrees}deg`);
  }
});

test('constrainDirection leaves exact axes free of floating-point residue', () => {
  // The length is preserved, so only the off-axis coordinate can be asserted as
  // exactly zero while the on-axis coordinate keeps the original magnitude.
  const rightwards = constrainDirection({ x: 80, y: 5 });
  assert.equal(rightwards.y, 0, 'y must be exactly zero');
  close(rightwards.x, Math.hypot(80, 5), 'x keeps the drag length');
  assert.equal(constrainDirection({ x: 5, y: 80 }).x, 0, 'x must be exactly zero');
  const leftwards = constrainDirection({ x: -80, y: -2 });
  assert.equal(leftwards.y, 0, 'y must be exactly zero');
  close(leftwards.x, -Math.hypot(80, 2), 'x keeps the drag length and sign');
});

test('constrainDirection returns a zero vector for zero movement', () => {
  assert.deepEqual(constrainDirection({ x: 0, y: 0 }), { x: 0, y: 0 });
  assert.deepEqual(constrainDirection({ dx: 0, dy: 0 }), { x: 0, y: 0 });
  assert.equal(constrainDirection(null), null);
  assert.equal(constrainDirection({ x: Number.NaN, y: 0 }), null);
});

test('squareDelta makes both axes equal in every drag quadrant', () => {
  assert.deepEqual(squareDelta({ x: 60, y: 40 }), { x: 60, y: 60 });
  assert.deepEqual(squareDelta({ x: 40, y: 60 }), { x: 60, y: 60 });
  assert.deepEqual(squareDelta({ x: -60, y: 40 }), { x: -60, y: 60 });
  assert.deepEqual(squareDelta({ x: 60, y: -40 }), { x: 60, y: -60 });
  assert.deepEqual(squareDelta({ x: -30, y: -70 }), { x: -70, y: -70 });
  assert.deepEqual(squareDelta({ x: 0, y: 0 }), { x: 0, y: 0 });
});

test('constrainVector applies the requested constraint only', () => {
  assert.deepEqual(constrainVector({ x: 60, y: 40 }), { x: 60, y: 40 });
  assert.deepEqual(constrainVector({ x: 60, y: 40 }, { square: true }), { x: 60, y: 60 });
  const angled = constrainVector({ x: 60, y: 40 }, { angle: true });
  close(Math.hypot(angled.x, angled.y), Math.hypot(60, 40));
  assert.equal(constrainVector(null, { angle: true }), null);
});

test('isZeroVector detects gestures that must not be constrained', () => {
  assert.equal(isZeroVector({ x: 0, y: 0 }), true);
  assert.equal(isZeroVector({ x: 0.5, y: 0 }), false);
  assert.equal(isZeroVector(null), true);
});
