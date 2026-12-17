/** Live effects (Gaussian blur / feather and drop shadow) expressed as a CSS filter. */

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
  return true;
}
