/**
 * Symbol Sprayer and the seven tools that adjust sprayed instances. A symbol
 * set is an ordinary group whose children are copies marked `symbol`.
 */

import { createPath, translateShape } from '../../core/document.js';
import { radialPoints } from '../../core/freeform.js';
import { boundsOfNodes, centerOf, rotation, scaling, transformShape } from '../../core/shapeMap.js';
import { nextId } from '../../core/id.js';
import { distance, leaves } from './shared.js';

const falloff = (d, radius) => (d < radius ? 1 - (d / radius) ** 2 : 0);
const group = (name, children, extra) => ({ id: nextId('group'), kind: 'group', name, visible: true, locked: false, children, ...extra });
const topNodes = (ctx) => ctx.store.doc.peek().layers.filter((l) => l.visible && !l.template).flatMap((l) => l.shapes);
const isSet = (node) => node.kind === 'group' && node.symbolSet;

/** Sets to work on: the selected ones, else all of them. */
function symbolSets(ctx) {
  const chosen = ctx.store.selectedNodes().filter(isSet);
  return chosen.length ? chosen : topNodes(ctx).filter(isSet);
}

function defaultSymbol(ctx) {
  const star = createPath(radialPoints({ x: 0, y: 0 }, 16, 5, -Math.PI / 2, 0.45), { closed: true }, { ...ctx.store.newStyle() });
  return [Object.assign(star, { name: 'Star' })];
}

function instanceOf(source, at) {
  const copy = structuredClone(source);
  const renumber = (item) => { item.id = nextId(item.kind); item.children?.forEach(renumber); };
  copy.forEach(renumber);
  const from = centerOf(boundsOfNodes(copy));
  copy.forEach((node) => translateShape(node, at.x - from.x, at.y - from.y));
  return group('Symbol', copy, { symbol: true });
}

const symbolSprayer = {
  hotkey: 'Shift+s',
  brush: 40,
  down(ctx, start, e) {
    const selected = ctx.store.selectedNodes();
    const art = selected.filter((node) => !isSet(node));
    if (art.length) ctx.memory.symbolSource = structuredClone(art);
    const source = ctx.memory.symbolSource || defaultSymbol(ctx);
    const target = selected.find(isSet) || null;
    const set = target ? structuredClone(target) : group('Symbol set', [], { symbolSet: true });
    const spacing = Math.max(12, ctx.radius * 0.7);
    let last = null, changed = false;
    const spray = (p, event) => {
      if (event.altKey) {
        const before = set.children.length;
        set.children = set.children.filter((item) => distance(centerOf(boundsOfNodes([item])), p) >= ctx.radius);
        changed ||= before !== set.children.length;
      } else {
        if (last && distance(last, p) < spacing) return;
        // A golden-angle jitter keeps the scatter even yet repeatable.
        const n = set.children.length, a = n * 2.39996, r = n ? ctx.radius * 0.6 * ((n * 0.618) % 1) : 0;
        set.children.push(instanceOf(source, { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r }));
        last = p;
        changed = true;
      }
      if (target) ctx.preview([set]); else ctx.preview([], [set]);
    };
    spray(start, e);
    return {
      move: spray,
      up() {
        if (!changed) { ctx.clearPreview(); return; }
        if (target) ctx.store.applyNodes('Spray symbols', { replace: new Map([[set.id, set.children.length ? set : null]]), select: set.children.length ? [set.id] : [] });
        else ctx.store.applyNodes('Spray symbols', { add: [set], select: [set.id] });
      },
      cancel: () => ctx.clearPreview(),
    };
  },
};

/**
 * A brush over symbol instances. `change(instance, info)` returns the new
 * instance; with `hold` it repeats while the button stays down.
 */
function symbolBrush(label, change, { hold = false } = {}) {
  return {
    brush: 40,
    down(ctx, start, e) {
      const sets = symbolSets(ctx).map((set) => structuredClone(set));
      if (!sets.length) { ctx.status(`${label}: spray some symbols first`); return null; }
      let last = start, current = start, touched = false;
      const step = (from, to, event) => {
        for (const set of sets) {
          set.children = set.children.map((item) => {
            const centre = centerOf(boundsOfNodes([item]));
            const weight = falloff(distance(centre, to), ctx.radius);
            if (!weight) return item;
            touched = true;
            return change(item, { from, to, weight, centre, event, ctx });
          });
        }
        ctx.preview(sets);
      };
      if (hold) step(start, start, e);
      const timer = hold ? setInterval(() => step(current, current, e), 80) : null;
      const stop = () => timer && clearInterval(timer);
      return {
        move(p, event) { current = p; step(last, p, event); last = p; },
        up() {
          stop();
          if (touched) ctx.store.applyNodes(label, { replace: new Map(sets.map((set) => [set.id, set])), select: ctx.store.selection.peek() });
          else ctx.clearPreview();
        },
        cancel() { stop(); ctx.clearPreview(); },
      };
    },
  };
}

const move = (item, dx, dy) => { const next = structuredClone(item); translateShape(next, dx, dy); return next; };

/** Edit the style of every shape inside an instance. */
function restyle(item, edit) {
  const next = structuredClone(item);
  leaves([next]).forEach((shape) => edit(shape.style));
  return next;
}

const hex = (color) => {
  const full = color.length <= 5 ? [...color.slice(1)].map((c) => c + c).join('') : color.slice(1);
  return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16));
};
const blend = (a, b, t) => (!a || !b ? b : `#${hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0')).join('')}`);
const clampOpacity = (v) => Math.round(Math.min(1, Math.max(0.05, v)) * 1000) / 1000;

export const symbolTools = {
  symbolSprayer,
  symbolShifter: symbolBrush('Symbol shifter', (item, { from, to, weight }) => move(item, (to.x - from.x) * weight, (to.y - from.y) * weight)),
  symbolScruncher: symbolBrush('Symbol scruncher', (item, { to, weight, centre, event }) => {
    const amount = (event.altKey ? -0.1 : 0.1) * weight;
    return move(item, (to.x - centre.x) * amount, (to.y - centre.y) * amount);
  }, { hold: true }),
  symbolSizer: symbolBrush('Symbol sizer', (item, { weight, centre, event }) => {
    const factor = 1 + (event.altKey ? -0.07 : 0.07) * weight;
    return transformShape(item, scaling(factor, factor, centre));
  }, { hold: true }),
  symbolSpinner: symbolBrush('Symbol spinner', (item, { from, to, weight, centre }) => (
    transformShape(item, rotation((to.x - from.x + to.y - from.y) * weight, centre))
  )),
  symbolStainer: symbolBrush('Symbol stainer', (item, { weight, event, ctx }) => {
    const tint = event.altKey ? '#ffffff' : ctx.store.currentStyle.peek().fill || '#ef4444';
    return restyle(item, (style) => { if (style.fill) style.fill = blend(style.fill, tint, 0.15 * weight); });
  }, { hold: true }),
  symbolScreener: symbolBrush('Symbol screener', (item, { weight, event }) => (
    restyle(item, (style) => { style.opacity = clampOpacity((style.opacity ?? 1) + (event.altKey ? 0.08 : -0.08) * weight); })
  ), { hold: true }),
  symbolStyler: symbolBrush('Symbol styler', (item, { weight, ctx }) => {
    const current = ctx.store.currentStyle.peek();
    return restyle(item, (style) => {
      if (current.fill) style.fill = blend(style.fill || current.fill, current.fill, 0.2 * weight);
      if (current.stroke) style.stroke = blend(style.stroke || current.stroke, current.stroke, 0.2 * weight);
      style.strokeWidth = Math.round((style.strokeWidth + (current.strokeWidth - style.strokeWidth) * 0.2 * weight) * 100) / 100;
    });
  }, { hold: true }),
};
