/** Rotate, Reflect, Scale, Shear, Free Transform, Reshape, Scissors, Knife and Width. */

import { booleanOp, ringComponents, shapeToRings } from '../../core/booleans.js';
import { capsule, resample, simplifyPoints, trailTouchesRings } from '../../core/freeform.js';
import { createCompound, createPath } from '../../core/document.js';
import { cubicPoint, insertAnchor } from '../../core/pathEditing.js';
import { snapAngle, SHIFT_ROTATE_STEP } from '../../core/constraints.js';
import { applyMatrix, boundsOfNodes, centerOf, mapShape, reflection, rotation, scaling, shearing, toPathShape, transformShape } from '../../core/shapeMap.js';
import { lengthSamples } from '../../core/widthProfile.js';
import { nextId } from '../../core/id.js';
import { anchorGuides, anchorsOf, distance, hitLeaf, leaves, pathLike, targetsAt, workingSet } from './shared.js';

const degreesOf = (from, to) => Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI;

/** Fresh ids throughout, for Alt-drag copies. */
export function cloneWithNewIds(node) {
  const copy = structuredClone(node);
  const renumber = (item) => { item.id = nextId(item.kind); item.children?.forEach(renumber); };
  renumber(copy);
  return copy;
}

/** Preview and commit of the same set of transformed nodes (Alt makes copies). */
function liveEdit(ctx, targets, label) {
  let next = null, copy = false;
  return {
    show(map, asCopy) {
      copy = asCopy;
      next = targets.map((node) => map(node));
      if (copy) { next = next.map(cloneWithNewIds); ctx.preview([], next); } else ctx.preview(next);
    },
    commit() {
      if (!next) return false;
      if (copy) return ctx.store.applyNodes(`${label} copy`, { add: next, select: next.map((node) => node.id) });
      return ctx.store.applyNodes(label, { replace: new Map(next.map((node) => [node.id, node])), select: targets.map((node) => node.id) });
    },
    cancel() { ctx.clearPreview(); },
  };
}

/**
 * Transform around a pivot: a click moves the pivot, a drag transforms and an
 * Alt-click asks for an exact value about the clicked point.
 */
function pivotTool({ hotkey, label, question, fallback, fromValue, fromDrag }) {
  const pivotOf = (ctx, targets) => ctx.memory.pivot || centerOf(boundsOfNodes(targets));
  return {
    hotkey,
    exit(ctx) { ctx.memory.pivot = null; },
    overlay(ctx) {
      const targets = ctx.store.selectedNodes();
      if (!targets.length) return [];
      const at = pivotOf(ctx, targets);
      return [{ type: 'circle', at, r: 6, cls: 'handle-dot warm' }, { type: 'circle', at, r: 1.5, cls: 'warm' }];
    },
    down(ctx, start, e) {
      let targets = targetsAt(ctx, start);
      if (!targets.length) return null;
      if (!ctx.store.selection.peek().length) ctx.store.select(targets.map((node) => node.id));
      const pivot = pivotOf(ctx, targets);
      const edit = liveEdit(ctx, targets, label);
      const screen = ctx.screenPoint(start);
      let dragged = false;
      return {
        move(p, event) {
          if (!dragged && distance(ctx.screenPoint(p), screen) < 3) return;
          dragged = true;
          const matrix = fromDrag(pivot, start, p, event);
          if (matrix) edit.show((node) => transformShape(node, matrix), event.altKey);
        },
        up() {
          if (dragged) { edit.commit(); return; }
          if (e.altKey) {
            const answer = ctx.ask(question, fallback);
            const values = answer == null ? [] : answer.split(/[x×,]/i).map(Number.parseFloat);
            const matrix = Number.isFinite(values[0]) ? fromValue(start, values) : null;
            if (!matrix) return;
            ctx.memory.pivot = start;
            edit.show((node) => transformShape(node, matrix), false);
            edit.commit();
          } else ctx.memory.pivot = ctx.snap(start);
        },
        cancel: edit.cancel,
      };
    },
  };
}

const rotate = pivotTool({
  hotkey: 'r', label: 'Rotate', question: 'Rotate by degrees', fallback: '45',
  fromValue: (pivot, [degrees]) => rotation(degrees, pivot),
  fromDrag: (pivot, start, p, e) => {
    const turn = degreesOf(pivot, p) - degreesOf(pivot, start);
    return rotation(e.shiftKey ? snapAngle(turn, SHIFT_ROTATE_STEP) : turn, pivot);
  },
});

const reflect = pivotTool({
  hotkey: 'o', label: 'Reflect', question: 'Reflect across an axis at degrees (90 = vertical)', fallback: '90',
  fromValue: (pivot, [degrees]) => reflection(degrees, pivot),
  fromDrag: (pivot, start, p, e) => reflection(e.shiftKey ? snapAngle(degreesOf(pivot, p), SHIFT_ROTATE_STEP) : degreesOf(pivot, p), pivot),
});

const factor = (to, from) => (Math.abs(from) < 1 ? 1 : to / from);
const scale = pivotTool({
  hotkey: 's', label: 'Scale', question: 'Scale percent (or width x height percent)', fallback: '150',
  fromValue: (pivot, [x, y = x]) => (x && y ? scaling(x / 100, y / 100, pivot) : null),
  fromDrag: (pivot, start, p, e) => {
    let sx = factor(p.x - pivot.x, start.x - pivot.x), sy = factor(p.y - pivot.y, start.y - pivot.y);
    if (e.shiftKey) sx = sy = distance(pivot, p) / (distance(pivot, start) || 1);
    return Math.abs(sx) < 0.01 || Math.abs(sy) < 0.01 ? null : scaling(sx, sy, pivot);
  },
});

const shear = pivotTool({
  label: 'Shear', question: 'Shear angle in degrees', fallback: '20',
  fromValue: (pivot, [degrees]) => (Math.abs(degrees) < 89 ? shearing(Math.tan(-degrees * Math.PI / 180), 0, pivot) : null),
  fromDrag: (pivot, start, p, e) => {
    const horizontal = Math.abs(p.x - start.x) >= Math.abs(p.y - start.y);
    const kx = horizontal ? (p.x - start.x) / (Math.abs(start.y - pivot.y) < 1 ? 100 : start.y - pivot.y) : 0;
    const ky = horizontal ? 0 : (p.y - start.y) / (Math.abs(start.x - pivot.x) < 1 ? 100 : start.x - pivot.x);
    return shearing(e.shiftKey ? Math.round(kx * 4) / 4 : kx, e.shiftKey ? Math.round(ky * 4) / 4 : ky, pivot);
  },
});

/** Mapping that carries the box corners (nw, ne, se, sw) onto `quad`. */
export function quadMap(box, quad) {
  const [a, b, c, d] = quad;
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dx3 = a.x - b.x + c.x - d.x;
  const dy1 = b.y - c.y, dy2 = d.y - c.y, dy3 = a.y - b.y + c.y - d.y;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
  return (p) => {
    const u = (p.x - box.x) / (box.width || 1), v = (p.y - box.y) / (box.height || 1);
    const w = g * u + h * v + 1;
    return {
      x: ((b.x - a.x + g * b.x) * u + (d.x - a.x + h * d.x) * v + a.x) / w,
      y: ((b.y - a.y + g * b.y) * u + (d.y - a.y + h * d.y) * v + a.y) / w,
    };
  };
}

const HANDLES = [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]];
const handlePoint = (box, [u, v]) => ({ x: box.x + u * box.width, y: box.y + v * box.height });

const freeTransform = {
  hotkey: 'e',
  cursor: 'default',
  overlay(ctx) {
    const targets = ctx.store.selectedNodes();
    if (!targets.length) return [];
    const box = boundsOfNodes(targets);
    return [{ type: 'rect', box, cls: 'dashed' }, ...HANDLES.map((handle) => ({ type: 'circle', at: handlePoint(box, handle), r: 5, cls: 'handle-dot' }))];
  },
  down(ctx, start, e) {
    let targets = ctx.store.selectedNodes();
    const near = (p) => distance(p, start) <= 9 / ctx.scale();
    let box = targets.length ? boundsOfNodes(targets) : null;
    const handle = box && HANDLES.find((item) => near(handlePoint(box, item)));
    const inside = box && start.x >= box.x && start.x <= box.x + box.width && start.y >= box.y && start.y <= box.y + box.height;
    const hit = hitLeaf(ctx, start);
    const outsideCorner = box && !handle && !inside && HANDLES.filter((h) => h[0] !== 0.5 && h[1] !== 0.5)
      .some((h) => distance(handlePoint(box, h), start) <= 40 / ctx.scale());
    if (!handle && !inside && !outsideCorner) {
      ctx.store.select(hit ? [hit.id] : []);
      if (!hit) return null;
      targets = [hit];
      box = boundsOfNodes(targets);
    }
    const edit = liveEdit(ctx, targets, 'Free transform');
    const centre = centerOf(box);
    const distort = handle && handle[0] !== 0.5 && handle[1] !== 0.5 && (e.ctrlKey || e.metaKey);
    return {
      move(p, event) {
        if (distort) {
          const quad = [[0, 0], [1, 0], [1, 1], [0, 1]].map((corner) => (corner[0] === handle[0] && corner[1] === handle[1] ? p : handlePoint(box, corner)));
          const map = quadMap(box, quad);
          edit.show((node) => mapShape(node, map), false);
        } else if (handle) {
          const anchor = event.altKey ? centre : handlePoint(box, [1 - handle[0], 1 - handle[1]]);
          const from = handlePoint(box, handle);
          let sx = handle[0] === 0.5 ? 1 : factor(p.x - anchor.x, from.x - anchor.x);
          let sy = handle[1] === 0.5 ? 1 : factor(p.y - anchor.y, from.y - anchor.y);
          if (event.shiftKey) sx = sy = handle[0] === 0.5 ? sy : handle[1] === 0.5 ? sx : Math.max(Math.abs(sx), Math.abs(sy));
          if (Math.abs(sx) > 0.01 && Math.abs(sy) > 0.01) edit.show((node) => transformShape(node, scaling(sx, sy, anchor)), false);
        } else if (outsideCorner) {
          let turn = degreesOf(centre, p) - degreesOf(centre, start);
          if (event.shiftKey) turn = snapAngle(turn, SHIFT_ROTATE_STEP);
          edit.show((node) => transformShape(node, rotation(turn, centre)), false);
        } else {
          edit.show((node) => transformShape(node, [1, 0, 0, 1, p.x - start.x, p.y - start.y]), event.altKey);
        }
      },
      up() { edit.commit(); },
      cancel: edit.cancel,
    };
  },
};

/** Closest position on the outlines: { shape, segment, t, point, d }. */
export function nearestOnOutline(shapes, p, limit) {
  let best = null;
  for (const shape of shapes) {
    const outline = anchorsOf(shape);
    if (!outline) continue;
    const { points, closed } = outline;
    for (let segment = 0; segment < points.length - (closed ? 0 : 1); segment += 1) {
      const a = points[segment], b = points[(segment + 1) % points.length];
      for (let step = 0; step <= 64; step += 1) {
        const t = step / 64;
        const point = a.outHandle || b.inHandle
          ? cubicPoint(a, a.outHandle || a, b.inHandle || b, b, t)
          : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        const d = distance(p, point);
        if (d <= limit && (!best || d < best.d)) best = { shape, outline, segment, t, point, d };
      }
    }
  }
  return best;
}

/** Anchor list containing an anchor at the hit position, plus its index. */
function anchorAt(found, snapDistance) {
  const { points, closed } = found.outline;
  const near = points.findIndex((p) => distance(p, found.point) <= snapDistance);
  if (near >= 0) return { points: structuredClone(points), index: near, closed };
  return { points: insertAnchor(points, found.segment, found.t, { closed }), index: found.segment + 1, closed };
}

const scissors = {
  hotkey: 'c',
  down(ctx, p) {
    const found = nearestOnOutline(workingSet(ctx), p, 8 / ctx.scale());
    if (!found) { ctx.status('Scissors: click on a path'); return null; }
    const { points, index, closed } = anchorAt(found, 5 / ctx.scale());
    const bare = (q, keep) => ({ x: q.x, y: q.y, ...(q[keep] ? { [keep]: q[keep] } : {}) });
    let pieces;
    if (closed) {
      const turned = [...points.slice(index), ...points.slice(0, index)];
      pieces = [pathLike(found.shape, [bare(turned[0], 'outHandle'), ...turned.slice(1), bare(turned[0], 'inHandle')], false)];
    } else {
      if (index === 0 || index === points.length - 1) return null;
      pieces = [
        pathLike(found.shape, [...points.slice(0, index), bare(points[index], 'inHandle')], false),
        pathLike(found.shape, [bare(points[index], 'outHandle'), ...points.slice(index + 1)], false),
      ];
    }
    ctx.store.applyNodes('Cut path', { replace: new Map([[found.shape.id, pieces]]), select: pieces.map((piece) => piece.id) });
    ctx.status('Path cut');
    return null;
  },
};

/** Split closed shapes along the drawn line. */
function knifeCut(shape, trail) {
  const boolean = shapeToRings(shape);
  if (!boolean.ok || !trailTouchesRings(trail, boolean.rings, 0.3)) return null;
  let rings = boolean.rings;
  trail.slice(1).forEach((b, index) => { rings = booleanOp('minus', rings, [capsule(trail[index], b, 0.25, index)]); });
  const parts = ringComponents(rings);
  if (parts.length < 2) return null;
  return parts.map((part) => Object.assign(
    part.length === 1 ? createPath(part[0], { closed: true }, { ...shape.style }) : createCompound(part.map((points) => ({ points, closed: true })), { ...shape.style }),
    { name: shape.name },
  ));
}

const knife = {
  down(ctx, start) {
    const trail = [start];
    return {
      move(p) { trail.push(p); ctx.overlay([{ type: 'poly', points: trail, cls: 'warm' }]); },
      up() {
        ctx.overlay([]);
        if (trail.length < 2) return;
        const path = simplifyPoints(trail, 1 / ctx.scale());
        const replace = new Map();
        for (const shape of workingSet(ctx)) {
          const pieces = knifeCut(shape, path);
          if (pieces) replace.set(shape.id, pieces);
        }
        if (ctx.store.applyNodes('Knife cut', { replace })) ctx.status('Shapes cut');
        else ctx.status('Knife: drag all the way across a closed shape');
      },
      cancel() { ctx.overlay([]); },
    };
  },
};

const strokeTargets = (ctx) => workingSet(ctx).filter((shape) => shape.kind === 'path' || shape.kind === 'line');

/** Position along the path (0..1) closest to `p`. */
function nearestT(shape, p, limit) {
  const outline = anchorsOf(shape);
  let best = null;
  for (const sample of lengthSamples(outline.points, outline.closed, 2)) {
    const d = distance(p, sample);
    if (d <= limit && (!best || d < best.d)) best = { d, t: sample.t, point: sample };
  }
  return best;
}

const widthTool = {
  hotkey: 'Shift+w',
  down(ctx, start) {
    let found = null;
    for (const shape of strokeTargets(ctx)) {
      const near = nearestT(shape, start, Math.max(8 / ctx.scale(), shape.style.strokeWidth));
      if (near && (!found || near.d < found.d)) found = { ...near, shape };
    }
    if (!found) { ctx.status('Width: drag outward from a path'); return null; }
    let next = null;
    return {
      move(p) {
        next = toPathShape(structuredClone(found.shape));
        next.style.stroke ||= next.style.fill || '#1e3a8a';
        const others = (next.geometry.widths || []).filter((stop) => Math.abs(stop.t - found.t) > 0.03);
        next.geometry.widths = [...others, { t: found.t, width: Math.round(distance(found.point, p) * 20) / 10 }];
        ctx.preview([next]);
        ctx.overlay([{ type: 'line', a: found.point, b: p, cls: 'warm' }, { type: 'circle', at: p, r: 4, cls: 'handle-dot' }]);
      },
      up() { ctx.overlay([]); if (next) ctx.store.applyNodes('Adjust stroke width', { replace: new Map([[next.id, next]]) }); },
      cancel() { ctx.overlay([]); ctx.clearPreview(); },
    };
  },
  dblclick(ctx, p) {
    for (const shape of strokeTargets(ctx)) {
      if (!shape.geometry.widths || !nearestT(shape, p, 10 / ctx.scale())) continue;
      const next = structuredClone(shape);
      delete next.geometry.widths;
      ctx.store.applyNodes('Reset stroke width', { replace: new Map([[next.id, next]]) });
      ctx.status('Stroke width reset');
      return;
    }
  },
};

/** Drag any part of a path; neighbouring anchors follow with a soft falloff. */
const reshape = {
  overlay: (ctx) => anchorGuides(leaves(ctx.store.selectedNodes())),
  down(ctx, start) {
    const found = nearestOnOutline(workingSet(ctx), start, 10 / ctx.scale());
    if (!found) return null;
    ctx.store.select([found.shape.id]);
    const { points, index, closed } = anchorAt(found, 8 / ctx.scale());
    const size = boundsOfNodes([found.shape]);
    const reach = Math.max(size.width, size.height, 40) / 2;
    let next = null;
    return {
      move(p) {
        const dx = p.x - start.x, dy = p.y - start.y;
        next = toPathShape(structuredClone(found.shape));
        next.geometry.closed = closed;
        next.geometry.points = points.map((point, i) => {
          const d = distance(point, points[index]);
          const weight = i === index ? 1 : d < reach ? (1 - d / reach) ** 2 : 0;
          return applyWeighted(point, dx * weight, dy * weight);
        });
        ctx.preview([next]);
      },
      up() { if (next) ctx.store.applyNodes('Reshape path', { replace: new Map([[next.id, next]]) }); },
      cancel: () => ctx.clearPreview(),
    };
  },
};

function applyWeighted(point, dx, dy) {
  const shift = (q) => applyMatrix([1, 0, 0, 1, dx, dy], q);
  return {
    ...shift(point),
    ...(point.inHandle ? { inHandle: shift(point.inHandle) } : {}),
    ...(point.outHandle ? { outHandle: shift(point.outHandle) } : {}),
  };
}

export const transformTools = { rotate, reflect, scale, shear, freeTransform, reshape, scissors, knife, width: widthTool };
