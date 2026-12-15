/** Area Type, Type on a Path, Vertical Type and Touch Type. */

import { createText, shapeBounds } from '../../core/document.js';
import { shapeToPath } from '../../core/freeform.js';
import { glyphCorners, layoutText, setTextMeasurer } from '../../core/textLayout.js';
import { boxFromCorners } from '../../utils/geometry.js';
import { IDENTITY, applyMatrix, invert } from '../../core/shapeMap.js';
import { distance, hitLeaf, leaves } from './shared.js';

if (typeof document !== 'undefined' && document.createElement) {
  const context = document.createElement('canvas').getContext?.('2d');
  if (context) {
    setTextMeasurer((text, g) => {
      context.font = `${g.fontWeight || 400} ${g.fontSize}px ${g.fontFamily}`;
      return context.measureText(text).width;
    });
  }
}

/** Multi-line box over the canvas; Escape cancels, Enter or blur commits. */
function typeInto(ctx, at, size, commit) {
  const host = ctx.host();
  if (!host || typeof document === 'undefined') return;
  const svg = ctx.svg();
  const screen = ctx.screenPoint(at);
  const input = document.createElement('textarea');
  input.className = 'canvas-text-editor';
  input.setAttribute('aria-label', 'Text on canvas');
  input.maxLength = 2000;
  input.rows = 2;
  Object.assign(input.style, {
    left: `${(svg.offsetLeft || 0) + screen.x}px`, top: `${(svg.offsetTop || 0) + screen.y}px`,
    fontSize: `${Math.max(12, size * ctx.scale())}px`,
  });
  const close = (keep) => {
    if (ctx.memory.editor !== close) return;
    ctx.memory.editor = null;
    const value = input.value.trim();
    input.remove();
    if (keep && value) commit(value);
    ctx.render();
    window.dispatchEvent(new Event('keyup'));
  };
  ctx.memory.editor = close;
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') close(false);
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); close(true); }
  });
  input.addEventListener('blur', () => close(true));
  host.appendChild(input);
  setTimeout(() => input.focus(), 0);
}

function addText(ctx, at, content, flow, { fontSize = 32, label, replace = new Map() }) {
  const current = ctx.store.currentStyle.peek();
  const text = createText(at, { content: ' ', fontSize, name: label, style: current.fillChosen ? { fill: current.fill } : {} });
  text.geometry.text = content.slice(0, 2000);
  text.geometry.flow = flow;
  ctx.store.applyNodes(`Add ${label.toLowerCase()}`, { replace, add: [text], select: [text.id] });
}

/** Every type tool closes its own editor before doing anything else. */
const typeTool = (down) => ({
  cursor: 'text',
  exit(ctx) { ctx.memory.editor?.(true); },
  down(ctx, p, e) {
    if (ctx.memory.editor) { ctx.memory.editor(true); return null; }
    return down(ctx, p, e);
  },
});

const areaType = typeTool((ctx, start) => {
  let box = null;
  const open = (frame) => typeInto(ctx, frame, 24, (value) => addText(ctx, { x: frame.x, y: frame.y }, value,
    { type: 'area', width: frame.width, height: frame.height }, { fontSize: 24, label: 'Area type' }));
  return {
    move(p) { box = boxFromCorners(start, p); ctx.overlay([{ type: 'rect', box, cls: 'dashed' }]); },
    up() {
      ctx.overlay([]);
      if (box && box.width > 20 && box.height > 20) { open(box); return; }
      // A click inside an existing shape uses that shape's frame.
      const hit = hitLeaf(ctx, start);
      open(hit ? shapeBounds(hit) : { x: start.x, y: start.y, width: 240, height: 160 });
    },
    cancel: () => ctx.overlay([]),
  };
});

const typeOnPath = typeTool((ctx, p) => {
  const hit = hitLeaf(ctx, p, 8);
  const outline = hit && shapeToPath(hit);
  if (!outline) { ctx.status('Type on a path: click a path or shape outline'); return null; }
  return {
    up() {
      typeInto(ctx, p, 32, (value) => addText(ctx, outline.points[0], value,
        { type: 'path', points: structuredClone(outline.points), closed: outline.closed },
        { label: 'Type on path', replace: new Map([[hit.id, null]]) }));
    },
  };
});

const verticalType = typeTool((ctx, p) => ({
  up() { typeInto(ctx, p, 32, (value) => addText(ctx, ctx.snap(p), value.replace(/\n/g, ' '), { type: 'vertical' }, { label: 'Vertical type' })); },
}));

const textShapes = (ctx) => leaves(ctx.store.selectedNodes()).filter((s) => s.kind === 'text');

/** Point in the text's own coordinates (undoing any transform). */
const local = (shape, p) => applyMatrix(invert(shape.geometry.matrix || IDENTITY), p);
const world = (shape, p) => applyMatrix(shape.geometry.matrix || IDENTITY, p);

/** Handles of the glyph chosen with Touch Type: rotate on top, scale at right. */
function glyphHandles(glyph) {
  const [tl, tr, br, bl] = glyphCorners(glyph);
  const top = { x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2 };
  const bottom = { x: (bl.x + br.x) / 2, y: (bl.y + br.y) / 2 };
  return { corners: [tl, tr, br, bl], rotate: { x: top.x + (top.x - bottom.x) * 0.35, y: top.y + (top.y - bottom.y) * 0.35 }, scale: tr };
}

const chosenGlyph = (ctx) => {
  const picked = ctx.memory.glyph;
  const shape = picked && textShapes(ctx).find((s) => s.id === picked.id);
  const glyph = shape && layoutText(shape.geometry).find((item) => item.index === picked.index);
  return glyph ? { shape, glyph } : null;
};

const touchType = {
  hotkey: 'Shift+t',
  cursor: 'default',
  exit(ctx) { ctx.memory.glyph = null; },
  overlay(ctx) {
    const found = chosenGlyph(ctx);
    if (!found) return [];
    const handles = glyphHandles(found.glyph);
    return [
      { type: 'poly', points: handles.corners.map((p) => world(found.shape, p)), closed: true },
      { type: 'circle', at: world(found.shape, handles.rotate), r: 5, cls: 'handle-dot' },
      { type: 'circle', at: world(found.shape, handles.scale), r: 5, cls: 'handle-dot warm' },
    ];
  },
  down(ctx, p) {
    let found = chosenGlyph(ctx);
    const near = (q) => found && distance(world(found.shape, q), p) <= 9 / ctx.scale();
    let mode = found && near(glyphHandles(found.glyph).rotate) ? 'rotate' : found && near(glyphHandles(found.glyph).scale) ? 'scale' : null;
    if (!mode) {
      const hit = hitLeaf(ctx, p);
      const q = hit?.kind === 'text' && local(hit, p);
      const glyph = q && layoutText(hit.geometry).find((item) => {
        const [tl, tr, br] = glyphCorners(item);
        const along = (a, b) => ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / (distance(a, b) ** 2 || 1);
        const u = along(tl, tr), v = along(tr, br);
        return u >= 0 && u <= 1 && v >= 0 && v <= 1;
      });
      ctx.memory.glyph = glyph ? { id: hit.id, index: glyph.index } : null;
      ctx.store.select(glyph ? [hit.id] : []);
      if (!glyph) return null;
      found = { shape: hit, glyph };
      mode = 'move';
    }
    const { shape, glyph } = found;
    const start = local(shape, p);
    const before = shape.geometry.glyphs?.[glyph.index] || {};
    let next = null;
    return {
      move(point) {
        const q = local(shape, point);
        const change = { dx: 0, dy: 0, rotate: 0, scale: 1, ...before };
        if (mode === 'move') { change.dx += q.x - start.x; change.dy += q.y - start.y; }
        const angle = (r) => Math.atan2(r.y - glyph.y, r.x - glyph.x) * 180 / Math.PI;
        if (mode === 'rotate') change.rotate += angle(q) - angle(start);
        if (mode === 'scale') change.scale = Math.min(10, Math.max(0.1, change.scale * distance(q, glyph) / (distance(start, glyph) || 1)));
        next = structuredClone(shape);
        next.geometry.glyphs = { ...next.geometry.glyphs, [glyph.index]: change };
        ctx.preview([next]);
      },
      up() {
        if (next) ctx.store.applyNodes('Touch type', { replace: new Map([[next.id, next]]), select: [next.id] });
      },
      cancel: () => ctx.clearPreview(),
    };
  },
};

export const typeTools = { areaType, typeOnPath, verticalType, touchType };
