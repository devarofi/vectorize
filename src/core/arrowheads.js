/**
 * Arrowheads for open paths and lines. Each head is drawn in stroke-weight
 * units, pointing along +x with its base at the end of the line.
 */

export const ARROW_STYLES = ['none', 'triangle', 'open', 'circle', 'square', 'diamond', 'bar'];

const SHAPES = {
  triangle: { d: 'M 0 -2.5 L 4 0 L 0 2.5 Z', filled: true },
  open: { d: 'M -0.2 -2.5 L 3.8 0 L -0.2 2.5', filled: false },
  circle: { d: 'M 0 0 A 2 2 0 1 1 4 0 A 2 2 0 1 1 0 0 Z', filled: true },
  square: { d: 'M 0 -2 L 4 -2 L 4 2 L 0 2 Z', filled: true },
  diamond: { d: 'M 0 0 L 2.5 -2.5 L 5 0 L 2.5 2.5 Z', filled: true },
  bar: { d: 'M 0 -3 L 1 -3 L 1 3 L 0 3 Z', filled: true },
};

/** Only open paths and lines carry arrowheads. */
export function canHaveArrows(shape) {
  return shape?.kind === 'line' || (shape?.kind === 'path' && !shape.geometry.closed && !shape.geometry.widths?.length);
}

/** Active heads of a shape: [{ end: 'start' | 'end', id, attrs, d, filled, scale, color }]. */
export function arrowheadsOf(shape) {
  if (!canHaveArrows(shape) || !shape.style?.stroke || !(Number(shape.style.strokeWidth) > 0)) return [];
  const safe = String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_');
  const scale = Number(shape.style.strokeArrowScale) > 0 ? Number(shape.style.strokeArrowScale) / 100 : 1;
  const color = String(shape.style.stroke).startsWith('url(') ? 'context-stroke' : shape.style.stroke;
  const heads = [];
  for (const end of ['start', 'end']) {
    const type = shape.style[end === 'start' ? 'strokeArrowStart' : 'strokeArrowEnd'];
    const art = SHAPES[type];
    if (!art) continue;
    heads.push({ end, id: `vectorize-arrow-${safe}-${end}`, d: art.d, filled: art.filled, scale, color });
  }
  return heads;
}

/** Marker markup for export. The start head is mirrored, so orient="auto" works everywhere. */
export function arrowMarkerMarkup(head) {
  const flip = head.end === 'start' ? 'scale(-1 1) ' : '';
  const paint = head.filled
    ? `fill="${head.color}" stroke="none"`
    : `fill="none" stroke="${head.color}" stroke-width="1" stroke-linejoin="miter"`;
  return `<marker id="${head.id}" orient="auto" markerUnits="strokeWidth" markerWidth="10" markerHeight="10" refX="0" refY="0" overflow="visible"><path transform="${flip}scale(${head.scale})" d="${head.d}" ${paint}/></marker>`;
}
