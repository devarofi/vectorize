/** Gradient mesh: a grid of coloured points, drawn as small interpolated facets. */

export const meshIndex = (mesh, row, col) => row * (mesh.cols + 1) + col;

const channels = (hex) => {
  const full = hex.length <= 5 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
  return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16));
};
const toHex = (values) => `#${values.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => a + (b - a) * t;
const bilinear = (tl, tr, br, bl, u, v) => mix(mix(tl, tr, u), mix(bl, br, u), v);

/** Flat coloured quads approximating the smooth mesh. */
export function meshFacets(mesh, divisions = 8) {
  const facets = [];
  for (let row = 0; row < mesh.rows; row += 1) {
    for (let col = 0; col < mesh.cols; col += 1) {
      const ids = [meshIndex(mesh, row, col), meshIndex(mesh, row, col + 1), meshIndex(mesh, row + 1, col + 1), meshIndex(mesh, row + 1, col)];
      const [a, b, c, d] = ids.map((i) => mesh.points[i]);
      const colors = ids.map((i) => channels(mesh.colors[i]));
      const at = (u, v) => ({ x: bilinear(a.x, b.x, c.x, d.x, u, v), y: bilinear(a.y, b.y, c.y, d.y, u, v) });
      for (let i = 0; i < divisions; i += 1) {
        for (let j = 0; j < divisions; j += 1) {
          const u0 = i / divisions, u1 = (i + 1) / divisions, v0 = j / divisions, v1 = (j + 1) / divisions;
          const color = toHex([0, 1, 2].map((k) => bilinear(...colors.map((rgb) => rgb[k]), (u0 + u1) / 2, (v0 + v1) / 2)));
          facets.push({ points: [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], color });
        }
      }
    }
  }
  return facets;
}

/** Insert a row and a column of points through the given cell position. */
export function splitMesh(mesh, row, col, u, v) {
  const rows = [], colors = [];
  const lerpColor = (a, b, t) => toHex(channels(a).map((value, k) => mix(value, channels(b)[k], t)));
  for (let r = 0; r <= mesh.rows; r += 1) {
    const points = [], paint = [];
    for (let c = 0; c <= mesh.cols; c += 1) {
      const i = meshIndex(mesh, r, c);
      points.push({ ...mesh.points[i] }); paint.push(mesh.colors[i]);
      if (c === col) {
        const p = mesh.points[i], q = mesh.points[i + 1];
        points.push({ x: mix(p.x, q.x, u), y: mix(p.y, q.y, u) });
        paint.push(lerpColor(mesh.colors[i], mesh.colors[i + 1], u));
      }
    }
    rows.push(points); colors.push(paint);
  }
  rows.splice(row + 1, 0, rows[row].map((p, c) => ({ x: mix(p.x, rows[row + 1][c].x, v), y: mix(p.y, rows[row + 1][c].y, v) })));
  colors.splice(row + 1, 0, colors[row].map((color, c) => lerpColor(color, colors[row + 1][c], v)));
  return { ...mesh, rows: mesh.rows + 1, cols: mesh.cols + 1, points: rows.flat(), colors: colors.flat() };
}
