/** Puppet Warp (lite): click to pin, drag a pin to bend the selected artwork around the other pins. */

import { boundsOfNodes, densifyShape, mapShape } from '../../core/shapeMap.js';
import { puppetDisplace } from '../../core/distort.js';
import { distance, workingSet } from './shared.js';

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
};
