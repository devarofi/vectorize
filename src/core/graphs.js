/** Chart artwork: turns a small data table into ordinary document shapes. */

import { createLine, createPath, createRect, createText, createEllipse } from './document.js';
import { nextId } from './id.js';

export const PALETTE = ['#4f8ef7', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'];

/**
 * Series are separated by ";" and values by ",". Scatter values are x:y pairs.
 * @returns {number[][] | {x:number,y:number}[][] | null}
 */
export function parseData(text, type) {
  const series = String(text || '').split(/[;\n]/).map((row) => row.split(',').map((v) => v.trim()).filter(Boolean)).filter((row) => row.length).slice(0, 8);
  const parsed = series.map((row) => row.slice(0, 40).map((value) => {
    if (type !== 'scatter') return Number(value);
    const [x, y] = value.split(':').map(Number);
    return { x, y };
  }));
  const valid = (v) => (type === 'scatter' ? Number.isFinite(v.x) && Number.isFinite(v.y) : Number.isFinite(v));
  return parsed.length && parsed.every((row) => row.every(valid)) ? parsed : null;
}

const paint = (color, extra = {}) => ({ fill: color, stroke: null, strokeWidth: 0, ...extra });
const pen = (color, width = 1) => ({ fill: null, stroke: color, strokeWidth: width });
const label = (x, y, content, anchor = 'middle') => createText({ x, y }, { content, fontSize: 11, anchor, style: { fill: '#374151' } });
const nice = (v) => {
  const step = 10 ** Math.floor(Math.log10(v || 1));
  return Math.ceil(v / step) * step || 1;
};

function axes(box, max, horizontal) {
  const out = [];
  for (let i = 0; i <= 4; i += 1) {
    const value = String(Math.round((max * i / 4) * 100) / 100);
    if (horizontal) {
      const x = box.x + (box.width * i) / 4;
      out.push(createLine({ x, y: box.y }, { x, y: box.y + box.height }, pen('#e5e7eb')), label(x, box.y + box.height + 14, value));
    } else {
      const y = box.y + box.height - (box.height * i) / 4;
      out.push(createLine({ x: box.x, y }, { x: box.x + box.width, y }, pen('#e5e7eb')), label(box.x - 6, y + 4, value, 'end'));
    }
  }
  out.push(createLine({ x: box.x, y: box.y }, { x: box.x, y: box.y + box.height }, pen('#6b7280')));
  out.push(createLine({ x: box.x, y: box.y + box.height }, { x: box.x + box.width, y: box.y + box.height }, pen('#6b7280')));
  return out;
}

const circlePoint = (c, r, a) => ({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r });

function bars(data, box, { stacked, horizontal }) {
  const count = Math.max(...data.map((row) => row.length));
  const totals = Array.from({ length: count }, (_, i) => data.reduce((sum, row) => sum + Math.max(0, row[i] || 0), 0));
  const max = nice(stacked ? Math.max(...totals) : Math.max(0, ...data.flat()));
  const out = axes(box, max, horizontal);
  const slot = (horizontal ? box.height : box.width) / count;
  const thickness = (slot * 0.75) / (stacked ? 1 : data.length);
  for (let i = 0; i < count; i += 1) {
    let base = 0;
    data.forEach((row, s) => {
      const size = (Math.max(0, row[i] || 0) / max) * (horizontal ? box.width : box.height);
      const offset = i * slot + slot * 0.125 + (stacked ? 0 : s * thickness);
      out.push(horizontal
        ? createRect(box.x + base, box.y + offset, size, thickness, paint(PALETTE[s]))
        : createRect(box.x + offset, box.y + box.height - base - size, thickness, size, paint(PALETTE[s])));
      if (stacked) base += size;
    });
    const middle = (i + 0.5) * slot;
    out.push(horizontal ? label(box.x - 6, box.y + middle + 4, String(i + 1), 'end') : label(box.x + middle, box.y + box.height + 14, String(i + 1)));
  }
  return out;
}

function lines(data, box, area) {
  const count = Math.max(2, ...data.map((row) => row.length));
  const running = Array(count).fill(0);
  const rows = data.map((row) => (area ? running.map((v, i) => (running[i] = v + Math.max(0, row[i] || 0))).slice() : row));
  const max = nice(Math.max(0, ...rows.flat()));
  const at = (v, i) => ({ x: box.x + (box.width * i) / (count - 1), y: box.y + box.height - (Math.max(0, v) / max) * box.height });
  const out = axes(box, max, false);
  if (area) {
    // Largest total first, so each smaller band paints over it.
    [...rows.keys()].reverse().forEach((s) => out.push(createPath(
      [...rows[s].map(at), { x: box.x + box.width, y: box.y + box.height }, { x: box.x, y: box.y + box.height }], { closed: true }, paint(PALETTE[s]),
    )));
  } else {
    rows.forEach((row, s) => {
      const points = row.map(at);
      if (points.length > 1) out.push(createPath(points, {}, pen(PALETTE[s], 2)));
      points.forEach((p) => out.push(createEllipse({ x: p.x - 3, y: p.y - 3, width: 6, height: 6 }, paint(PALETTE[s]))));
    });
  }
  for (let i = 0; i < count; i += 1) out.push(label(at(0, i).x, box.y + box.height + 14, String(i + 1)));
  return out;
}

function scatter(data, box) {
  const flat = data.flat();
  const maxX = nice(Math.max(0, ...flat.map((p) => p.x))), maxY = nice(Math.max(0, ...flat.map((p) => p.y)));
  const out = axes(box, maxY, false);
  for (let i = 0; i <= 4; i += 1) out.push(label(box.x + (box.width * i) / 4, box.y + box.height + 14, String((maxX * i) / 4)));
  data.forEach((row, s) => row.forEach((p) => {
    const x = box.x + (Math.max(0, p.x) / maxX) * box.width, y = box.y + box.height - (Math.max(0, p.y) / maxY) * box.height;
    out.push(createEllipse({ x: x - 4, y: y - 4, width: 8, height: 8 }, paint(PALETTE[s])));
  }));
  return out;
}

function pie(data, box) {
  const values = data[0].map((v) => Math.max(0, v));
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const radius = Math.min(box.width, box.height) / 2;
  let angle = -Math.PI / 2;
  return values.flatMap((value, i) => {
    if (!value) return [];
    const sweep = (value / total) * Math.PI * 2;
    const steps = Math.max(2, Math.ceil(sweep / 0.08));
    const rim = Array.from({ length: steps + 1 }, (_, k) => circlePoint(centre, radius, angle + (sweep * k) / steps));
    const points = sweep >= Math.PI * 2 - 1e-6 ? rim.slice(0, -1) : [centre, ...rim];
    const at = circlePoint(centre, radius * 0.65, angle + sweep / 2);
    angle += sweep;
    return [createPath(points, { closed: true }, paint(PALETTE[i % PALETTE.length], { stroke: '#ffffff', strokeWidth: 1 })),
      label(at.x, at.y + 4, `${Math.round((value / total) * 100)}%`)];
  });
}

function radar(data, box) {
  const count = Math.max(3, ...data.map((row) => row.length));
  const max = nice(Math.max(0, ...data.flat()));
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const radius = Math.min(box.width, box.height) / 2;
  const angle = (i) => -Math.PI / 2 + (i * Math.PI * 2) / count;
  const ring = (r) => createPath(Array.from({ length: count }, (_, i) => circlePoint(centre, r, angle(i))), { closed: true }, pen('#e5e7eb'));
  return [
    ...[0.25, 0.5, 0.75, 1].map((f) => ring(radius * f)),
    ...Array.from({ length: count }, (_, i) => createLine(centre, circlePoint(centre, radius, angle(i)), pen('#d1d5db'))),
    ...Array.from({ length: count }, (_, i) => { const p = circlePoint(centre, radius + 12, angle(i)); return label(p.x, p.y + 4, String(i + 1)); }),
    ...data.map((row, s) => createPath(
      Array.from({ length: count }, (_, i) => circlePoint(centre, (Math.max(0, row[i] || 0) / max) * radius, angle(i))), { closed: true }, pen(PALETTE[s], 2),
    )),
  ];
}

export const GRAPH_TYPES = {
  column: (d, b) => bars(d, b, {}),
  stackedColumn: (d, b) => bars(d, b, { stacked: true }),
  bar: (d, b) => bars(d, b, { horizontal: true }),
  stackedBar: (d, b) => bars(d, b, { stacked: true, horizontal: true }),
  line: (d, b) => lines(d, b, false),
  area: (d, b) => lines(d, b, true),
  scatter,
  pie,
  radar,
};

/** A group that remembers its data, so it can be edited or retyped later. */
export function makeGraph(type, source, box) {
  const data = parseData(source, type);
  if (!data) return null;
  return {
    id: nextId('group'), kind: 'group', name: 'Graph', visible: true, locked: false,
    graph: { type, data: String(source), box: { ...box } }, children: GRAPH_TYPES[type](data, box),
  };
}
