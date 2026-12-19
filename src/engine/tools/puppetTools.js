/** Puppet Warp (lite): click to pin, drag a pin to bend the selected artwork around the other pins. */

import { boundsOfNodes, densifyShape, mapShape } from '../../core/shapeMap.js';
import { emptyMesh, meshGrid, puppetDisplace } from '../../core/distort.js';
import { distance, workingSet } from './shared.js';

/** Mesh being edited for the current selection: stored on a live envelope or fresh and flat. */
function meshState(ctx) {
  const nodes = ctx.store.selectedNodes().filter((n) => ['path', 'rect', 'ellipse'].includes(n.kind));
  if (!nodes.length) return null;
  const live = nodes.find((n) => n.envelope?.mesh);
  if (live) { const m = live.envelope.mesh; return { rows: m.rows, cols: m.cols, offsets: m.offsets, box: m.box }; }
  const n = ctx.store.getMeshGrid();
  return { rows: n, cols: n, offsets: emptyMesh(n, n), box: boundsOfNodes(nodes) };
}

const pinsOf = (ctx) => (ctx.memory.pins ||= []);

export const puppetTools = {
  puppet: {
    overlay: (ctx) => pinsOf(ctx).map((at, i) => ({ type: 'circle', at, r: 6, cls: i === ctx.memory.activePin ? 'handle-dot' : 'handle-dot' })),
    exit: (ctx) => { ctx.memory.pins = []; ctx.memory.key = ''; },
    down(ctx, start) {
      const selected = ctx.store.selectedNodes();
      if (!selected.length) { ctx.status('Puppet Warp: select artwork first'); return { move() {}, up() {}, cancel() {} }; }
      const key = selected.map((n) => n.id).join(',');
      if (ctx.memory.key !== key) { ctx.memory.key = key; ctx.memory.pins = []; }
      const pins = pinsOf(ctx);
      const reach = 10 / ctx.scale();
      let index = pins.findIndex((pin) => distance(pin, start) <= reach);
      if (index < 0) { pins.push({ x: start.x, y: start.y }); index = pins.length - 1; }
      const originals = workingSet(ctx).filter((n) => n.kind !== 'text' && n.kind !== 'mesh');
      const box = boundsOfNodes(originals);
      const step = Math.max(2, Math.max(box.width, box.height) / 120);
      const dense = originals.map((node) => densifyShape(node, step));
      const fixed = pins.map((pin, i) => ({ at: { ...pin }, i }));
      let working = dense, moved = false, target = { ...pins[index] };
      return {
        move(p) {
          moved = true;
          target = p;
          const set = fixed.map(({ at, i }) => ({ at, dx: i === index ? p.x - at.x : 0, dy: i === index ? p.y - at.y : 0 }));
          working = dense.map((node) => mapShape(node, (pt) => {
            const q = puppetDisplace(pt, set, box);
            return { ...pt, x: q.x, y: q.y };
          }));
          ctx.preview(working);
        },
        up() {
          if (moved) {
            ctx.store.applyNodes('Puppet warp', { replace: new Map(working.map((node) => [node.id, node])) });
            pins[index] = { x: target.x, y: target.y };
          }
          ctx.clearPreview();
          ctx.render();
        },
        cancel() { ctx.clearPreview(); },
      };
    },
  },

  /** Envelope Mesh: drag control points of a grid laid over the selection. */
  envelopeMesh: {
    overlay: (ctx) => {
      const grid = meshState(ctx);
      if (!grid) return [];
      const base = meshGrid(grid.box, grid.rows, grid.cols);
      const pts = base.map((p, i) => ({ x: p.x + grid.offsets[i].dx, y: p.y + grid.offsets[i].dy }));
      const lines = [];
      for (let r = 0; r <= grid.rows; r += 1) for (let c = 0; c <= grid.cols; c += 1) {
        const i = r * (grid.cols + 1) + c;
        if (c < grid.cols) lines.push({ type: 'line', a: pts[i], b: pts[i + 1], cls: 'dashed' });
        if (r < grid.rows) lines.push({ type: 'line', a: pts[i], b: pts[i + grid.cols + 1], cls: 'dashed' });
      }
      return [...lines, ...pts.map((at) => ({ type: 'circle', at, r: 5, cls: 'handle-dot' }))];
    },
    down(ctx, start) {
      const grid = meshState(ctx);
      if (!grid) { ctx.status('Envelope Mesh: select a path or shape'); return { move() {}, up() {}, cancel() {} }; }
      const base = meshGrid(grid.box, grid.rows, grid.cols);
      const reach = 10 / ctx.scale();
      let best = -1, bestD = reach;
      base.forEach((p, i) => { const d = distance({ x: p.x + grid.offsets[i].dx, y: p.y + grid.offsets[i].dy }, start); if (d <= bestD) { bestD = d; best = i; } });
      if (best < 0) return { move() {}, up() {}, cancel() {} };
      const offsets = grid.offsets.map((o) => ({ ...o }));
      let moved = false;
      return {
        move(p) {
          moved = true;
          offsets[best] = { dx: p.x - base[best].x, dy: p.y - base[best].y };
          const built = ctx.store.buildEnvelopeNodes({ type: 'mesh', rows: grid.rows, cols: grid.cols, offsets, box: grid.box });
          if (built) ctx.preview(built.nodes);
        },
        up() {
          ctx.clearPreview();
          if (moved) ctx.store.envelopeMeshSelected(grid.rows, grid.cols, offsets, grid.box);
          ctx.render();
        },
        cancel() { ctx.clearPreview(); },
      };
    },
  },
};
