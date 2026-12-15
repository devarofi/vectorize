/** Warp, Twirl, Pucker, Bloat, Scallop, Crystallize and Wrinkle brushes. */

import { boundsOfNodes, centerOf, densifyShape, mapShape, relaxShape } from '../../core/shapeMap.js';
import { distance, workingSet } from './shared.js';

const falloff = (d, radius) => (d < radius ? (1 - (d / radius) ** 2) ** 2 : 0);
/** Repeatable pseudo-random value in -1..1 for a position. */
const noise = (p, salt) => {
  const value = Math.sin(p.x * 12.9898 + p.y * 78.233 + salt) * 43758.5453;
  return (value - Math.floor(value)) * 2 - 1;
};

const pointsOf = (node) => (node.kind === 'group' ? node.children.flatMap(pointsOf)
  : node.kind === 'text' ? []
    : node.kind === 'compound' ? node.geometry.subpaths.flatMap((ring) => ring.points)
      : node.geometry.points || []);

function clean(node) {
  for (const point of pointsOf(node)) delete point.done;
  return node;
}

/**
 * A brush session over dense copies of the artwork. `apply` moves points for
 * each pointer sample; `hold` keeps applying while the button stays down.
 */
function liquify(label, apply, { hold = false } = {}) {
  return {
    brush: 40,
    down(ctx, start, e) {
      const radius = ctx.radius;
      const reach = (node) => {
        const box = boundsOfNodes([node]);
        return Math.hypot(Math.max(box.x - start.x, 0, start.x - box.x - box.width), Math.max(box.y - start.y, 0, start.y - box.y - box.height));
      };
      const selected = ctx.store.selectedNodes();
      let originals = null, working = null, last = start, current = start, moved = false;
      const prepare = () => {
        originals = (selected.length ? workingSet(ctx) : ctx.store.selectableShapes().filter((node) => reach(node) <= radius * 2))
          .filter((node) => node.kind !== 'text');
        working = originals.map((node) => (node.kind === 'mesh' ? structuredClone(node) : densifyShape(node, Math.max(2, radius / 8))));
      };
      prepare();
      const touched = new Set();
      const step = (from, to, event) => {
        working = working.map((node, index) => {
          const centre = centerOf(boundsOfNodes([originals[index]]));
          if (!pointsOf(node).some((p) => distance(p, to) < radius)) return node;
          touched.add(node.id);
          return mapShape(node, (p) => apply(p, { from, to, radius, weight: falloff(distance(p, to), radius), centre, event }));
        });
        ctx.preview(working);
      };
      if (hold) step(start, start, e);
      const timer = hold ? setInterval(() => step(current, current, e), 60) : null;
      const stop = () => timer && clearInterval(timer);
      return {
        move(p, event) {
          moved = true;
          current = p;
          step(last, p, event);
          last = p;
        },
        up() {
          stop();
          if (!moved && !hold) step(start, start, e);
          const replace = new Map(working.filter((node) => touched.has(node.id)).map((node) => [node.id, clean(relaxShape(node, 0.3))]));
          ctx.store.applyNodes(label, { replace });
          ctx.clearPreview();
        },
        cancel() { stop(); ctx.clearPreview(); },
      };
    },
  };
}

const toward = (p, target, amount) => ({ x: p.x + (target.x - p.x) * amount, y: p.y + (target.y - p.y) * amount });

/**
 * Detail brushes push each point once by a fixed pattern, so holding the brush
 * in place does not turn the outline into noise. `done` marks moved points and
 * is stripped again when the shape is committed.
 */
const detail = (label, offset) => liquify(label, (p, info) => (
  info.weight <= 0.05 || p.done ? p : { ...offset(p, info), done: true }
));

const along = (p, centre, amount) => {
  const d = distance(p, centre) || 1;
  return { x: p.x + (p.x - centre.x) / d * amount, y: p.y + (p.y - centre.y) / d * amount };
};
const spike = (p) => ((Math.round(p.x + p.y) % 2 + 2) % 2 ? 1 : 0.25);

export const liquifyTools = {
  warp: { ...liquify('Warp', (p, { from, to, radius }) => {
    const weight = falloff(distance(p, from), radius);
    return { x: p.x + (to.x - from.x) * weight, y: p.y + (to.y - from.y) * weight };
  }), hotkey: 'Shift+r' },
  twirl: liquify('Twirl', (p, { to, weight, event }) => {
    const angle = (event.altKey ? -0.12 : 0.12) * weight;
    const c = Math.cos(angle), s = Math.sin(angle), dx = p.x - to.x, dy = p.y - to.y;
    return { x: to.x + dx * c - dy * s, y: to.y + dx * s + dy * c };
  }, { hold: true }),
  pucker: liquify('Pucker', (p, { to, weight }) => toward(p, to, 0.08 * weight), { hold: true }),
  bloat: liquify('Bloat', (p, { to, weight }) => toward(p, to, -0.08 * weight), { hold: true }),
  scallop: detail('Scallop', (p, { centre, radius, weight }) => along(p, centre, -radius * 0.25 * weight * spike(p))),
  crystallize: detail('Crystallize', (p, { centre, radius, weight }) => along(p, centre, radius * 0.3 * weight * spike(p))),
  wrinkle: detail('Wrinkle', (p, { radius, weight }) => ({
    x: p.x + noise(p, 1) * radius * 0.12 * weight, y: p.y + noise(p, 2) * radius * 0.12 * weight,
  })),
};
