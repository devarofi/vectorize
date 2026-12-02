/**
 * Pure SVG transform-list parsing and shape-matrix application.
 *
 * Used by the SVG importer so nested groups with transform attributes keep
 * their geometry instead of being skipped. Matrices are affine 2×3 tuples
 * [a, b, c, d, e, f] applied as x' = a·x + c·y + e, y' = b·x + d·y + f.
 */

/** Multiply two affine matrices (left then right). */
export function multiplyMatrix(left, right) {
  return [
    left[0] * right[0] + left[2] * right[1],
    left[1] * right[0] + left[3] * right[1],
    left[0] * right[2] + left[2] * right[3],
    left[1] * right[2] + left[3] * right[3],
    left[0] * right[4] + left[2] * right[5] + left[4],
    left[1] * right[4] + left[3] * right[5] + left[5],
  ];
}

export const IDENTITY_MATRIX = [1, 0, 0, 1, 0, 0];

/**
 * Parse an SVG transform-list into one affine matrix.
 * Supports translate, scale, rotate, skewX/skewY and matrix.
 * @returns {number[]|null} matrix or null when the list is unsupported/invalid
 */
export function parseSvgTransform(value) {
  const text = String(value || '').trim();
  if (!text) return IDENTITY_MATRIX;
  let matrix = IDENTITY_MATRIX;
  const pattern = /(translate|scale|rotate|skewX|skewY|matrix)\s*\(([^)]*)\)/g;
  let consumed = 0;
  let match;
  while ((match = pattern.exec(text))) {
    consumed += match[0].length;
    const args = match[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (args.some((number) => !Number.isFinite(number))) return null;
    switch (match[1]) {
      case 'translate':
        matrix = multiplyMatrix(matrix, [1, 0, 0, 1, args[0] || 0, args[1] || 0]);
        break;
      case 'scale': {
        const sx = args[0] ?? 1;
        const sy = args[1] ?? sx;
        matrix = multiplyMatrix(matrix, [sx, 0, 0, sy, 0, 0]);
        break;
      }
      case 'rotate': {
        const angle = ((args[0] || 0) * Math.PI) / 180;
        const cos = Math.cos(angle), sin = Math.sin(angle);
        const rotation = [cos, sin, -sin, cos, 0, 0];
        if (args.length >= 3) {
          matrix = multiplyMatrix(matrix, [1, 0, 0, 1, args[1], args[2]]);
          matrix = multiplyMatrix(matrix, rotation);
          matrix = multiplyMatrix(matrix, [1, 0, 0, 1, -args[1], -args[2]]);
        } else {
          matrix = multiplyMatrix(matrix, rotation);
        }
        break;
      }
      case 'skewX':
        matrix = multiplyMatrix(matrix, [1, 0, Math.tan(((args[0] || 0) * Math.PI) / 180), 1, 0, 0]);
        break;
      case 'skewY':
        matrix = multiplyMatrix(matrix, [1, Math.tan(((args[0] || 0) * Math.PI) / 180), 0, 1, 0, 0]);
        break;
      case 'matrix':
        if (args.length !== 6) return null;
        matrix = multiplyMatrix(matrix, args);
        break;
      default:
        return null;
    }
  }
  // Reject text containing unsupported function calls or stray characters.
  if (text.replace(pattern, '').replace(/[\s,]/g, '') !== '') return null;
  if (consumed === 0) return null;
  return matrix;
}

/** Apply an affine matrix to one point. */
export function applyMatrixToPoint(matrix, point) {
  return {
    x: matrix[0] * point.x + matrix[2] * point.y + matrix[4],
    y: matrix[1] * point.x + matrix[3] * point.y + matrix[5],
  };
}

const isAxisAligned = (matrix) => Math.abs(matrix[1]) < 1e-9 && Math.abs(matrix[2]) < 1e-9;

/**
 * Apply an affine matrix to a shape's geometry in place (pure w.r.t. the
 * document — mutates only the passed shape). Axis-aligned transforms keep
 * rect/ellipse kinds; rotated/skewed rects convert to paths and ellipses
 * sample to closed paths so geometry stays exact.
 */
export function applyMatrixToShape(shape, matrix) {
  if (!shape || !matrix) return shape;
  if (shape.kind === 'group') {
    for (const child of shape.children || []) applyMatrixToShape(child, matrix);
    return shape;
  }
  const mapPoint = (point) => applyMatrixToPoint(matrix, point);
  const g = shape.geometry;
  switch (shape.kind) {
    case 'rect': {
      if (isAxisAligned(matrix)) {
        const p0 = mapPoint({ x: g.x, y: g.y });
        const p1 = mapPoint({ x: g.x + g.width, y: g.y + g.height });
        g.x = Math.min(p0.x, p1.x);
        g.y = Math.min(p0.y, p1.y);
        g.width = Math.abs(p1.x - p0.x);
        g.height = Math.abs(p1.y - p0.y);
        if (g.rx) g.rx *= Math.abs(matrix[0]);
        if (g.ry) g.ry *= Math.abs(matrix[3]);
        break;
      }
      const corners = [
        mapPoint({ x: g.x, y: g.y }),
        mapPoint({ x: g.x + g.width, y: g.y }),
        mapPoint({ x: g.x + g.width, y: g.y + g.height }),
        mapPoint({ x: g.x, y: g.y + g.height }),
      ];
      shape.kind = 'path';
      shape.geometry = { points: corners, closed: true };
      break;
    }
    case 'ellipse': {
      if (isAxisAligned(matrix)) {
        const center = mapPoint({ x: g.cx, y: g.cy });
        g.cx = center.x;
        g.cy = center.y;
        g.rx *= Math.abs(matrix[0]);
        g.ry *= Math.abs(matrix[3]);
        break;
      }
      const points = Array.from({ length: 64 }, (_, index) => {
        const angle = (index / 64) * Math.PI * 2;
        return mapPoint({ x: g.cx + Math.cos(angle) * g.rx, y: g.cy + Math.sin(angle) * g.ry });
      });
      shape.kind = 'path';
      shape.geometry = { points, closed: true };
      break;
    }
    case 'line':
    case 'path':
      g.points = g.points.map((point) => ({
        ...mapPoint(point),
        ...(point.inHandle ? { inHandle: mapPoint(point.inHandle) } : {}),
        ...(point.outHandle ? { outHandle: mapPoint(point.outHandle) } : {}),
      }));
      break;
    case 'compound':
      g.subpaths = (g.subpaths || []).map((ring) => ({ ...ring, points: ring.points.map(mapPoint) }));
      break;
  }
  return shape;
}
