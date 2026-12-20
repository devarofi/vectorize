/** Procedural pattern fills (dots, stripes, grid, checker, crosshatch). Shared by canvas and SVG export. */
export const PATTERN_TYPES = ['dots', 'stripes', 'grid', 'checker', 'crosshatch'];

/** Custom tile patterns carry their own artwork; the SVG serializer registers itself here to avoid a cycle. */
let tileRenderer = null;
export function setTileRenderer(fn) { tileRenderer = fn; }
const finiteNum = Number.isFinite;
function validTile(p) {
  return p.type === 'tile' && finiteNum(p.width) && finiteNum(p.height) && p.width >= 1 && p.height >= 1 && p.width <= 5000 && p.height <= 5000 &&
    Array.isArray(p.shapes) && p.shapes.length >= 1 && p.shapes.length <= 300 && (p.angle == null || finiteNum(p.angle));
}

const HEX = /^#[0-9a-fA-F]{3,8}$/;

export function validPattern(p) {
  if (p != null && p.type === 'tile') return validTile(p);
  return p != null && PATTERN_TYPES.includes(p.type) &&
    Number.isFinite(p.size) && p.size >= 2 && p.size <= 500 &&
    typeof p.color === 'string' && HEX.test(p.color) &&
    (p.background == null || (typeof p.background === 'string' && HEX.test(p.background))) &&
    (p.angle == null || Number.isFinite(p.angle)) &&
    (p.thickness == null || (Number.isFinite(p.thickness) && p.thickness > 0 && p.thickness <= 1));
}

export function normalizePattern(p = {}) {
  if (p.type === 'tile' && validTile(p)) return { type: 'tile', width: p.width, height: p.height, shapes: p.shapes, angle: Number.isFinite(p.angle) ? p.angle : 0 };
  return {
    type: PATTERN_TYPES.includes(p.type) ? p.type : 'dots',
    size: Math.min(500, Math.max(2, Number(p.size) || 12)),
    color: HEX.test(p.color || '') ? p.color : '#000000',
    background: p.background && HEX.test(p.background) ? p.background : null,
    angle: Number.isFinite(p.angle) ? p.angle : 0,
    thickness: Number.isFinite(p.thickness) ? Math.min(1, Math.max(0.02, p.thickness)) : 0.3,
  };
}

const n = (v) => Math.round(v * 1000) / 1000;

/** Attributes of the <pattern> element. */
export function patternAttrs(pattern) {
  const p = normalizePattern(pattern);
  return {
    patternUnits: 'userSpaceOnUse', width: n(p.type === 'tile' ? p.width : p.size), height: n(p.type === 'tile' ? p.height : p.size),
    ...(p.angle ? { patternTransform: `rotate(${n(p.angle)})` } : {}),
  };
}

/** Inner SVG markup of the pattern tile. */
export function patternInner(pattern) {
  const p = normalizePattern(pattern);
  if (p.type === 'tile') return tileRenderer ? tileRenderer(p) : '';
  const s = p.size, t = n(s * p.thickness), c = p.color;
  const bg = p.background ? `<rect width="${n(s)}" height="${n(s)}" fill="${p.background}"/>` : '';
  let body = '';
  if (p.type === 'dots') body = `<circle cx="${n(s / 2)}" cy="${n(s / 2)}" r="${n(Math.max(0.5, s * p.thickness / 2))}" fill="${c}"/>`;
  else if (p.type === 'stripes') body = `<rect width="${n(s)}" height="${t}" fill="${c}"/>`;
  else if (p.type === 'grid') body = `<rect width="${n(s)}" height="${t}" fill="${c}"/><rect width="${t}" height="${n(s)}" fill="${c}"/>`;
  else if (p.type === 'checker') body = `<rect width="${n(s / 2)}" height="${n(s / 2)}" fill="${c}"/><rect x="${n(s / 2)}" y="${n(s / 2)}" width="${n(s / 2)}" height="${n(s / 2)}" fill="${c}"/>`;
  else body = `<path d="M0 0L${n(s)} ${n(s)}M${n(s)} 0L0 ${n(s)}" stroke="${c}" stroke-width="${t}" fill="none"/>`;
  return bg + body;
}

export function patternMarkup(id, pattern) {
  const a = patternAttrs(pattern);
  const attrs = Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(' ');
  return `<pattern id="${id}" ${attrs}>${patternInner(pattern)}</pattern>`;
}
