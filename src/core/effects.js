/**
 * Live effects expressed as one CSS filter: Gaussian blur/feather, drop shadow, outer glow,
 * colour adjustments (grayscale, sepia, brightness, contrast, saturation, hue, invert) and film grain.
 */

export const ADJUST_DEFAULTS = Object.freeze({ grayscale: 0, sepia: 0, brightness: 1, contrast: 1, saturate: 1, hue: 0, invert: 0 });
const ADJUST_RANGE = { grayscale: [0, 1], sepia: [0, 1], brightness: [0, 3], contrast: [0, 3], saturate: [0, 4], hue: [-360, 360], invert: [0, 1] };

const rgba = (hex, a) => {
  const n = parseInt(/^#([0-9a-f]{6})$/i.exec(hex || '')?.[1] || '000000', 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** Data-URI SVG filter adding monochrome film grain (clipped to the object's alpha). */
export function grainFilterUrl(amount = 0.3, size = 1) {
  const k = Math.round(Math.min(1, Math.max(0, amount)) * 100) / 100;
  const freq = Math.round((0.9 / Math.max(0.25, Math.min(8, size))) * 1000) / 1000;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg'><filter id='g' x='0' y='0' width='100%25' height='100%25' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='2' seed='3' result='n'/><feColorMatrix in='n' type='matrix' values='0.33 0.33 0.33 0 0  0.33 0.33 0.33 0 0  0.33 0.33 0.33 0 0  0 0 0 0 1' result='m'/><feComposite in='SourceGraphic' in2='m' operator='arithmetic' k1='0' k2='1' k3='${k}' k4='${-k / 2}' result='c'/><feComposite in='c' in2='SourceGraphic' operator='in'/></filter></svg>`;
  return `url("data:image/svg+xml;utf8,${svg.replace(/#/g, '%23').replace(/"/g, "'")}#g")`;
}


/** @param {{blur?:number, shadow?:{dx:number,dy:number,blur:number,color:string,opacity:number}|null}} style */
export function filterCss(style = {}) {
  const parts = [];
  const blur = Number(style.blur);
  if (Number.isFinite(blur) && blur > 0) parts.push(`blur(${Math.round(blur * 100) / 100}px)`);
  const s = style.shadow;
  if (s && (s.dx || s.dy || s.blur)) {
    const hex = /^#([0-9a-f]{6})$/i.exec(s.color || '#000000')?.[1] || '000000';
    const n = parseInt(hex, 16);
    const a = Math.min(1, Math.max(0, s.opacity ?? 0.5));
    parts.push(`drop-shadow(${s.dx || 0}px ${s.dy || 0}px ${Math.max(0, s.blur || 0)}px rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a}))`);
  }
  const glow = style.glow;
  if (glow && glow.radius > 0) {
    const a = Math.min(1, Math.max(0, glow.opacity ?? 0.8));
    parts.push(`drop-shadow(0px 0px ${glow.radius}px ${rgba(glow.color, a)})`, `drop-shadow(0px 0px ${glow.radius / 2}px ${rgba(glow.color, a)})`);
  }
  const adj = style.adjust;
  if (adj) {
    const v = { ...ADJUST_DEFAULTS, ...adj };
    if (v.grayscale) parts.push(`grayscale(${v.grayscale})`);
    if (v.sepia) parts.push(`sepia(${v.sepia})`);
    if (v.brightness !== 1) parts.push(`brightness(${v.brightness})`);
    if (v.contrast !== 1) parts.push(`contrast(${v.contrast})`);
    if (v.saturate !== 1) parts.push(`saturate(${v.saturate})`);
    if (v.hue) parts.push(`hue-rotate(${v.hue}deg)`);
    if (v.invert) parts.push(`invert(${v.invert})`);
  }
  if (style.grain && style.grain.amount > 0) parts.push(grainFilterUrl(style.grain.amount, style.grain.size));
  return parts.length ? `filter:${parts.join(' ')};` : '';
}

export function validEffects(style = {}) {
  const ok = (v) => Number.isFinite(v);
  if (style.blur != null && (!ok(style.blur) || style.blur < 0 || style.blur > 500)) return false;
  const s = style.shadow;
  if (s != null) {
    if (typeof s !== 'object' || !ok(s.dx ?? 0) || !ok(s.dy ?? 0) || !ok(s.blur ?? 0) || s.blur < 0) return false;
    if (s.color != null && !/^#[0-9a-f]{6}$/i.test(s.color)) return false;
    if (s.opacity != null && (!ok(s.opacity) || s.opacity < 0 || s.opacity > 1)) return false;
  }
  const g = style.glow;
  if (g != null && (typeof g !== 'object' || !ok(g.radius) || g.radius < 0 || g.radius > 200 || (g.color != null && !/^#[0-9a-f]{6}$/i.test(g.color)) || (g.opacity != null && (!ok(g.opacity) || g.opacity < 0 || g.opacity > 1)))) return false;
  const a = style.adjust;
  if (a != null) {
    if (typeof a !== 'object') return false;
    for (const [key, value] of Object.entries(a)) { const range = ADJUST_RANGE[key]; if (!range || !ok(value) || value < range[0] || value > range[1]) return false; }
  }
  const gr = style.grain;
  if (gr != null && (typeof gr !== 'object' || !ok(gr.amount) || gr.amount < 0 || gr.amount > 1 || (gr.size != null && (!ok(gr.size) || gr.size < 0.25 || gr.size > 8)))) return false;
  return true;
}
