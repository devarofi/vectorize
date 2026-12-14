/** Artboard, Slice, Slice Selection, Measure and the two perspective tools. */

import { artboardsOf, shapeBounds } from '../../core/document.js';
import { exportSvg } from '../../core/svgExport.js';
import { defaultGrid, gridLines, project, sideOf, unproject } from '../../core/perspective.js';
import { boundsOfNodes, centerOf, densifyShape, mapShape, relaxShape, transformShape } from '../../core/shapeMap.js';
import { boxFromCorners } from '../../utils/geometry.js';
import { snapAngle, SHIFT_ROTATE_STEP } from '../../core/constraints.js';
import { nextId } from '../../core/id.js';
import { distance, hitLeaf, nodeById } from './shared.js';
import { cloneWithNewIds } from './transformTools.js';

function download(name, svg) {
  if (typeof document === 'undefined') return;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  link.download = `${name.replace(/[^\w .-]+/g, '') || 'export'}.svg`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

/* Frames: shared by artboards and slices ------------------------------ */

const inside = (box, p) => p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height;
const corners = (box) => [[box.x, box.y], [box.x + box.width, box.y], [box.x + box.width, box.y + box.height], [box.x, box.y + box.height]];
const frameGuides = (box, label, active) => [
  { type: 'rect', box, cls: active ? 'strong' : 'dashed' },
  { type: 'text', at: { x: box.x + 4, y: box.y - 4 }, text: label },
  ...(active ? corners(box).map(([x, y]) => ({ type: 'circle', at: { x, y }, r: 5, cls: 'handle-dot' })) : []),
];

/**
 * Drag a corner to resize, the inside to move, empty space to draw a new one.
 * `commit(frames, chosenId)` stores the result.
 */
function frameDrag(ctx, frames, start, { commit, create }) {
  const near = (x, y) => distance(start, { x, y }) <= 9 / ctx.scale();
  const chosen = frames.find((frame) => frame.id === ctx.memory.frame);
  const corner = chosen ? corners(chosen).findIndex(([x, y]) => near(x, y)) : -1;
  const target = corner >= 0 ? chosen : [...frames].reverse().find((frame) => inside(frame, start));
  if (target) ctx.memory.frame = target.id;
  let next = null;
  return {
    move(p) {
      if (distance(start, p) * ctx.scale() < 3 && !next) return;
      const q = ctx.snap(p);
      if (corner >= 0) {
        const [x, y] = corners(target)[(corner + 2) % 4];
        next = { ...target, ...boxFromCorners({ x, y }, q) };
      } else if (target) next = { ...target, x: target.x + q.x - start.x, y: target.y + q.y - start.y };
      else if (create) next = { ...create(), ...boxFromCorners(ctx.snap(start), q) };
      if (next) ctx.overlay(frameGuides(next, next.name, true));
    },
    up() {
      ctx.overlay([]);
      if (!next || next.width < 4 || next.height < 4) return;
      ctx.memory.frame = next.id;
      commit(target ? frames.map((frame) => (frame.id === next.id ? next : frame)) : [...frames, next], next.id);
    },
    cancel: () => ctx.overlay([]),
  };
}

const rounded = (frame) => ({ ...frame, x: Math.round(frame.x), y: Math.round(frame.y), width: Math.max(1, Math.round(frame.width)), height: Math.max(1, Math.round(frame.height)) });

const docData = (ctx) => ctx.store.doc.peek();
const boards = (ctx) => artboardsOf(docData(ctx)).map((board, i) => ({ id: `artboard-${i + 1}`, name: `Artboard ${i + 1}`, ...board }));

function storeBoards(ctx, label, frames) {
  ctx.store.editDocument(label, (draft) => {
    draft.artboards = frames.map(rounded);
    // The first artboard is the document's page size.
    draft.width = draft.artboards[0].width;
    draft.height = draft.artboards[0].height;
  });
  ctx.render();
}

const artboard = {
  hotkey: 'Shift+o',
  cursor: 'crosshair',
  overlay: (ctx) => boards(ctx).flatMap((frame) => frameGuides(frame, frame.name, frame.id === ctx.memory.frame)),
  down(ctx, start) {
    return frameDrag(ctx, boards(ctx), start, {
      create: () => {
        const used = new Set(boards(ctx).map((frame) => frame.id));
        let n = used.size + 1;
        while (used.has(`artboard-${n}`)) n += 1;
        return { id: `artboard-${n}`, name: `Artboard ${n}` };
      },
      commit: (frames) => storeBoards(ctx, 'Edit artboards', frames),
    });
  },
  key(ctx, e) {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return false;
    const frames = boards(ctx);
    if (frames.length < 2 || !frames.some((frame) => frame.id === ctx.memory.frame)) return true;
    storeBoards(ctx, 'Delete artboard', frames.filter((frame) => frame.id !== ctx.memory.frame));
    return true;
  },
  dblclick(ctx, p) {
    const frame = [...boards(ctx)].reverse().find((item) => inside(item, p));
    if (!frame) return;
    download(frame.name, exportSvg(docData(ctx), frame));
    ctx.status(`Exported ${frame.name}`);
  },
};

const slicesOf = (ctx) => docData(ctx).slices || [];
const storeSlices = (ctx, label, slices) => {
  ctx.store.editDocument(label, (draft) => { draft.slices = slices.map(rounded); });
  ctx.render();
};
const sliceGuides = (ctx, active) => slicesOf(ctx).flatMap((frame) => frameGuides(frame, frame.name, active && frame.id === ctx.memory.frame));
const newSlice = (ctx) => {
  const used = new Set(slicesOf(ctx).map((slice) => slice.name));
  let n = 1;
  while (used.has(`Slice ${n}`)) n += 1;
  return { id: nextId('slice'), name: `Slice ${n}` };
};

const slice = {
  hotkey: 'Shift+k',
  overlay: (ctx) => sliceGuides(ctx, false),
  down(ctx, start) {
    let box = null;
    return {
      move(p) { box = boxFromCorners(ctx.snap(start), ctx.snap(p)); ctx.overlay([{ type: 'rect', box, cls: 'warm' }]); },
      up() {
        ctx.overlay([]);
        if (box && box.width >= 4 && box.height >= 4) storeSlices(ctx, 'Add slice', [...slicesOf(ctx), { ...newSlice(ctx), ...box }]);
      },
      cancel: () => ctx.overlay([]),
    };
  },
};

const sliceSelection = {
  cursor: 'default',
  overlay: (ctx) => sliceGuides(ctx, true),
  down(ctx, start) {
    if (!slicesOf(ctx).some((frame) => inside(frame, start))) {
      const chosen = slicesOf(ctx).find((frame) => frame.id === ctx.memory.frame);
      if (!chosen || !corners(chosen).some(([x, y]) => distance(start, { x, y }) <= 9 / ctx.scale())) {
        ctx.memory.frame = null;
        return null;
      }
    }
    return frameDrag(ctx, slicesOf(ctx), start, { commit: (frames) => storeSlices(ctx, 'Edit slice', frames) });
  },
  key(ctx, e) {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return false;
    if (slicesOf(ctx).some((frame) => frame.id === ctx.memory.frame)) {
      storeSlices(ctx, 'Delete slice', slicesOf(ctx).filter((frame) => frame.id !== ctx.memory.frame));
    }
    return true;
  },
  dblclick(ctx, p) {
    const frame = [...slicesOf(ctx)].reverse().find((item) => inside(item, p));
    if (!frame) return;
    download(frame.name, exportSvg(docData(ctx), frame));
    ctx.status(`Exported ${frame.name}`);
  },
};

/* Measure -------------------------------------------------------------- */

const measure = {
  exit(ctx) { ctx.memory.measured = null; },
  overlay: (ctx) => ctx.memory.measured || [],
  down(ctx, start) {
    const from = ctx.snap(start);
    ctx.memory.measured = null;
    return {
      move(p, e) {
        let to = ctx.snap(p);
        const length = distance(from, to);
        if (e.shiftKey) {
          const angle = snapAngle(Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI, SHIFT_ROTATE_STEP) * Math.PI / 180;
          to = { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
        }
        const dx = to.x - from.x, dy = to.y - from.y;
        // Angles are reported counter-clockwise, as on a protractor.
        const degrees = (Math.atan2(-dy, dx) * 180) / Math.PI;
        const text = `D ${length.toFixed(1)}  ∠ ${degrees.toFixed(1)}°  W ${Math.abs(dx).toFixed(1)}  H ${Math.abs(dy).toFixed(1)}`;
        ctx.memory.measured = [
          { type: 'line', a: from, b: to, cls: 'warm' }, { type: 'circle', at: from, r: 3, cls: 'handle-dot' },
          { type: 'circle', at: to, r: 3, cls: 'handle-dot' }, { type: 'text', at: { x: to.x + 8, y: to.y - 8 }, text },
        ];
        ctx.status(text);
        ctx.overlay([]);
      },
      up() {},
      cancel() { ctx.memory.measured = null; },
    };
  },
};

/* Perspective ---------------------------------------------------------- */

const gridOf = (ctx) => docData(ctx).perspective || null;
const storeGrid = (ctx, label, grid) => {
  ctx.store.editDocument(label, (draft) => {
    if (grid) draft.perspective = grid; else delete draft.perspective;
  });
  ctx.render();
};
const newGrid = (ctx) => defaultGrid(docData(ctx).width, docData(ctx).height);
const guides = (grid) => [
  ...gridLines(grid).map(([a, b]) => ({ type: 'line', a, b, cls: 'cool' })),
  ...['left', 'right', 'origin', 'top'].map((key) => ({ type: 'circle', at: grid[key], r: 5, cls: 'handle-dot' })),
];

/** Keep the handles consistent: one horizon, one vertical centre edge. */
function moveHandle(grid, key, p) {
  const next = structuredClone(grid);
  if (key === 'left' || key === 'right') {
    const limit = key === 'left' ? Math.min(p.x, next.origin.x - 20) : Math.max(p.x, next.origin.x + 20);
    next[key] = { x: limit, y: p.y };
    next[key === 'left' ? 'right' : 'left'].y = p.y;
  } else if (key === 'origin') {
    const x = Math.min(next.right.x - 20, Math.max(next.left.x + 20, p.x));
    next.top = { x, y: next.top.y + p.y - next.origin.y };
    next.origin = { x, y: p.y };
  } else next.top = { x: next.origin.x, y: Math.min(p.y, next.origin.y - 20) };
  return next;
}

const perspectiveGrid = {
  hotkey: 'Shift+p',
  cursor: 'default',
  overlay: (ctx) => (gridOf(ctx) ? guides(gridOf(ctx)) : []),
  down(ctx, start) {
    const grid = gridOf(ctx);
    if (!grid) { storeGrid(ctx, 'Add perspective grid', newGrid(ctx)); ctx.status('Perspective grid added: drag its handles'); return null; }
    const key = ['left', 'right', 'origin', 'top'].find((name) => distance(grid[name], start) <= 10 / ctx.scale());
    if (!key) return null;
    let next = null;
    return {
      move(p) { next = moveHandle(grid, key, ctx.snap(p)); ctx.overlay(guides(next)); },
      up() { ctx.overlay([]); if (next) storeGrid(ctx, 'Edit perspective grid', next); },
      cancel: () => ctx.overlay([]),
    };
  },
  key(ctx, e) {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return false;
    if (gridOf(ctx)) storeGrid(ctx, 'Remove perspective grid', null);
    return true;
  },
};

const fingerprint = (node) => JSON.stringify(node.kind === 'group' ? node.children.map((c) => c.geometry || c.children?.length) : node.geometry);

/** Draw a flat node onto one wall of the grid. */
function onWall(grid, flat, side) {
  const map = (p) => project(grid, p, side);
  const visit = (node) => {
    if (node.kind === 'group') return { ...node, children: node.children.map(visit) };
    if (node.kind === 'text') {
      // Live text keeps the local linear part of the projection.
      const c = centerOf(shapeBounds(node));
      const o = map(c), dx = map({ x: c.x + 1, y: c.y }), dy = map({ x: c.x, y: c.y + 1 });
      const m = [dx.x - o.x, dx.y - o.y, dy.x - o.x, dy.y - o.y, 0, 0];
      return transformShape(node, [m[0], m[1], m[2], m[3], o.x - m[0] * c.x - m[2] * c.y, o.y - m[1] * c.x - m[3] * c.y]);
    }
    const dense = node.kind === 'mesh' ? node : densifyShape(node, 8);
    return relaxShape(mapShape(dense, map), 0.25);
  };
  return visit(structuredClone(flat));
}

const perspectiveSelection = {
  hotkey: 'Shift+v',
  cursor: 'default',
  overlay: (ctx) => (gridOf(ctx) ? guides(gridOf(ctx)) : []),
  down(ctx, start, e) {
    if (!gridOf(ctx)) storeGrid(ctx, 'Add perspective grid', newGrid(ctx));
    const grid = gridOf(ctx);
    const hit = hitLeaf(ctx, start);
    if (!hit) { ctx.store.clearSelection(); return null; }
    const selected = ctx.store.selection.peek();
    const node = selected.map((id) => nodeById(ctx, id)).find((item) => item && (item.id === hit.id || JSON.stringify(item).includes(`"${hit.id}"`))) || hit;
    ctx.store.select([node.id]);
    // An object already on the grid remembers its flat drawing; reuse it unless edited since.
    const known = node.perspective && node.perspective.shape === fingerprint(node) ? node.perspective : null;
    const centre = centerOf(boundsOfNodes([node]));
    const side = known?.side ?? sideOf(grid, centre);
    let flat = known?.flat;
    if (!flat) {
      const at = unproject(grid, centre, side);
      flat = transformShape(node, [1, 0, 0, 1, at.x - centre.x, at.y - centre.y]);
      delete flat.perspective;
    }
    const flatCentre = centerOf(boundsOfNodes([flat]));
    const shown = project(grid, flatCentre, side);
    let next = null, copy = false;
    return {
      move(p, event) {
        if (distance(start, p) * ctx.scale() < 3 && !next) return;
        const goal = { x: shown.x + p.x - start.x, y: shown.y + p.y - start.y };
        const wall = sideOf(grid, goal);
        const to = unproject(grid, goal, wall);
        const moved = transformShape(flat, [1, 0, 0, 1, to.x - flatCentre.x, to.y - flatCentre.y]);
        next = onWall(grid, moved, wall);
        next.perspective = { side: wall, flat: moved, shape: fingerprint(next) };
        copy = event.altKey || e.altKey;
        if (copy) ctx.preview([], [cloneWithNewIds(next)]); else ctx.preview([next]);
      },
      up() {
        if (!next) return;
        if (copy) {
          const made = cloneWithNewIds(next);
          ctx.store.applyNodes('Copy in perspective', { add: [made], select: [made.id] });
        } else ctx.store.applyNodes('Move in perspective', { replace: new Map([[next.id, next]]), select: [next.id] });
      },
      cancel: () => ctx.clearPreview(),
    };
  },
};

export const documentTools = { artboard, slice, sliceSelection, measure, perspectiveGrid, perspectiveSelection };
