/** Colour maths shared by Recolor Artwork and the Color Guide. Pure. */
const HEX = /^#([0-9a-f]{6})$/i;

export function hexToHsl(hex) {
  const m = HEX.exec(hex || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0, s = 0;
  if (d) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return { h, s: s * 100, l: l * 100 };
}

export function hslToHex({ h, s, l }) {
  const hh = ((h % 360) + 360) % 360, ss = Math.max(0, Math.min(100, s)) / 100, ll = Math.max(0, Math.min(100, l)) / 100;
  const k = (n) => (n + hh / 30) % 12, a = ss * Math.min(ll, 1 - ll);
  const f = (n) => ll - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}

/** Shift hue (degrees), scale saturation/lightness by percent offsets (-100..100). */
export function adjustColor(hex, { hue = 0, saturation = 0, lightness = 0 } = {}) {
  const hsl = hexToHsl(hex);
  if (!hsl) return hex;
  const scale = (v, pct) => (pct >= 0 ? v + (100 - v) * (pct / 100) : v * (1 + pct / 100));
  return hslToHex({ h: hsl.h + hue, s: scale(hsl.s, saturation), l: scale(hsl.l, lightness) });
}

/** Colour-harmony rules for the Color Guide. */
export function harmony(hex, rule = 'complementary') {
  const hsl = hexToHsl(hex);
  if (!hsl) return [];
  const offsets = {
    complementary: [0, 180], analogous: [-30, 0, 30], triadic: [0, 120, 240],
    'split-complementary': [0, 150, 210], tetradic: [0, 90, 180, 270], monochromatic: null,
  }[rule];
  if (!offsets) return [-30, -15, 0, 15, 30].map((d) => hslToHex({ ...hsl, l: hsl.l + d }));
  return offsets.map((d) => hslToHex({ ...hsl, h: hsl.h + d }));
}

/** Every distinct #rrggbb colour used by fills, strokes and gradient stops of `nodes` (recursive). */
export function collectColors(nodes) {
  const seen = new Map();
  const add = (c) => { if (typeof c === 'string' && HEX.test(c)) seen.set(c.toLowerCase(), true); };
  const visit = (list) => {
    for (const node of list || []) {
      add(node.style?.fill); add(node.style?.stroke);
      for (const stop of node.style?.fillGradient?.stops || []) add(stop.color);
      if (node.children) visit(node.children);
    }
  };
  visit(nodes);
  return [...seen.keys()];
}

/** Rewrite colours of `nodes` in place through `fn(hex) -> hex`. */
export function mapColors(nodes, fn) {
  const m = (c) => (typeof c === 'string' && HEX.test(c) ? fn(c.toLowerCase()) : c);
  const visit = (list) => {
    for (const node of list || []) {
      if (node.style) {
        if (node.style.fill !== undefined) node.style.fill = m(node.style.fill);
        if (node.style.stroke !== undefined) node.style.stroke = m(node.style.stroke);
        for (const stop of node.style.fillGradient?.stops || []) stop.color = m(stop.color);
      }
      if (node.children) visit(node.children);
    }
  };
  visit(nodes);
}

/** Naive RGB -> CMYK percentages (display readout; the document stays RGB). */
export function rgbToCmyk(hex) {
  const m = HEX.exec(hex || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const k = 1 - Math.max(r, g, b);
  if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 };
  const f = (v) => Math.round(((1 - v - k) / (1 - k)) * 100);
  return { c: f(r), m: f(g), y: f(b), k: Math.round(k * 100) };
}

/**
 * Approximate CMYK gamut check (same matrix as the on-canvas soft proof). A colour is
 * flagged when pulling it into the print gamut shifts any channel noticeably.
 */
export const PROOF_MATRIX = [[0.88, 0.09, 0.03, -0.02], [0.06, 0.9, 0.04, -0.02], [0.05, 0.08, 0.87, -0.02]];
export function cmykProofColor(hex) {
  const m = HEX.exec(hex || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const rgb = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  const out = PROOF_MATRIX.map(([a, b, c, d]) => Math.min(1, Math.max(0, a * rgb[0] + b * rgb[1] + c * rgb[2] + d)));
  return { rgb, out, delta: Math.max(...out.map((v, i) => Math.abs(v - rgb[i]))) };
}
export function outOfCmykGamut(hex, threshold = 0.075) {
  const proof = cmykProofColor(hex);
  return proof ? proof.delta > threshold : false;
}
