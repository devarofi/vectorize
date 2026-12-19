/** Helpers for turning SVG path data and paint into PDF operators (pure, testable). */

const fx = (v) => (Math.round(v * 1000) / 1000).toString();

/** Parse SVG path data; returns operators or null when it uses commands we do not support (arcs, smooth curves). */
export function pathDataToPdf(d) {
  const tokens = String(d || '').match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi);
  if (!tokens) return '';
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, out = '';
  const num = () => Number(tokens[i++]);
  const isCmd = (t) => /^[a-zA-Z]$/.test(t);
  while (i < tokens.length) {
    if (isCmd(tokens[i])) cmd = tokens[i++];
    else if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l';
    const rel = cmd === cmd.toLowerCase();
    switch (cmd.toUpperCase()) {
      case 'M': { const nx = num(), ny = num(); x = rel ? x + nx : nx; y = rel ? y + ny : ny; sx = x; sy = y; out += `${fx(x)} ${fx(y)} m\n`; break; }
      case 'L': { const nx = num(), ny = num(); x = rel ? x + nx : nx; y = rel ? y + ny : ny; out += `${fx(x)} ${fx(y)} l\n`; break; }
      case 'H': { const nx = num(); x = rel ? x + nx : nx; out += `${fx(x)} ${fx(y)} l\n`; break; }
      case 'V': { const ny = num(); y = rel ? y + ny : ny; out += `${fx(x)} ${fx(y)} l\n`; break; }
      case 'C': {
        const a = [num(), num(), num(), num(), num(), num()].map((v, k) => (rel ? v + (k % 2 ? y : x) : v));
        out += `${a.map(fx).join(' ')} c\n`; x = a[4]; y = a[5]; break;
      }
      case 'Q': {
        const q = [num(), num(), num(), num()].map((v, k) => (rel ? v + (k % 2 ? y : x) : v));
        const c1 = [x + (2 / 3) * (q[0] - x), y + (2 / 3) * (q[1] - y)];
        const c2 = [q[2] + (2 / 3) * (q[0] - q[2]), q[3] + (2 / 3) * (q[1] - q[3])];
        out += `${[...c1, ...c2, q[2], q[3]].map(fx).join(' ')} c\n`; x = q[2]; y = q[3]; break;
      }
      case 'Z': out += 'h\n'; x = sx; y = sy; break;
      default: return null;
    }
  }
  return out;
}

const KAPPA = 0.5522847498;
export function ellipseToPdf(cx, cy, rx, ry) {
  const kx = rx * KAPPA, ky = ry * KAPPA;
  return `${fx(cx + rx)} ${fx(cy)} m\n`
    + `${fx(cx + rx)} ${fx(cy + ky)} ${fx(cx + kx)} ${fx(cy + ry)} ${fx(cx)} ${fx(cy + ry)} c\n`
    + `${fx(cx - kx)} ${fx(cy + ry)} ${fx(cx - rx)} ${fx(cy + ky)} ${fx(cx - rx)} ${fx(cy)} c\n`
    + `${fx(cx - rx)} ${fx(cy - ky)} ${fx(cx - kx)} ${fx(cy - ry)} ${fx(cx)} ${fx(cy - ry)} c\n`
    + `${fx(cx + kx)} ${fx(cy - ry)} ${fx(cx + rx)} ${fx(cy - ky)} ${fx(cx + rx)} ${fx(cy)} c\nh\n`;
}

export function rectToPdf(x, y, w, h) { return `${fx(x)} ${fx(y)} ${fx(w)} ${fx(h)} re\n`; }

/** '#rgb'/'#rrggbb'/rgb()/named basics -> [r,g,b] 0..1, or null for none/unsupported. */
export function parseColor(value) {
  if (!value || value === 'none' || value === 'transparent') return null;
  let m = /^#([0-9a-f]{3})$/i.exec(value);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16) / 255);
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value);
  if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255); }
  m = /^rgba?\(([^)]+)\)/i.exec(value);
  if (m) return m[1].split(',').slice(0, 3).map((v) => Number(v) / 255);
  return null;
}

export const colorOps = (rgb, stroke) => `${rgb.map(fx).join(' ')} ${stroke ? 'RG' : 'rg'}\n`;
export { fx };
