/**
 * Two-point perspective. A flat drawing is projected onto the wall running
 * from the central edge towards the left or right vanishing point.
 */

export const defaultGrid = (width, height) => ({
  left: { x: width * 0.05, y: height * 0.4 },
  right: { x: width * 0.95, y: height * 0.4 },
  origin: { x: width * 0.5, y: height * 0.85 },
  top: { x: width * 0.5, y: height * 0.2 },
});

const vanishing = (grid, side) => (side < 0 ? grid.left : grid.right);
const depth = (grid, side) => Math.abs(vanishing(grid, side).x - grid.origin.x) || 1;
export const sideOf = (grid, p) => (p.x < grid.origin.x ? -1 : 1);

/** Flat point (measured from the central edge) to its place on a wall. */
export function project(grid, p, side = sideOf(grid, p)) {
  const v = vanishing(grid, side), d = depth(grid, side);
  const along = Math.abs(p.x - grid.origin.x);
  const x = grid.origin.x + side * (d * along) / (along + d);
  const k = (x - grid.origin.x) / (v.x - grid.origin.x || 1);
  return { x, y: p.y + (v.y - p.y) * k };
}

/** Inverse of `project` for points short of the vanishing point. */
export function unproject(grid, q, side = sideOf(grid, q)) {
  const v = vanishing(grid, side), d = depth(grid, side);
  const s = Math.min(Math.abs(q.x - grid.origin.x), d * 0.95);
  const k = (side * s) / (v.x - grid.origin.x || 1);
  return { x: grid.origin.x + side * (d * s) / (d - s), y: (q.y - v.y * k) / (1 - k) };
}

/** Guide lines of the grid for the overlay. */
export function gridLines(grid, steps = 8) {
  const out = [];
  const { origin, top, left, right } = grid;
  for (let i = 0; i <= steps; i += 1) {
    const y = origin.y + ((top.y - origin.y) * i) / steps;
    out.push([{ x: origin.x, y }, left], [{ x: origin.x, y }, right]);
  }
  for (const side of [-1, 1]) {
    const cell = (origin.y - top.y) / steps || 1;
    for (let i = 1; i <= steps; i += 1) {
      const flat = origin.x + side * cell * i;
      out.push([project(grid, { x: flat, y: origin.y }, side), project(grid, { x: flat, y: top.y }, side)]);
    }
  }
  out.push([origin, top], [left, right]);
  return out;
}
