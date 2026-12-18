/** Small, profile-agnostic HSL hue operations for artwork recolouring. */
function parseHex(value) {
  if (typeof value !== 'string') return null;
  let hex = value.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) hex = hex.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}
function toHsl([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  const l = (max + min) / 2;
  if (!delta) return [0, 0, l];
  const s = delta / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return [((h * 60) + 360) % 360, s, l];
}
function toHex([h, s, l]) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  const rgb = h < 60 ? [c,x,0] : h < 120 ? [x,c,0] : h < 180 ? [0,c,x] : h < 240 ? [0,x,c] : h < 300 ? [x,0,c] : [c,0,x];
  return '#' + rgb.map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}
export function rotateHue(color, degrees) {
  const rgb = parseHex(color); if (!rgb || !Number.isFinite(degrees)) return color;
  const [h, s, l] = toHsl(rgb); return toHex([((h + degrees) % 360 + 360) % 360, s, l]);
}
export function recolorNode(node, degrees) {
  if (!node || typeof node !== 'object') return;
  if (node.kind === 'group') { (node.children || []).forEach((child) => recolorNode(child, degrees)); return; }
  const style = node.style || {};
  if (style.fill) style.fill = rotateHue(style.fill, degrees);
  if (style.stroke) style.stroke = rotateHue(style.stroke, degrees);
  if (style.fillGradient?.stops) style.fillGradient.stops.forEach((stop) => { stop.color = rotateHue(stop.color, degrees); });
  if (style.fillGradient?.points) style.fillGradient.points.forEach((point) => { point.color = rotateHue(point.color, degrees); });
  if (style.fillGradient?.background) style.fillGradient.background = rotateHue(style.fillGradient.background, degrees);
  if (style.fillPattern) { style.fillPattern.color = rotateHue(style.fillPattern.color, degrees); if (style.fillPattern.background) style.fillPattern.background = rotateHue(style.fillPattern.background, degrees); }
  if (node.kind === 'mesh' && Array.isArray(node.geometry?.colors)) node.geometry.colors = node.geometry.colors.map((color) => rotateHue(color, degrees));
}