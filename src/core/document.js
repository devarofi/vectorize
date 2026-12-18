/**
 * Document data model — plain, serialisable objects only.
 *
 * This module knows nothing about the DOM or Jetz: it is the single source of
 * truth for "what is in the artwork". The store layer wraps these structures
 * in reactive state; the engine renders them; the exporter serialises them.
 */

import { validGuides } from './guides.js';
import { nextId } from './id.js';
import { validEffects } from './effects.js';
import { round } from '../utils/format.js';
import { boxFromCorners, unionAll } from '../utils/geometry.js';
import { glyphCorners, layoutText, needsLayout } from './textLayout.js';

/** Supported primitive kinds. */
export const SHAPE_KINDS = ['rect', 'ellipse', 'line', 'path', 'compound', 'mesh'];

/** Default paint applied to newly created shapes. */
export const DEFAULT_STYLE = Object.freeze({
  fill: '#4f8ef7',
  stroke: '#1e3a8a',
  strokeWidth: 2,
  opacity: 1,
});

/**
 * @typedef {Object} ShapeStyle
 * @property {string|null} fill        CSS colour or null for "none"
 * @property {string|null} stroke      CSS colour or null for "none"
 * @property {number} strokeWidth
 * @property {number} opacity          0..1
 * @property {'butt'|'round'|'square'} [strokeLinecap]
 * @property {'miter'|'round'|'bevel'} [strokeLinejoin]
 * @property {string|null} [strokeDasharray]
 * @property {'normal'|'multiply'|'screen'|'overlay'|'darken'|'lighten'|'color-dodge'|'color-burn'|'difference'|'exclusion'} [blendMode]
 * @property {{type:'linear'|'radial'|'freeform',angle:number,stops:{offset:number,color:string,opacity:number}[],points?:{x:number,y:number,radius:number,color:string,opacity:number}[],background?:string}|null} [fillGradient]
 * @property {{href:string,width:number,height:number,fit?:'cover'|'contain'|'stretch'}|null} [fillImage] embedded raster fill (data URL)
 *
 * @typedef {Object} Shape
 * @property {string} id
 * @property {'rect'|'ellipse'|'line'|'path'} kind
 * @property {string} name              human readable, shown in Layers panel
 * @property {boolean} visible
 * @property {number} [rotation]        rotation metadata in degrees after geometry transforms
 * @property {ShapeStyle} style
 * @property {Object} geometry          kind-specific payload (see below)
 *
 * rect    geometry: { x, y, width, height }
 * ellipse geometry: { cx, cy, rx, ry }
 * line    geometry: { points: [{x,y}, {x,y}] }
 * path    geometry: { points: [{x,y,inHandle?,outHandle?}, ...], closed: boolean }
 * compound geometry: { subpaths: [{ points: [{x,y}, ...], closed: boolean }, ...] }
 *          one fillable object with multiple rings (holes via even-odd fill)
 * group   children: DocumentNode[] (nested group or primitive shape)
 *
 * @typedef {Object} GroupNode
 * @property {string} id
 * @property {'group'} kind
 * @property {string} name
 * @property {boolean} visible
 * @property {boolean} locked
 * @property {(Shape|GroupNode)[]} children
 *
 * @typedef {Shape|GroupNode} DocumentNode
 *
 * @typedef {Object} Layer
 * @property {string} id
 * @property {string} name
 * @property {boolean} visible
 * @property {DocumentNode[]} shapes    bottom-to-top draw order inside layer
 *
 * @typedef {Object} Document
 * @property {string} id
 * @property {string} name
 * @property {number} width             artboard width (world units)
 * @property {number} height            artboard height (world units)
 * @property {Layer[]} layers           bottom-to-top stacking (index 0 = bottom)
 */

/* ------------------------------------------------------------------ */
/* Factories                                                           */
/* ------------------------------------------------------------------ */

function makeStyle(overrides = {}) {
  return { ...DEFAULT_STYLE, ...overrides };
}

/** Create a rectangle shape. */
export function createRect(x, y, width, height, style) {
  return {
    id: nextId('rect'),
    kind: 'rect',
    name: 'Rectangle',
    visible: true,
    style: makeStyle(style),
    geometry: { x: round(x), y: round(y), width: round(width), height: round(height) },
  };
}

/** Create an ellipse from its bounding box. */
export function createEllipse(box, style) {
  const b = box;
  return {
    id: nextId('ellipse'),
    kind: 'ellipse',
    name: 'Ellipse',
    visible: true,
    style: makeStyle(style),
    geometry: {
      cx: round(b.x + b.width / 2),
      cy: round(b.y + b.height / 2),
      rx: round(b.width / 2),
      ry: round(b.height / 2),
      rotation: 0,
    },
  };
}


/** Approximate rendered width of single-line text (font-independent fallback). */
export function estimateTextWidth(text, fontSize, letterSpacing = 0) {
  const chars = String(text || '');
  if (!chars.length) return 0;
  return chars.length * fontSize * 0.6 + Math.max(0, chars.length - 1) * letterSpacing;
}

/** Bounding box of text geometry (uses the measured width when available). */
export function textBox(g) {
  const box = localTextBox(g);
  if (!g.matrix) return box;
  const [a, b, c, d, e, f] = g.matrix;
  return pointsBox([[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => {
    const x = box.x + u * box.width, y = box.y + v * box.height;
    return { x: a * x + c * y + e, y: b * x + d * y + f };
  }));
}

const pointsBox = (points) => unionAll(points.map((p) => ({ x: p.x, y: p.y, width: 0, height: 0 })));

/** Bounds before any transform matrix is applied. */
export function localTextBox(g) {
  if (g.flow?.type === 'area') return { x: g.x, y: g.y, width: g.flow.width, height: g.flow.height };
  if (needsLayout(g)) return pointsBox(layoutText(g).flatMap(glyphCorners)) || { x: g.x, y: g.y, width: 0, height: 0 };
  const size = Number.isFinite(g.fontSize) ? g.fontSize : 16;
  const spacing = Number.isFinite(g.letterSpacing) ? g.letterSpacing : 0;
  const width = Number.isFinite(g.measuredWidth) ? g.measuredWidth : estimateTextWidth(g.text || '', size, spacing);
  const shift = g.anchor === 'middle' ? -width / 2 : g.anchor === 'end' ? -width : 0;
  return { x: g.x + shift, y: g.y - size * 0.8, width, height: size * 1.05 };
}

/**
 * Create a single-line text block. `measuredWidth` is the exact rendered
 * width (browser-measured); an estimate fills the gap outside the DOM.
 */
export function createText(point, opts = {}) {
  const fontSize = Number.isFinite(opts.fontSize) ? opts.fontSize : 48;
  return {
    id: nextId('text'),
    kind: 'text',
    name: String(opts.name || 'Text').slice(0, 80),
    visible: true,
    style: makeStyle({ fill: '#111827', stroke: null, ...opts.style }),
    geometry: {
      x: round(point.x),
      y: round(point.y),
      text: String(opts.content ?? 'Text').slice(0, 200),
      fontFamily: String(opts.fontFamily || 'Arial, Helvetica, sans-serif').slice(0, 120),
      fontSize,
      fontWeight: Number.isFinite(opts.fontWeight) ? opts.fontWeight : 400,
      letterSpacing: Number.isFinite(opts.letterSpacing) ? opts.letterSpacing : 0,
      anchor: ['start', 'middle', 'end'].includes(opts.anchor) ? opts.anchor : 'start',
      ...(Number.isFinite(opts.measuredWidth) ? { measuredWidth: opts.measuredWidth } : {}),
    },
  };
}

/** Create a straight line through two points. */
export function createLine(a, b, style) {
  return {
    id: nextId('line'),
    kind: 'line',
    name: 'Line',
    visible: true,
    style: makeStyle({ fill: null, stroke: '#1e3a8a', ...style }),
    geometry: { points: [ { x: round(a.x), y: round(a.y) }, { x: round(b.x), y: round(b.y) } ] },
  };
}

/**
 * Create a freehand/poly-line path (Pen tool output).
 * @param {{x:number,y:number}[]} points
 * @param {{ closed?: boolean }} opts
 */
export function createPath(points, opts = {}, style) {
  return {
    id: nextId('path'),
    kind: 'path',
    name: 'Path',
    visible: true,
    style: makeStyle({ fill: null, stroke: '#1e3a8a', ...style }),
    geometry: {
      points: points.map((p) => ({
        x: round(p.x), y: round(p.y),
        ...(p.inHandle ? { inHandle: { x: round(p.inHandle.x), y: round(p.inHandle.y) } } : {}),
        ...(p.outHandle ? { outHandle: { x: round(p.outHandle.x), y: round(p.outHandle.y) } } : {}),
        ...(p.mode ? { mode: p.mode } : {}),
      })),
      closed: !!opts.closed,
    },
  };
}

/** Create a layer container. */
export function createLayer(name = 'Layer') {
  return { id: nextId('layer'), name, visible: true, locked: false, template: false, color: '#4f8ef7', shapes: [] };
}

/**
 * Create a compound path: one fillable object made of several closed rings.
 * Rings render with the even-odd fill rule so inner rings become holes.
 * @param {{points:{x:number,y:number}[],closed?:boolean}[]} subpaths
 */
export function createCompound(subpaths, style) {
  return {
    id: nextId('compound'),
    kind: 'compound',
    name: 'Compound Path',
    visible: true,
    style: makeStyle({ fill: '#4f8ef7', stroke: '#1e3a8a', ...style }),
    geometry: {
      subpaths: (subpaths || []).map((ring) => ({
        points: (ring.points || []).map((p) => ({ x: round(p.x), y: round(p.y) })),
        closed: ring.closed !== false,
      })),
    },
  };
}

/** Create an empty document with one layer. */
export function createDocument({ name = 'Untitled', width = 1280, height = 800 } = {}) {
  return {
    id: nextId('doc'),
    name,
    width,
    height,
    layers: [createLayer('Layer 1')],
  };
}

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

/** Page frames; a document without any has one at the origin. */
export function artboardsOf(doc) {
  return doc.artboards?.length ? doc.artboards : [{ x: 0, y: 0, width: doc.width, height: doc.height }];
}

/** Flatten all shapes across layers, preserving bottom-to-top order. */
export function allShapes(doc) {
  const out = [];
  const visit = (nodes, ancestorsVisible = true) => {
    for (const node of nodes || []) {
      const visible = ancestorsVisible && node.visible !== false;
      if (node.kind === 'group') visit(node.children, visible);
      else if (visible) out.push(node);
    }
  };
  for (const layer of doc.layers) if (layer.visible) visit(layer.shapes);
  return out;
}

/** Find a primitive or group and its owning sibling array. */
export function findShape(doc, id) {
  for (let li = 0; li < doc.layers.length; li++) {
    const layer = doc.layers[li];
    const visit = (nodes, parent = null, path = []) => {
      for (let si = 0; si < nodes.length; si++) {
        const node = nodes[si];
        if (node.id === id) return { layer, layerIndex: li, shapeIndex: si, shape: node, parent, siblings: nodes, path };
        if (node.kind === 'group') {
          const found = visit(node.children, node, [...path, node.id]);
          if (found) return found;
        }
      }
      return null;
    };
    const found = visit(layer.shapes);
    if (found) return found;
  }
  return null;
}

/** Axis-aligned world-space bounding box of a single shape. */
export function shapeBounds(shape) {
  if (shape.kind === 'group') return unionAll((shape.children || []).map(shapeBounds)) || { x: 0, y: 0, width: 0, height: 0 };
  const g = shape.geometry;
  switch (shape.kind) {
    case 'rect':
      return { x: g.x, y: g.y, width: g.width, height: g.height };
    case 'text':
      return textBox(g);
    case 'ellipse': {
      const th = (g.rotation || 0) * Math.PI / 180;
      const ex = Math.hypot(g.rx * Math.cos(th), g.ry * Math.sin(th));
      const ey = Math.hypot(g.rx * Math.sin(th), g.ry * Math.cos(th));
      return { x: g.cx - ex, y: g.cy - ey, width: ex * 2, height: ey * 2 };
    }
    case 'line':
    case 'path':
    case 'mesh':
      return unionAll(g.points.flatMap((p) => [p, p.inHandle, p.outHandle].filter(Boolean).map((point) => ({ x: point.x, y: point.y, width: 0, height: 0 })))) || { x: 0, y: 0, width: 0, height: 0 };
    case 'compound':
      return unionAll((g.subpaths || []).flatMap((ring) => ring.points.map((point) => ({ x: point.x, y: point.y, width: 0, height: 0 })))) || { x: 0, y: 0, width: 0, height: 0 };
    default:
      return { x: 0, y: 0, width: 0, height: 0 };
  }
}

/** Bounding box of many shapes (or null when empty). */
export function boundsOf(shapes) {
  return unionAll(shapes.map(shapeBounds));
}

/* ------------------------------------------------------------------ */
/* Pure mutators (operate on a draft copy — used by commands)          */
/* ------------------------------------------------------------------ */

/** Translate a shape's geometry by (dx, dy). Mutates `shape`. */
export function translateShape(shape, dx, dy) {
  if (shape.kind === 'group') { (shape.children || []).forEach((child) => translateShape(child, dx, dy)); return shape; }
  const g = shape.geometry;
  switch (shape.kind) {
    case 'rect':
      g.x = round(g.x + dx);
      g.y = round(g.y + dy);
      break;
    case 'text':
      if (g.matrix) { g.matrix[4] = round(g.matrix[4] + dx); g.matrix[5] = round(g.matrix[5] + dy); break; }
      g.x = round(g.x + dx);
      g.y = round(g.y + dy);
      for (const p of g.flow?.points || []) for (const q of [p, p.inHandle, p.outHandle]) if (q) { q.x = round(q.x + dx); q.y = round(q.y + dy); }
      break;
    case 'ellipse':
      g.cx = round(g.cx + dx);
      g.cy = round(g.cy + dy);
      break;
    case 'line':
    case 'path':
      for (const p of g.points) {
        p.x = round(p.x + dx);
        p.y = round(p.y + dy);
        for (const handle of ['inHandle', 'outHandle']) if (p[handle]) {
          p[handle].x = round(p[handle].x + dx);
          p[handle].y = round(p[handle].y + dy);
        }
      }
      break;
    case 'mesh':
      for (const list of [g.points, g.clip]) for (const p of list) {
        for (const q of [p, p.inHandle, p.outHandle]) if (q) { q.x = round(q.x + dx); q.y = round(q.y + dy); }
      }
      break;
    case 'compound':
      for (const ring of g.subpaths || []) {
        for (const p of ring.points) {
          p.x = round(p.x + dx);
          p.y = round(p.y + dy);
        }
      }
      break;
  }
  return shape;
}

/**
 * Scale a shape so its bounding box becomes `target` (world box).
 * Handles every kind uniformly because each maps to/from a bbox.
 * Mutates `shape`.
 */
export function resizeShapeToBox(shape, target) {
  if (shape.kind === 'group') {
    const src = shapeBounds(shape);
    const sx = src.width === 0 ? 1 : target.width / src.width;
    const sy = src.height === 0 ? 1 : target.height / src.height;
    for (const child of shape.children || []) {
      const bounds = shapeBounds(child);
      resizeShapeToBox(child, {
        x: target.x + (bounds.x - src.x) * sx,
        y: target.y + (bounds.y - src.y) * sy,
        width: bounds.width * sx,
        height: bounds.height * sy,
      });
    }
    return shape;
  }
  const src = shapeBounds(shape);
  const sx = src.width === 0 ? 1 : target.width / src.width;
  const sy = src.height === 0 ? 1 : target.height / src.height;
  const g = shape.geometry;

  switch (shape.kind) {
    case 'text': {
      if (g.matrix) {
        const [a, b, c, d, e, f] = g.matrix;
        const tx = target.x - sx * src.x, ty = target.y - sy * src.y;
        g.matrix = [sx * a, sy * b, sx * c, sy * d, sx * e + tx, sy * f + ty];
        break;
      }
      if (g.flow) {
        const move = (p) => ({ x: round(target.x + (p.x - src.x) * sx), y: round(target.y + (p.y - src.y) * sy) });
        Object.assign(g, move(g));
        if (g.flow.type === 'area') g.flow = { ...g.flow, width: round(g.flow.width * sx), height: round(g.flow.height * sy) };
        else if (g.flow.type === 'path') {
          g.flow.points = g.flow.points.map((p) => ({
            ...move(p), ...(p.inHandle ? { inHandle: move(p.inHandle) } : {}), ...(p.outHandle ? { outHandle: move(p.outHandle) } : {}),
          }));
        } else g.fontSize = round(g.fontSize * sy);
        break;
      }
      g.fontSize = round(g.fontSize * sy);
      if (Number.isFinite(g.letterSpacing)) g.letterSpacing = round(g.letterSpacing * sx);
      if (Number.isFinite(g.measuredWidth)) g.measuredWidth = round(g.measuredWidth * sx);
      const width = textBox(g).width;
      g.x = round(target.x + (g.anchor === 'middle' ? width / 2 : g.anchor === 'end' ? width : 0));
      g.y = round(target.y + g.fontSize * 0.8);
      break;
    }
    case 'rect':
      g.x = round(target.x);
      g.y = round(target.y);
      g.width = round(target.width);
      g.height = round(target.height);
      break;
    case 'ellipse': {
      const rotation = Number(g.rotation || 0);
      if (Math.abs(rotation) > 1e-9 && Math.abs(sx - sy) > 1e-9) {
        // A non-uniform scale turns a rotated ellipse into a shape the primitive
        // cannot express, so bake the exact outline into a polygon path.
        const th = rotation * Math.PI / 180;
        const c = Math.cos(th), s = Math.sin(th);
        shape.kind = 'path';
        shape.geometry = {
          points: Array.from({ length: 64 }, (_, index) => {
            const t = (index / 64) * Math.PI * 2;
            const lx = Math.cos(t) * g.rx, ly = Math.sin(t) * g.ry;
            const x = g.cx + c * lx - s * ly, y = g.cy + s * lx + c * ly;
            return { x: round(target.x + (x - src.x) * sx), y: round(target.y + (y - src.y) * sy) };
          }),
          closed: true,
        };
        break;
      }
      const cx = src.x + src.width / 2;
      const cy = src.y + src.height / 2;
      g.cx = round(target.x + (cx - src.x) * sx);
      g.cy = round(target.y + (cy - src.y) * sy);
      g.rx = round((src.width / 2) * sx);
      g.ry = round((src.height / 2) * sy);
      break;
    }
    case 'line':
    case 'path': {
      const mapPoint = (p) => ({ x: round(target.x + (p.x - src.x) * sx), y: round(target.y + (p.y - src.y) * sy) });
      g.points = g.points.map((p) => ({
        ...mapPoint(p),
        ...(p.inHandle ? { inHandle: mapPoint(p.inHandle) } : {}),
        ...(p.outHandle ? { outHandle: mapPoint(p.outHandle) } : {}),
        ...(p.mode ? { mode: p.mode } : {}),
      }));
      break;
    }
    case 'mesh': {
      const mapPoint = (p) => ({ x: round(target.x + (p.x - src.x) * sx), y: round(target.y + (p.y - src.y) * sy) });
      g.points = g.points.map(mapPoint);
      g.clip = g.clip.map((p) => ({
        ...mapPoint(p),
        ...(p.inHandle ? { inHandle: mapPoint(p.inHandle) } : {}),
        ...(p.outHandle ? { outHandle: mapPoint(p.outHandle) } : {}),
      }));
      break;
    }
    case 'compound': {
      const mapPoint = (p) => ({ x: round(target.x + (p.x - src.x) * sx), y: round(target.y + (p.y - src.y) * sy) });
      g.subpaths = (g.subpaths || []).map((ring) => ({ ...ring, points: ring.points.map(mapPoint) }));
      break;
    }
  }
  return shape;
}

/** Rebuild a rect/ellipse shape from a normalised corner pair. */
export function setShapeFromBox(kind, box, style) {
  return kind === 'ellipse' ? createEllipse(box, style) : createRect(box.x, box.y, box.width, box.height, style);
}


/**
 * Validate untrusted imported Vectorize JSON before it enters the renderer.
 * The document model intentionally accepts only the primitive kinds it can
 * render and hit-test correctly.
 */
export function validateDocument(value) {
  if (value && !validGuides(value.guides)) throw new TypeError('Invalid guides');
  const finite = (number) => Number.isFinite(number);
  const validColor = (color) => color === null || (typeof color === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color));
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' || typeof value.name !== 'string' || !Array.isArray(value.layers) ||
      !finite(value.width) || !finite(value.height) || value.width < 1 || value.height < 1 ||
      value.width > 100000 || value.height > 100000) throw new TypeError('Invalid Vectorize document dimensions or layers');
  const ids = new Set();
  const validateNode = (node) => {
    if (!node || typeof node.id !== 'string' || typeof node.name !== 'string' || typeof node.visible !== 'boolean') throw new TypeError('Invalid object data');
    if (ids.has(node.id)) throw new TypeError('Duplicate document ID');
    ids.add(node.id);
    if (node.kind === 'group') {
      if (!Array.isArray(node.children) || typeof node.locked !== 'boolean') throw new TypeError('Invalid group data');
      if (node.clip != null && typeof node.clip !== 'boolean') throw new TypeError('Invalid group clip state');
      node.children.forEach(validateNode);
      return;
    }
    if (![...SHAPE_KINDS, 'text'].includes(node.kind) || !node.style || !node.geometry) throw new TypeError('Invalid shape data');
    if (node.locked != null && typeof node.locked !== 'boolean') throw new TypeError('Invalid shape lock state');
    if (node.rotation != null && !finite(node.rotation)) throw new TypeError('Invalid shape rotation');
    const style = node.style;
    if (!validColor(style.fill) || !validColor(style.stroke) || !finite(style.strokeWidth) || style.strokeWidth < 0 ||
        !finite(style.opacity) || style.opacity < 0 || style.opacity > 1 ||
        !['butt', 'round', 'square'].includes(style.strokeLinecap || 'butt') ||
        !['miter', 'round', 'bevel'].includes(style.strokeLinejoin || 'miter') ||
        !['none', 'triangle', 'open', 'circle', 'square', 'diamond', 'bar'].includes(style.strokeArrowStart || 'none') ||
        !['none', 'triangle', 'open', 'circle', 'square', 'diamond', 'bar'].includes(style.strokeArrowEnd || 'none') ||
        !finite(style.strokeArrowScale ?? 100) || (style.strokeArrowScale ?? 100) <= 0 ||
        !finite(style.strokeMiterLimit ?? 10) || (style.strokeMiterLimit ?? 10) < 1 ||
        !['center', 'inside', 'outside'].includes(style.strokeAlign || 'center') ||
        !['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'difference', 'exclusion'].includes(style.blendMode || 'normal') ||
        !validEffects(style) ||
        (style.strokeDasharray != null && (typeof style.strokeDasharray !== 'string' || !/^[0-9. ]+$/.test(style.strokeDasharray)))) throw new TypeError('Invalid shape appearance');
    const gradient = style.fillGradient;
    if (gradient != null && (!['linear', 'radial', 'freeform'].includes(gradient.type) || !finite(gradient.angle) ||
        !Array.isArray(gradient.stops) || gradient.stops.length < 2 ||
        gradient.stops.some((stop) => !stop || !finite(stop.offset) || stop.offset < 0 || stop.offset > 1 ||
          !validColor(stop.color) || !finite(stop.opacity ?? 1) || (stop.opacity ?? 1) < 0 || (stop.opacity ?? 1) > 1) ||
        (gradient.type === 'freeform' && (!Array.isArray(gradient.points) || gradient.points.length < 2 || gradient.points.length > 8 ||
          gradient.points.some((point) => !point || !finite(point.x) || point.x < 0 || point.x > 1 || !finite(point.y) || point.y < 0 || point.y > 1 ||
            !validColor(point.color) || !finite(point.opacity ?? 1) || (point.opacity ?? 1) < 0 || (point.opacity ?? 1) > 1 ||
            !finite(point.radius) || point.radius <= 0 || point.radius > 1) ||
          (gradient.background != null && !validColor(gradient.background))))) throw new TypeError('Invalid gradient appearance');
    const pattern = style.fillPattern;
    if (pattern != null && (!['dots', 'stripes', 'crosshatch', 'checker'].includes(pattern.type) || !validColor(pattern.color) || (pattern.background != null && !validColor(pattern.background)) || !finite(pattern.size) || pattern.size < 4 || pattern.size > 256 || !finite(pattern.angle ?? 45) || Math.abs(pattern.angle ?? 45) > 360)) throw new TypeError('Invalid pattern fill');
    const opacityMask = style.opacityMask;
    if (opacityMask != null && (!['linear', 'radial'].includes(opacityMask.type) || !finite(opacityMask.angle ?? 0) || !Array.isArray(opacityMask.stops) || opacityMask.stops.length < 2 || opacityMask.stops.length > 16 || opacityMask.stops.some((stop) => !stop || !finite(stop.offset) || stop.offset < 0 || stop.offset > 1 || !finite(stop.opacity) || stop.opacity < 0 || stop.opacity > 1))) throw new TypeError('Invalid opacity mask');
    const image = style.fillImage;
    if (image != null && (typeof image.href !== 'string' || !/^data:image\/(png|jpe?g|gif|webp|svg\+xml|avif);base64,[A-Za-z0-9+/=]+$/.test(image.href) ||
        image.href.length > 25_000_000 || !finite(image.width) || !finite(image.height) || image.width <= 0 || image.height <= 0 ||
        !['cover', 'contain', 'stretch'].includes(image.fit || 'cover'))) throw new TypeError('Invalid image fill');
    const g = node.geometry;
    if (gradient != null && [gradient.from, gradient.to].some((p) => p != null && (!finite(p.x) || !finite(p.y)))) throw new TypeError('Invalid gradient appearance');
    if (g.widths != null && (!Array.isArray(g.widths) || g.widths.some((s) => !s || !finite(s.t) || !finite(s.width) || s.width < 0))) throw new TypeError('Invalid stroke width profile');
    if (node.kind === 'mesh') {
      const size = (g.rows + 1) * (g.cols + 1);
      if (!Number.isInteger(g.rows) || !Number.isInteger(g.cols) || g.rows < 1 || g.cols < 1 || size > 10000 ||
          !Array.isArray(g.points) || g.points.length !== size || !Array.isArray(g.colors) || g.colors.length !== size ||
          !Array.isArray(g.clip) || [...g.points, ...g.clip].some((p) => !p || !finite(p.x) || !finite(p.y)) ||
          g.colors.some((color) => color === null || !validColor(color))) throw new TypeError('Invalid mesh data');
    }
    const nums = node.kind === 'rect' ? [g.x, g.y, g.width, g.height, g.rx ?? 0, g.ry ?? 0] :
      node.kind === 'ellipse' ? [g.cx, g.cy, g.rx, g.ry] : [];
    if (nums.some((number) => !finite(number)) || (node.kind === 'rect' && (g.width < 0 || g.height < 0 || (g.rx ?? 0) < 0 || (g.ry ?? 0) < 0)) ||
        (node.kind === 'ellipse' && (g.rx < 0 || g.ry < 0))) throw new TypeError('Invalid shape geometry');
    if (node.kind === 'rect' && g.radii !== undefined && (!Array.isArray(g.radii) || g.radii.length !== 4 || g.radii.some((r) => !finite(r) || r < 0))) throw new TypeError('Invalid corner radii');
    if (node.kind === 'line' && (!Array.isArray(g.points) || g.points.length !== 2)) throw new TypeError('Invalid line points');
    if (node.kind === 'path' && (!Array.isArray(g.points) || g.points.length < 2 || typeof g.closed !== 'boolean')) throw new TypeError('Invalid path points');
    if (node.kind === 'line' || node.kind === 'path') {
      if (g.points.some((point) => !point || !finite(point.x) || !finite(point.y))) throw new TypeError('Invalid path coordinates');
    }
    if (node.kind === 'compound') {
      if (!Array.isArray(g.subpaths) || !g.subpaths.length) throw new TypeError('Invalid compound subpaths');
      for (const ring of g.subpaths) {
        if (!ring || !Array.isArray(ring.points) || ring.points.length < 2 || typeof ring.closed !== 'boolean' ||
            ring.points.some((point) => !point || !finite(point.x) || !finite(point.y))) throw new TypeError('Invalid compound ring');
      }
    }
    if (node.kind === 'text') {
      if (!finite(g.x) || !finite(g.y) || typeof g.text !== 'string' || !finite(g.fontSize) || g.fontSize <= 0 ||
          !finite(g.letterSpacing ?? 0) || (g.measuredWidth != null && !finite(g.measuredWidth))) throw new TypeError('Invalid text geometry');
      const flow = g.flow;
      if ((g.matrix != null && (!Array.isArray(g.matrix) || g.matrix.length !== 6 || !g.matrix.every(finite))) ||
          (flow != null && !['area', 'path', 'vertical'].includes(flow.type)) ||
          (flow?.type === 'area' && (!finite(flow.width) || !finite(flow.height))) ||
          (flow?.type === 'path' && (!Array.isArray(flow.points) || flow.points.some((p) => !p || !finite(p.x) || !finite(p.y)))) ||
          (g.glyphs != null && Object.values(g.glyphs).some((c) => !c || [c.dx, c.dy, c.rotate, c.scale].some((v) => v != null && !finite(v))))) {
        throw new TypeError('Invalid text layout');
      }
    }
  };
  for (const layer of value.layers) {
    if (!layer || typeof layer.id !== 'string' || typeof layer.name !== 'string' || typeof layer.visible !== 'boolean' || !Array.isArray(layer.shapes)) throw new TypeError('Invalid layer data');
    if (ids.has(layer.id)) throw new TypeError('Duplicate document ID');
    ids.add(layer.id);
    layer.shapes.forEach(validateNode);
  }
  const frame = (f) => f && typeof f.id === 'string' && typeof f.name === 'string' && [f.x, f.y, f.width, f.height].every(finite) && f.width > 0 && f.height > 0;
  for (const list of [value.artboards, value.slices]) {
    if (list != null && (!Array.isArray(list) || !list.every(frame))) throw new TypeError('Invalid artboard or slice data');
  }
  const grid = value.perspective;
  if (grid != null && ['left', 'right', 'origin', 'top'].some((key) => !finite(grid[key]?.x) || !finite(grid[key]?.y))) throw new TypeError('Invalid perspective grid');
  return cloneDocument(value);
}

/** Deep-clone a document (structuredClone where available). */
export function cloneDocument(doc) {
  if (typeof structuredClone === 'function') return structuredClone(doc);
  return JSON.parse(JSON.stringify(doc));
}

/** Convenience: build a rect from two drag corners. */
export function rectFromDrag(a, b, style) {
  const box = boxFromCorners(a, b);
  return createRect(box.x, box.y, box.width, box.height, style);
}
