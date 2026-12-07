/**
 * Pure modifier-constraint helpers (Shift behaviour).
 *
 * Everything here is DOM-free, store-free and screen-scale independent: the
 * interaction controller passes world-space vectors in and gets world-space
 * vectors out. Keeping one implementation guarantees the live preview and the
 * committed geometry can never disagree (see docs/architecture/05-SHIFT-MODIFIER-PLAN.md).
 */

/** Shift rotation snap increment, in degrees. */
export const SHIFT_ROTATE_STEP = 45;

/** Shift constraint increment for drawing, moving and handle directions, in degrees. */
export const SHIFT_ANGLE_STEP = 45;

const EPSILON = 1e-9;

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/** workaround-free magnitude: avoids relying on signed arithmetic anywhere. */
const magnitude = (value) => (value < 0 ? -value : value);

/** Step-k belongs at index k, so the multiple at index k is k * step. */
const multipleAt = (index, step) => index * step;

/**
 * Snap an angle (degrees) to the nearest multiple of `step`.
 *
 * Ties are resolved symmetrically away from zero (+22.5 -> +45, -22.5 -> -45)
 * instead of relying on Math.round's toward-+Infinity tie rule, so mirrored
 * gestures produce mirrored results.
 *
 * The 45 degree step (the default) covers a full turn, so the result is
 * normalised into (-90, 180]: 270 reads as -90 and +/-180 reads as 180.
 * Steps that divide 180 (90, 15, ...) return the plain multiple:
 * 90 -> ... | -90 | 0 | 90 | 180 | ... and 15 -> ... | 15 | 30 | ...
 */
export function snapAngle(degrees, step = SHIFT_ANGLE_STEP) {
  if (!finite(degrees) || !finite(step) || step <= 0) return null;
  const sign = degrees < 0 ? -1 : 1;
  const half = step / 2;
  const ratio = magnitude(degrees) / step;
  const whole = Math.floor(ratio);
  // Exact ties (ratio at a half step) round away from zero.
  const index = ratio - whole >= 0.5 - EPSILON ? whole + 1 : whole;
  const size = multipleAt(index, step);
  if (magnitude(180 / step - Math.round(180 / step)) >= EPSILON) {
    // Steps that do not divide a full turn need no normalisation.
    const value = size * sign;
    return value === 0 ? 0 : value;
  }
  // 225 and -135 are the same branch: fold the upper half down so equal
  // directions always report equal angles. Normalise the magnitude only —
  // multiplying a negative integer turn by 0 would produce -0.
  let wrapped = size % 360;
  if (wrapped > 180 + EPSILON) wrapped = wrapped - 360;
  if (wrapped === 0) return 0;
  // -180 and 180 describe the same branch; report the positive reading.
  if (magnitude(wrapped) >= 180 - EPSILON) return 180;
  return wrapped * sign;
}

const toVector = (value) => {
  if (!value) return null;
  if (finite(value.x) && finite(value.y)) return { x: value.x, y: value.y };
  if (finite(value.dx) && finite(value.dy)) return { x: value.dx, y: value.dy };
  return null;
};

/**
 * Constrain a direction vector to the nearest multiple of `step` degrees while
 * preserving its length. Zero-length vectors are returned unchanged.
 */
export function constrainDirection(delta, step = SHIFT_ANGLE_STEP) {
  const vector = toVector(delta);
  if (!vector) return null;
  const length = Math.hypot(vector.x, vector.y);
  if (length < EPSILON) return { x: 0, y: 0 };
  const degrees = snapAngle(Math.atan2(vector.y, vector.x) * 180 / Math.PI, step);
  if (degrees == null) return null;
  const radians = degrees * Math.PI / 180;
  // cos/sin of an exact 45 degree multiple leave floating-point crumbs (cos 90
  // = 6.1e-17); collapse them so an axis-aligned move leaves the other
  // coordinate untouched.
  const cos = Math.cos(radians), sin = Math.sin(radians);
  return {
    x: magnitude(cos) < EPSILON ? 0 : cos * length,
    y: magnitude(sin) < EPSILON ? 0 : sin * length,
  };
}

/**
 * Square a drag delta: the dominant axis decides the side length and the
 * minor axis keeps its sign, which yields a square in every drag quadrant.
 */
export function squareDelta(delta) {
  const vector = toVector(delta);
  if (!vector) return null;
  const size = Math.max(magnitude(vector.x), magnitude(vector.y));
  if (size === 0) return { x: 0, y: 0 };
  return {
    x: vector.x < 0 ? multipleAt(-1, size) : size,
    y: vector.y < 0 ? multipleAt(-1, size) : size,
  };
}

export function constrainVector(delta, { square = false, angle = false } = {}) {
  const vector = toVector(delta);
  if (!vector) return null;
  if (square) return squareDelta(vector);
  if (angle) return constrainDirection(vector);
  return vector;
}

/** True when a delta is (almost) zero and must not be constrained. */
export function isZeroVector(delta) {
  const vector = toVector(delta);
  return !vector || (magnitude(vector.x) < EPSILON && magnitude(vector.y) < EPSILON);
}