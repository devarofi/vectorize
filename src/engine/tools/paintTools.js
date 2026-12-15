/** Flare, Blob Brush, Gradient, Mesh and the two Live Paint tools. */

import { booleanOp, flattenPathPoints, pointInRings, ringComponents, shapeToRings, splitPolylines } from '../../core/booleans.js';
import { capsule, flattenOutline, shapeToPath, simplifyPoints } from '../../core/freeform.js';
import { createCompound, createEllipse, createPath, shapeBounds, translateShape } from '../../core/document.js';
import { regionKeyOf, regionsFromSegments } from '../../core/regions.js';
import { meshIndex, splitMesh } from '../../core/mesh.js';
import { snapAngle, SHIFT_ROTATE_STEP } from '../../core/constraints.js';
import { nextId } from '../../core/id.js';
import { distance, hitLeaf, leaves, targetsAt } from './shared.js';

const group = (name, children) => ({ id: nextId('group'), kind: 'group', name, visible: true, locked: false, children });

/* Flare --------------------------------------------------------------- */

const glow = (color, inner) => ({
  type: 'radial', angle: 0,
  stops: [{ offset: 0, color: '#ffffff', opacity: inner }, { offset: 0.5, color, opacity: inner * 0.6 }, { offset: 1, color, opacity: 0 }],
});

export function makeFlare(center, radius, angle) {
  const disc = (at, r, paint, name) => Object.assign(
    createEllipse({ x: at.x - r, y: at.y - r, width: r * 2, height: r * 2 }, { stroke: null, ...paint }), { name },
  );
  const rays = Array.from({ length: 16 }, (_, i) => {
    const t = angle + (i * Math.PI) / 8, length = radius * (i % 2 ? 1.1 : 1.8);
    return createPath([center, { x: center.x + Math.cos(t) * length, y: center.y + Math.sin(t) * length }], {}, { stroke: '#fde68a', strokeWidth: 1, fill: null, opacity: 0.8 });
  });
  const rings = [1.8, 2.7, 3.4].map((far, i) => disc(
    { x: center.x + Math.cos(angle) * radius * far, y: center.y + Math.sin(angle) * radius * far },
    radius * [0.28, 0.16, 0.4][i], { fill: '#fdba74', opacity: 0.35 }, 'Flare ring',
  ));
  return group('Flare', [
    disc(center, radius, { fill: '#fde68a', fillGradient: glow('#fbbf24', 0.8) }, 'Halo'),
    ...rays, ...rings,
    disc(center, radius * 0.35, { fill: '#ffffff', fillGradient: glow('#fef3c7', 1) }, 'Centre'),
  ]);
}

const flare = {
  down(ctx, start) {
    let made = null;
    const build = (p) => makeFlare(start, Math.max(4, distance(start, p)), Math.atan2(p.y - start.y, p.x - start.x));
    return {
      move(p) { made = build(p); ctx.preview([], [made]); },
      up() {
        made ||= build({ x: start.x + 50, y: start.y + 30 });
        ctx.store.applyNodes('Add flare', { add: [made], select: [made.id] });
      },
      cancel: () => ctx.clearPreview(),
    };
  },
};

/* Blob brush ---------------------------------------------------------- */

const fromRings = (rings, style, name) => Object.assign(
  rings.length === 1
    ? createPath(rings[0], { closed: true }, style)
    : createCompound(rings.map((points) => ({ points, closed: true })), style),
  { name },
);

function sweep(trail, radius) {
  const ends = trail.length === 1 ? [[trail[0], trail[0]]] : trail.slice(1).map((p, i) => [trail[i], p]);
  return ends.reduce((rings, [a, b], i) => {
    const next = [capsule(a, b, radius, i)];
    return rings ? booleanOp('unite', rings, next) : next;
  }, null);
}

const blobBrush = {
  hotkey: 'Shift+b',
  brush: 10,
  down(ctx, start) {
    const trail = [start];
    const color = () => {
      const current = ctx.store.currentStyle.peek();
      return current.fill || current.stroke || '#4f8ef7';
    };
    return {
      move(p) { trail.push(p); ctx.overlay([{ type: 'poly', points: trail.length > 1 ? trail : [p, p], cls: 'strong' }]); },
      up() {
        ctx.overlay([]);
        let rings = sweep(simplifyPoints(trail, Math.max(0.5, ctx.radius / 8)), ctx.radius);
        const fill = color();
        const replace = new Map();
        // Paint of the same colour that overlaps melts into one blob.
        for (const shape of ctx.store.selectableShapes()) {
          if (!shape.blob || shape.style.fill !== fill) continue;
          const other = shapeToRings(shape);
          if (!other.ok || !booleanOp('intersect', other.rings, rings).length) continue;
          rings = booleanOp('unite', other.rings, rings);
          replace.set(shape.id, null);
        }
        const made = ringComponents(rings).map((part) => ({ ...fromRings(part, { fill, stroke: null }, 'Blob'), blob: true }));
        ctx.store.applyNodes('Blob brush', { replace, add: made });
        ctx.store.clearSelection();
      },
      cancel: () => ctx.overlay([]),
    };
  },
};

/* Gradient ------------------------------------------------------------ */

const clamp = (v) => Math.round(v * 1000) / 1000;

/** Annotator end points of a shape's gradient in world space. */
function gradientLine(shape) {
  const gradient = shape.style.fillGradient;
  if (!gradient) return null;
  const box = shapeBounds(shape);
  const world = (p) => ({ x: box.x + p.x * box.width, y: box.y + p.y * box.height });
  if (gradient.from && gradient.to) return [world(gradient.from), world(gradient.to)];
  if (gradient.type === 'radial') return [world({ x: 0.5, y: 0.5 }), world({ x: 1, y: 0.5 })];
  const a = (gradient.angle || 0) * Math.PI / 180;
  return [world({ x: 0.5 - Math.cos(a) / 2, y: 0.5 - Math.sin(a) / 2 }), world({ x: 0.5 + Math.cos(a) / 2, y: 0.5 + Math.sin(a) / 2 })];
}

const paintable = (shape) => shape.kind !== 'mesh' && shape.kind !== 'line';

const gradient = {
  hotkey: 'g',
  overlay(ctx) {
    return leaves(ctx.store.selectedNodes()).filter((s) => s.style.fillGradient).flatMap((shape) => {
      const [a, b] = gradientLine(shape);
      return [{ type: 'line', a, b, cls: 'strong' }, ...shape.style.fillGradient.stops.map((stop) => ({
        type: 'circle', r: 6, cls: 'handle-dot', fill: stop.color,
        at: { x: a.x + (b.x - a.x) * stop.offset, y: a.y + (b.y - a.y) * stop.offset },
      }))];
    });
  },
  down(ctx, start, e) {
    let targets = leaves(targetsAt(ctx, start)).filter(paintable);
    const hit = hitLeaf(ctx, start);
    if (hit && !targets.some((s) => s.id === hit.id)) targets = [hit].filter(paintable);
    if (!targets.length) { ctx.status('Gradient: drag across a shape'); return null; }
    ctx.store.select(targets.map((s) => s.id));
    let next = null;
    const stopsFor = (shape) => shape.style.fillGradient?.stops || [
      { offset: 0, color: shape.style.fill || ctx.store.currentStyle.peek().fill || '#4f8ef7', opacity: 1 },
      { offset: 1, color: '#ffffff', opacity: 1 },
    ];
    return {
      move(p, event) {
        if (distance(start, p) * ctx.scale() < 3 && !next) return;
        let end = p;
        if (event.shiftKey) {
          const angle = snapAngle(Math.atan2(p.y - start.y, p.x - start.x) * 180 / Math.PI, SHIFT_ROTATE_STEP) * Math.PI / 180;
          end = { x: start.x + Math.cos(angle) * distance(start, p), y: start.y + Math.sin(angle) * distance(start, p) };
        }
        next = targets.map((shape) => {
          const copy = structuredClone(shape);
          const box = shapeBounds(shape);
          const unit = (q) => ({ x: clamp((q.x - box.x) / (box.width || 1)), y: clamp((q.y - box.y) / (box.height || 1)) });
          copy.style.fillGradient = {
            type: event.altKey ? 'radial' : shape.style.fillGradient?.type || 'linear',
            angle: clamp(Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI),
            stops: stopsFor(shape), from: unit(start), to: unit(end),
          };
          copy.style.fill ||= copy.style.fillGradient.stops[0].color;
          return copy;
        });
        ctx.preview(next);
        ctx.overlay([{ type: 'line', a: start, b: end, cls: 'strong' }]);
      },
      up() {
        ctx.overlay([]);
        if (next) { ctx.store.applyNodes('Apply gradient', { replace: new Map(next.map((s) => [s.id, s])), select: next.map((s) => s.id) }); return; }
        // A click on the annotator adds a stop in the current fill colour.
        const shape = targets.find((s) => s.style.fillGradient);
        if (!shape) return;
        const [a, b] = gradientLine(shape);
        const length = distance(a, b) || 1;
        const offset = ((start.x - a.x) * (b.x - a.x) + (start.y - a.y) * (b.y - a.y)) / length ** 2;
        const foot = { x: a.x + (b.x - a.x) * offset, y: a.y + (b.y - a.y) * offset };
        if (offset <= 0 || offset >= 1 || distance(foot, start) > 8 / ctx.scale()) return;
        const copy = structuredClone(shape);
        const color = ctx.store.currentStyle.peek().fill || '#000000';
        copy.style.fillGradient.stops = [...copy.style.fillGradient.stops, { offset: clamp(offset), color, opacity: 1 }].sort((x, y) => x.offset - y.offset);
        ctx.store.applyNodes('Add gradient stop', { replace: new Map([[copy.id, copy]]) });
      },
      cancel() { ctx.overlay([]); ctx.clearPreview(); },
    };
  },
};

/* Mesh ---------------------------------------------------------------- */

function toMesh(shape, p, highlight) {
  const outline = shapeToPath(shape);
  if (!outline?.closed) return null;
  const box = shapeBounds(shape);
  const fill = shape.style.fill || '#4f8ef7';
  const base = {
    rows: 1, cols: 1, colors: [fill, fill, fill, fill],
    points: [{ x: box.x, y: box.y }, { x: box.x + box.width, y: box.y }, { x: box.x, y: box.y + box.height }, { x: box.x + box.width, y: box.y + box.height }],
  };
  const geometry = splitMesh(base, 0, 0, (p.x - box.x) / (box.width || 1), (p.y - box.y) / (box.height || 1));
  geometry.colors[meshIndex(geometry, 1, 1)] = highlight === fill ? '#ffffff' : highlight;
  geometry.clip = structuredClone(outline.points);
  return { ...structuredClone(shape), kind: 'mesh', name: 'Mesh', geometry, style: { ...shape.style, fill: null, fillGradient: null } };
}

/** Cell of the mesh containing `p`, with approximate (u, v) inside it. */
function meshCell(mesh, p) {
  for (let row = 0; row < mesh.rows; row += 1) {
    for (let col = 0; col < mesh.cols; col += 1) {
      const [a, b, c, d] = [[row, col], [row, col + 1], [row + 1, col + 1], [row + 1, col]].map(([r, k]) => mesh.points[meshIndex(mesh, r, k)]);
      if (!pointInRings(p, [[a, b, c, d]])) continue;
      const along = (from, to) => Math.min(0.9, Math.max(0.1, ((p.x - from.x) * (to.x - from.x) + (p.y - from.y) * (to.y - from.y)) / (distance(from, to) ** 2 || 1)));
      return { row, col, u: along(a, b), v: along(a, d) };
    }
  }
  return null;
}

const meshTool = {
  hotkey: 'u',
  overlay(ctx) {
    return leaves(ctx.store.selectedNodes()).filter((s) => s.kind === 'mesh').flatMap((shape) => {
      const m = shape.geometry;
      const lines = [];
      for (let r = 0; r <= m.rows; r += 1) lines.push({ type: 'poly', points: Array.from({ length: m.cols + 1 }, (_, c) => m.points[meshIndex(m, r, c)]) });
      for (let c = 0; c <= m.cols; c += 1) lines.push({ type: 'poly', points: Array.from({ length: m.rows + 1 }, (_, r) => m.points[meshIndex(m, r, c)]) });
      return [...lines, ...m.points.map((at, i) => ({ type: 'circle', at, r: 4, cls: 'handle-dot', fill: m.colors[i] }))];
    });
  },
  down(ctx, start) {
    const color = ctx.store.currentStyle.peek().fill || '#ffffff';
    const meshes = leaves(ctx.store.selectedNodes()).filter((s) => s.kind === 'mesh');
    let grabbed = null;
    for (const shape of meshes) {
      shape.geometry.points.forEach((point, index) => { if (distance(point, start) <= 8 / ctx.scale()) grabbed = { shape, index }; });
    }
    if (grabbed) {
      let next = null;
      return {
        move(p) {
          if (distance(start, p) * ctx.scale() < 3 && !next) return;
          next = structuredClone(grabbed.shape);
          next.geometry.points[grabbed.index] = { x: p.x, y: p.y };
          ctx.preview([next]);
        },
        up() {
          const moved = Boolean(next);
          next ||= structuredClone(grabbed.shape);
          if (!moved) next.geometry.colors[grabbed.index] = color;
          ctx.store.applyNodes(moved ? 'Move mesh point' : 'Colour mesh point', { replace: new Map([[next.id, next]]) });
        },
        cancel: () => ctx.clearPreview(),
      };
    }
    const hit = hitLeaf(ctx, start);
    if (!hit) { ctx.store.clearSelection(); return null; }
    let next = null;
    if (hit.kind === 'mesh') {
      const cell = meshCell(hit.geometry, start);
      if (cell) {
        next = structuredClone(hit);
        next.geometry = splitMesh(next.geometry, cell.row, cell.col, cell.u, cell.v);
        next.geometry.colors[meshIndex(next.geometry, cell.row + 1, cell.col + 1)] = color;
      }
    } else next = toMesh(hit, start, color);
    if (next) ctx.store.applyNodes('Add mesh point', { replace: new Map([[next.id, next]]), select: [next.id] });
    else ctx.status('Mesh: click a closed, filled shape');
    return null;
  },
};

/* Live paint ---------------------------------------------------------- */

/** Faces formed by every outline on the canvas, open paths included. */
export function liveFaces(shapes) {
  const lines = shapes.filter((s) => !s.livePaint && s.kind !== 'text').flatMap((shape) => {
    if (shape.kind === 'compound') return shape.geometry.subpaths.map((ring) => [...ring.points, ring.points[0]]);
    const outline = shapeToPath(shape);
    if (!outline) return [];
    if (!outline.closed) return [flattenOutline(outline.points, false)];
    const flat = shape.kind === 'ellipse' ? shapeToRings(shape).rings[0] : flattenPathPoints(outline.points);
    return [[...flat, flat[0]]];
  });
  let segments = splitPolylines(lines);
  // Loose ends cannot bound a face; trim them until none are left.
  for (;;) {
    const degree = new Map();
    const key = (p) => `${p.x},${p.y}`;
    for (const segment of segments) for (const p of segment) degree.set(key(p), (degree.get(key(p)) || 0) + 1);
    const kept = segments.filter(([a, b]) => degree.get(key(a)) > 1 && degree.get(key(b)) > 1);
    if (kept.length === segments.length) return regionsFromSegments(segments);
    segments = kept;
  }
}

const area = (ring) => Math.abs(ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0));

/** Smallest face under `p`. */
const faceAt = (ctx, p) => liveFaces(ctx.store.selectableShapes())
  .filter((face) => pointInRings(p, face))
  .sort((a, b) => area(a[0]) - area(b[0]))[0];

function paintFace(ctx, face, fill, { select }) {
  const key = regionKeyOf(face);
  const shapes = ctx.store.selectableShapes();
  const existing = shapes.find((s) => s.livePaint === key);
  if (existing) {
    const next = structuredClone(existing);
    if (fill) Object.assign(next.style, { fill, fillGradient: null });
    ctx.store.applyNodes('Live paint', { replace: new Map([[next.id, next]]), select: select ? select(next.id) : [] });
    return next.id;
  }
  // The painted face sits on top and repeats the edge stroke of the art below.
  const inside = face[0][0];
  const source = [...shapes].reverse().find((s) => {
    const b = shapeBounds(s);
    return inside.x >= b.x - 1 && inside.x <= b.x + b.width + 1 && inside.y >= b.y - 1 && inside.y <= b.y + b.height + 1;
  });
  const made = fromRings(face, {
    fill: fill || source?.style.fill || '#ffffff', stroke: source?.style.stroke ?? null, strokeWidth: source?.style.strokeWidth ?? 0,
  }, 'Live Paint face');
  made.livePaint = key;
  ctx.store.applyNodes('Live paint', { add: [made], select: select ? select(made.id) : [] });
  return made.id;
}

function liveTool(hotkey, onFace) {
  return {
    hotkey,
    hover(ctx, p) {
      const face = faceAt(ctx, p);
      ctx.overlay(face ? face.map((points) => ({ type: 'poly', points, closed: true, cls: 'warm strong' })) : []);
    },
    down(ctx, p, e) {
      const face = faceAt(ctx, p);
      ctx.overlay([]);
      if (face) onFace(ctx, face, e);
      else { ctx.store.clearSelection(); ctx.status('Live Paint: click inside an enclosed area'); }
      return null;
    },
  };
}

const livePaintBucket = liveTool('k', (ctx, face) => {
  paintFace(ctx, face, ctx.store.currentStyle.peek().fill || '#f59e0b', {});
  ctx.status('Region painted');
});

const livePaintSelection = liveTool('Shift+l', (ctx, face, e) => {
  const previous = ctx.store.selection.peek();
  paintFace(ctx, face, null, { select: (id) => (e.shiftKey ? [...previous.filter((item) => item !== id), id] : [id]) });
  ctx.status('Region selected: change the fill to repaint it');
});

export const paintTools = { flare, blobBrush, gradient, mesh: meshTool, livePaintBucket, livePaintSelection };
