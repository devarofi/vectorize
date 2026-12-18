/** Group Selection, Path Eraser, Join and Convert Anchor Point. */

import { createEllipse, createPath, createRect, findShape, shapeBounds } from '../../core/document.js';
import { autoSmooth, distanceToTrail, flattenOutline, resample, simplifyPoints } from '../../core/freeform.js';
import { toPathShape } from '../../core/shapeMap.js';
import { anchorGuides, anchorsOf, distance, hitLeaf, leaves, nearestAnchor, nodeById, pathLike, workingSet } from './shared.js';

const groupSelect = {
  cursor: 'default',
  down(ctx, p, e) {
    const hit = hitLeaf(ctx, p);
    const selected = ctx.store.selection.peek();
    if (!hit) { if (!e.shiftKey) ctx.store.clearSelection(); return null; }
    // Each further click on the same artwork climbs one group level.
    const chain = [...findShape(ctx.store.doc.peek(), hit.id).path, hit.id].reverse();
    const level = chain.findIndex((id) => selected.includes(id));
    const next = level >= 0 && level < chain.length - 1 ? chain[level + 1] : level >= 0 ? chain[level] : chain[0];
    ctx.store.select(e.shiftKey ? [...selected.filter((id) => !chain.includes(id)), next] : [next]);
    return null;
  },
};

/** Parts of an outline that the trail does not touch, or null when untouched. */
function erasedRuns(shape, trail, radius) {
  const outline = anchorsOf(shape);
  if (!outline) return null;
  const flat = flattenOutline(outline.points, outline.closed);
  const samples = resample(outline.closed ? [...flat, flat[0]] : flat, Math.max(radius / 4, 0.5));
  const runs = [[]];
  let hit = false;
  for (const point of samples) {
    if (distanceToTrail(point, trail) <= radius) { hit = true; runs.push([]); } else runs.at(-1).push(point);
  }
  if (!hit) return null;
  // On a closed outline the first and last runs are the same stretch.
  if (outline.closed && runs.length > 1 && runs[0].length && runs.at(-1).length) runs[0] = [...runs.pop(), ...runs[0]];
  return runs.filter((run) => run.length >= 2).map((run) => pathLike(shape, simplifyPoints(run, 0.4), false));
}

const pathEraser = {
  brush: 8,
  down(ctx, start) {
    const trail = [start];
    const changes = () => {
      const replace = new Map();
      for (const shape of workingSet(ctx)) {
        const pieces = erasedRuns(shape, trail, ctx.radius);
        if (pieces) replace.set(shape.id, pieces);
      }
      return replace;
    };
    return {
      move(p) { trail.push(p); ctx.overlay([{ type: 'poly', points: trail, cls: 'warm strong' }]); },
      up() { ctx.overlay([]); if (ctx.store.applyNodes('Erase path', { replace: changes() })) ctx.status('Path erased'); },
      cancel() { ctx.overlay([]); },
    };
  },
};

const openPaths = (ctx) => workingSet(ctx).filter((s) => (s.kind === 'path' && !s.geometry.closed) || s.kind === 'line');

/** Endpoints of open paths close to the scrubbed trail, nearest first. */
function endpointsNear(ctx, trail, radius) {
  return openPaths(ctx).flatMap((shape) => {
    const points = anchorsOf(shape).points;
    return [0, points.length - 1].map((index) => ({ shape, index, point: points[index], d: distanceToTrail(points[index], trail) }));
  }).filter((end) => end.d <= radius).sort((a, b) => a.d - b.d);
}

const reversed = (points) => points.slice().reverse().map((p) => ({
  x: p.x, y: p.y,
  ...(p.outHandle ? { inHandle: p.outHandle } : {}),
  ...(p.inHandle ? { outHandle: p.inHandle } : {}),
}));

function joinEnds(ctx, a, b) {
  if (a.shape.id === b.shape.id) {
    const closed = toPathShape(structuredClone(a.shape));
    const points = closed.geometry.points;
    if (points.length < 3) return false;
    if (distance(points[0], points.at(-1)) < 2) points.pop();
    closed.geometry.closed = true;
    return ctx.store.applyNodes('Close path', { replace: new Map([[a.shape.id, closed]]), select: [a.shape.id] });
  }
  const first = anchorsOf(a.shape).points, second = anchorsOf(b.shape).points;
  const head = a.index === 0 ? reversed(first) : first.slice();
  const tail = b.index === 0 ? second.slice() : reversed(second);
  if (distance(head.at(-1), tail[0]) < 2) {
    const { outHandle } = tail.shift();
    head[head.length - 1] = { ...head.at(-1), ...(outHandle ? { outHandle } : {}) };
  }
  const joined = { ...pathLike(a.shape, [...head, ...tail], false), id: a.shape.id };
  return ctx.store.applyNodes('Join paths', { replace: new Map([[a.shape.id, joined], [b.shape.id, null]]), select: [a.shape.id] });
}

const join = {
  overlay: (ctx) => openPaths(ctx).flatMap((shape) => {
    const points = anchorsOf(shape).points;
    return [points[0], points.at(-1)].map((at) => ({ type: 'circle', at, r: 4, cls: 'handle-dot' }));
  }),
  down(ctx, start) {
    const trail = [start];
    return {
      move(p) { trail.push(p); ctx.overlay([{ type: 'poly', points: trail, cls: 'cool' }]); },
      up() {
        ctx.overlay([]);
        const ends = endpointsNear(ctx, trail, 14 / ctx.scale());
        if (!ends.length) { ctx.status('Join: scrub across two open path ends'); return; }
        const a = ends[0];
        // A single click joins the touched end with the closest other end.
        const others = ends.length > 1 ? ends.slice(1) : endpointsNear(ctx, [a.point], 60 / ctx.scale()).filter((b) => b.shape !== a.shape || b.index !== a.index);
        const b = others.find((end) => end.shape.id !== a.shape.id || end.index !== a.index);
        if (b && joinEnds(ctx, a, b)) ctx.status('Paths joined');
        else ctx.status('Join: no second end nearby');
      },
      cancel() { ctx.overlay([]); },
    };
  },
};

const editable = (ctx) => leaves(ctx.store.selectedNodes()).filter((s) => anchorsOf(s));

const convertAnchor = {
  overlay: (ctx) => anchorGuides(editable(ctx)),
  down(ctx, start) {
    const shapes = editable(ctx);
    // A handle drag moves that handle alone, breaking the smooth join.
    let handle = null;
    for (const shape of shapes) {
      anchorsOf(shape).points.forEach((point, index) => {
        for (const name of ['inHandle', 'outHandle']) if (point[name] && distance(point[name], start) <= 8 / ctx.scale()) handle = { shape, index, name };
      });
    }
    let target = handle || nearestAnchor(ctx, shapes, start) || nearestAnchor(ctx, ctx.store.selectableShapes(), start);
    if (!target) {
      const hit = hitLeaf(ctx, start);
      ctx.store.select(hit ? [hit.id] : []);
      return null;
    }
    ctx.store.select([target.shape.id]);
    const { id } = target.shape;
    let next = null;
    const rebuild = (mutate) => {
      next = toPathShape(structuredClone(nodeById(ctx, id)));
      mutate(next.geometry.points, next.geometry.closed);
      ctx.preview([next]);
      ctx.overlay(anchorGuides([next]));
    };
    return {
      move(p) {
        if (distance(start, p) * ctx.scale() < 3 && !next) return;
        rebuild((points) => {
          const anchor = points[target.index];
          if (handle) anchor[handle.name] = { x: p.x, y: p.y };
          else {
            anchor.outHandle = { x: p.x, y: p.y };
            anchor.inHandle = { x: anchor.x * 2 - p.x, y: anchor.y * 2 - p.y };
          }
        });
      },
      up() {
        ctx.overlay([]);
        if (!next && !handle) rebuild((points, closed) => {
          const anchor = points[target.index];
          if (anchor.inHandle || anchor.outHandle) { delete anchor.inHandle; delete anchor.outHandle; } else {
            points[target.index] = autoSmooth(points, closed, new Set([target.index]))[target.index];
          }
        });
        if (next) ctx.store.applyNodes('Convert anchor', { replace: new Map([[id, next]]) });
      },
      cancel() { ctx.overlay([]); ctx.clearPreview(); },
    };
  },
};

const shaper = {
  down(ctx, start) {
    const trail = [start], tol = () => Math.max(2 / ctx.scale(), 1);
    return {
      move(point) { trail.push(point); ctx.overlay([{ type: 'poly', points: trail, cls: 'strong' }]); },
      up() {
        ctx.overlay([]); if (trail.length < 3) return;
        const box = shapeBounds({ kind: 'path', geometry: { points: trail, closed: false } });
        const diagonal = Math.hypot(box.width, box.height) || 1, first = trail[0], last = trail.at(-1);
        const closed = Math.hypot(first.x-last.x, first.y-last.y) <= Math.max(10/ctx.scale(), diagonal*.08);
        let points = simplifyPoints(trail, Math.max(tol(), diagonal*.025));
        if (closed && points.length > 2 && Math.hypot(points[0].x-points.at(-1).x, points[0].y-points.at(-1).y) < tol()) points = points.slice(0,-1);
        const style = ctx.store.newStyle({ open: !closed }); let made;
        if (closed && box.width > tol() && box.height > tol()) {
          const cx=box.x+box.width/2, cy=box.y+box.height/2, radii=trail.map(p=>Math.hypot(p.x-cx,p.y-cy));
          const mean=radii.reduce((a,b)=>a+b,0)/radii.length, variance=radii.reduce((a,b)=>a+(b-mean)**2,0)/radii.length;
          const circle=mean>0 && Math.sqrt(variance)/mean<.14 && Math.abs(box.width-box.height)/Math.max(box.width,box.height)<.18;
          if(circle) made=createEllipse({x:box.x,y:box.y,width:box.width,height:box.height},style);
          else { const rectangle=points.length===4 && points.every((p,i)=>{const a=points[(i+3)%4],b=points[(i+1)%4],u={x:a.x-p.x,y:a.y-p.y},v={x:b.x-p.x,y:b.y-p.y},d=Math.hypot(u.x,u.y)*Math.hypot(v.x,v.y)||1;return Math.abs((u.x*v.x+u.y*v.y)/d)<.2;}); made=rectangle?createRect(box.x,box.y,box.width,box.height,style):createPath(points,{closed:true},style); }
        } else made=createPath(points,{closed},style);
        made.name='Shaper'; ctx.store.addShape(made); ctx.status(made.kind==='ellipse'||made.kind==='rect'?'Shaper: recognized primitive':'Shaper: editable path created');
      }, cancel() { ctx.overlay([]); },
    };
  },
};

export const pathTools = { groupSelect, pathEraser, join, convertAnchor };
