/** Swatch model: named colours, optional global flag and group, plus built-in and importable libraries. */
const HEX = /^#[0-9a-f]{6}$/i;

export const LIBRARIES = {
  Basic: { Red: '#e53935', Orange: '#fb8c00', Yellow: '#fdd835', Green: '#43a047', Blue: '#1e88e5', Purple: '#8e24aa', Black: '#111111', White: '#ffffff' },
  Earth: { Clay: '#a0522d', Sand: '#d8b98a', Moss: '#6b7d3a', Bark: '#5b4636', Stone: '#8a8680', Sky: '#9ec5d9' },
  Pastel: { Blush: '#f8c8dc', Mint: '#c1ecd4', Lilac: '#d7c6f0', Butter: '#fdf0b4', Peach: '#fcd5b5', Powder: '#c6def5' },
  Neon: { 'Hot pink': '#ff2d95', Lime: '#b6ff00', Cyan: '#00e5ff', Violet: '#a020ff', 'Signal orange': '#ff6a00' },
  Grayscale: { 'Gray 10': '#1a1a1a', 'Gray 30': '#4d4d4d', 'Gray 50': '#808080', 'Gray 70': '#b3b3b3', 'Gray 90': '#e6e6e6' },
};

let counter = 0;
export const newSwatchId = () => `sw-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function normalizeSwatch(item) {
  if (!item || typeof item.name !== 'string' || !HEX.test(item.color || '')) return null;
  return {
    id: typeof item.id === 'string' && item.id ? item.id.slice(0, 40) : newSwatchId(),
    name: item.name.slice(0, 32),
    color: item.color.toLowerCase(),
    global: item.global === true,
    group: typeof item.group === 'string' && item.group.trim() ? item.group.trim().slice(0, 32) : '',
  };
}

export const normalizeSwatches = (list) => (Array.isArray(list) ? list.map(normalizeSwatch).filter(Boolean).slice(0, 256) : []);

export function libraryToSwatches(name) {
  const lib = LIBRARIES[name];
  return lib ? Object.entries(lib).map(([n, color]) => normalizeSwatch({ name: n, color, group: name })) : [];
}

export function serializeLibrary(swatches, name = 'Vectorize swatches') {
  return JSON.stringify({ format: 'vectorize-swatches', version: 1, name, swatches: swatches.map(({ name: n, color, group }) => ({ name: n, color, group })) }, null, 2);
}

export function parseLibrary(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Not a swatch library'); }
  if (data?.format !== 'vectorize-swatches' || !Array.isArray(data.swatches)) throw new Error('Not a swatch library');
  return normalizeSwatches(data.swatches.map((s) => ({ ...s, id: undefined, global: false })));
}

export function groupSwatches(swatches) {
  const groups = new Map();
  swatches.forEach((s, index) => { const key = s.group || ''; if (!groups.has(key)) groups.set(key, []); groups.get(key).push({ ...s, index }); });
  return [...groups.entries()].sort((a, b) => (a[0] === '' ? -1 : b[0] === '' ? 1 : a[0].localeCompare(b[0])));
}
