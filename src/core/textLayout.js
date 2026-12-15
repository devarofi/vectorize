/**
 * Glyph placement for text that does not sit on one straight baseline:
 * area, on-a-path, vertical and individually adjusted (Touch Type) text.
 * The canvas, the exporter and bounds all use this one layout.
 */

import { flattenOutline } from './freeform.js';

let measure = (text, g) => [...text].length * g.fontSize * 0.6;

/** The browser supplies real font metrics; Node keeps the estimate. */
export function setTextMeasurer(fn) { measure = fn; }

export const needsLayout = (g) => Boolean(g.flow || (g.glyphs && Object.keys(g.glyphs).length));

const advance = (ch, g) => measure(ch, g) + (g.letterSpacing || 0);

function wrap(g, width) {
  const lines = [];
  let start = 0;
  const widthOf = (chars) => chars.reduce((sum, ch) => sum + advance(ch, g), 0);
  const chars = [...g.text];
  while (start < chars.length) {
    let end = start;
    while (end < chars.length && chars[end] !== '\n' && widthOf(chars.slice(start, end + 1)) <= width) end += 1;
    if (end < chars.length && chars[end] !== '\n' && chars[end] !== ' ') {
      const space = chars.lastIndexOf(' ', end);
      if (space > start) end = space;
    }
    if (end === start && chars[end] !== '\n') end += 1;
    lines.push({ from: start, chars: chars.slice(start, end) });
    start = chars[end] === ' ' || chars[end] === '\n' ? end + 1 : end;
  }
  return lines;
}

function onPath(g, chars) {
  const { points, closed } = g.flow;
  const flat = flattenOutline(points, closed);
  const line = closed ? [...flat, flat[0]] : flat;
  const lengths = [0];
  for (let i = 1; i < line.length; i += 1) lengths.push(lengths[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y));
  const out = [];
  let travelled = 0;
  chars.forEach((ch, index) => {
    const width = advance(ch, g);
    const middle = travelled + width / 2;
    travelled += width;
    if (middle > lengths.at(-1)) return;
    const i = Math.max(1, lengths.findIndex((length) => length >= middle));
    const a = line[i - 1], b = line[i];
    const t = (middle - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const half = measure(ch, g) / 2;
    out.push({
      ch, index, width: half * 2, size: g.fontSize, rotate: angle * 180 / Math.PI,
      x: a.x + (b.x - a.x) * t - Math.cos(angle) * half, y: a.y + (b.y - a.y) * t - Math.sin(angle) * half,
    });
  });
  return out;
}

/** One entry per visible glyph: { ch, index, x, y, width, size, rotate }. */
export function layoutText(g) {
  const chars = [...(g.text || '')];
  const size = g.fontSize;
  const place = (ch, index, x, y) => ({ ch, index, x, y, width: measure(ch, g), size, rotate: 0 });
  let glyphs = [];
  if (g.flow?.type === 'area') {
    wrap(g, g.flow.width).forEach((line, row) => {
      const baseline = g.y + size * 0.85 + row * size * 1.2;
      if (baseline + size * 0.25 > g.y + g.flow.height) return;
      let x = g.x;
      line.chars.forEach((ch, i) => {
        glyphs.push(place(ch, line.from + i, x, baseline));
        x += advance(ch, g);
      });
    });
  } else if (g.flow?.type === 'path') glyphs = onPath(g, chars);
  else if (g.flow?.type === 'vertical') {
    glyphs = chars.map((ch, i) => place(ch, i, g.x - measure(ch, g) / 2, g.y + i * (size * 1.05 + (g.letterSpacing || 0))));
  } else {
    const total = chars.reduce((sum, ch) => sum + advance(ch, g), 0);
    let x = g.x - (g.anchor === 'middle' ? total / 2 : g.anchor === 'end' ? total : 0);
    glyphs = chars.map((ch, i) => {
      const glyph = place(ch, i, x, g.y);
      x += advance(ch, g);
      return glyph;
    });
  }
  return glyphs.map((glyph) => {
    const change = g.glyphs?.[glyph.index];
    if (!change) return glyph;
    const scale = change.scale || 1;
    return {
      ...glyph, x: glyph.x + (change.dx || 0), y: glyph.y + (change.dy || 0),
      rotate: glyph.rotate + (change.rotate || 0), size: glyph.size * scale, width: glyph.width * scale,
    };
  });
}

/** Corners of one glyph box, rotated about its baseline origin like SVG does. */
export function glyphCorners(glyph) {
  const t = glyph.rotate * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  return [[0, -0.8], [1, -0.8], [1, 0.25], [0, 0.25]].map(([u, v]) => {
    const dx = u * glyph.width, dy = v * glyph.size;
    return { x: glyph.x + dx * c - dy * s, y: glyph.y + dx * s + dy * c };
  });
}
