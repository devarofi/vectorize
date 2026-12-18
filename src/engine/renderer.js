/**
 * SVG renderer — the "engine" view of the scene.
 *
 * Strategy for performance & memory:
 *  - One <g> per layer, one SVG node per shape, kept in an id -> node Map.
 *  - On every document/selection/preview change we run a keyed reconcile
 *    pass: nodes are created once, updated with setAttribute only when the
 *    computed attribute string differs, and removed when their shape is gone.
 *    No innerHTML rebuilds, no per-frame allocation churn.
 *  - Drag previews mutate ONLY the transform attribute of selected nodes;
 *    the full geometry sync happens once when the gesture commits.
 */

import { artboardsOf, findShape, shapeBounds } from '../core/document.js';
import { renderableShape, shapeToPath } from '../core/freeform.js';
import { handleVisibleSet } from '../core/pathEditing.js';
import { widthOutline } from '../core/widthProfile.js';
import { filterCss } from '../core/effects.js';
import { meshFacets } from '../core/mesh.js';
import { layoutText, needsLayout } from '../core/textLayout.js';
import { worldHandleAnchors } from '../core/hitTest.js';
import { regionKeyOf } from '../core/regions.js';
import { arrowheadsOf } from '../core/arrowheads.js';
import { selectionContours } from '../core/selectionOutline.js';
import { fmt } from '../utils/format.js';
import { screenToWorld, worldToScreen } from '../core/viewport.js';
import { chromeHaloAttrs, haloClassFor, syncOverlayHalos } from './overlayContrast.js';
import { isHighChromeContrast } from '../ui/chromeContrast.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HANDLE_SIZE = 8; // screen px
const SELECTION_ANCHOR_SIZE = 5; // screen px
const SELECTION_ANCHOR_SPACING = 7; // dense polylines show a thinned set
const SELECTION_ANCHOR_LIMIT = 1500;
const PATH_TOOLS = ['directSelect', 'anchor', 'addAnchor', 'deleteAnchor'];

/** Minimal element helper (SVG needs createElementNS). */
function el(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

export class SvgRenderer {
  /**
   * @param {{ svg: SVGSVGElement, store: Object }} opts
   *  store exposes peek-able states: doc, viewport, selection, dragPreview…
   */
  constructor({ svg, store }) {
    this.svg = svg;
    this.store = store;
    /** id -> { node, kind, sig } cached shape nodes */
    this.nodes = new Map();
    this.layerGroup = new Map();

    // Static scaffolding.
    this.artboardRect = el('rect', { class: 'artboard', x: 0, y: 0 });
    this.gridPattern = null;
    this.gridRect = el('rect', { class: 'document-grid', 'pointer-events': 'none', visibility: 'hidden' });
    this.sceneRoot = el('g', { class: 'scene' });      // pan/zoom applied here
    this.overlayRoot = el('g', { class: 'overlay' });  // screen-space chrome
    this.defs = el('defs');
    this.gradientNodes = new Map();
    this.imageNodes = new Map();
    this.patternNodes = new Map();
    this.opacityMaskNodes = new Map();
    this.clipNodes = new Map();
    this.markerNodes = new Map(); // shape id -> markers in <defs>
    this._isoIds = null;
    this.svg.append(this.defs, this.artboardRect, this.sceneRoot, this.overlayRoot);

    this.overlay = {
      // Every glyph below is two-tone: a live colour with a dark halo painted
      // under it (paint-order: stroke), so it survives white art and dark canvas.
      outline: el('rect', { class: 'sel-outline', fill: 'none', visibility: 'hidden' }),
      handles: {},
      rotationControls: el('g', { class: 'rotation-controls', 'pointer-events': 'none', display: 'none' }),
      rotationStem: el('line', { class: 'rotation-stem' }),
      rotationHandle: el('circle', { class: 'rotation-handle', r: 5, visibility: 'visible' }),
      ghost: el('rect', { class: haloClassFor('ghost ghost-rect'), visibility: 'hidden', ...chromeHaloAttrs() }),
      ghostEllipse: el('ellipse', { class: haloClassFor('ghost ghost-ellipse'), visibility: 'hidden', ...chromeHaloAttrs() }),
      ghostLine: el('line', { class: haloClassFor('ghost ghost-line'), visibility: 'hidden', ...chromeHaloAttrs() }),
      ghostPath: el('path', { class: haloClassFor('ghost ghost-path ghost-path-open'), visibility: 'hidden', ...chromeHaloAttrs() }),
      marquee: el('rect', { class: haloClassFor('marquee'), fill: 'rgba(125,211,252,.12)', stroke: '#7dd3fc', 'stroke-width': 1, 'stroke-dasharray': '3 3', visibility: 'hidden', ...chromeHaloAttrs() }),
      penPath: el('polyline', { class: 'pen-preview', visibility: 'hidden' }),
      penAnchors: el('g', { class: 'pen-anchors' }),
      penCursor: el('circle', { class: 'pen-cursor', r: 4, visibility: 'hidden' }),
      anchors: el('g', { class: 'interaction-anchors', 'pointer-events': 'none' }),
      guides: el('g', { class: 'interaction-guides', 'pointer-events': 'none' }),
      // Raster-brush footprint: blue core + mid-grey halo so the ring is visible
      // on white, dark and coloured artwork (same two-tone scheme as chrome).
      brushCursor: el('circle', { class: 'brush-cursor', fill: 'rgba(59,130,246,.08)', stroke: '#3b82f6', 'stroke-width': 1, visibility: 'hidden', 'pointer-events': 'none', ...chromeHaloAttrs() }),
      brushCursorRing: el('circle', { class: 'brush-cursor-ring', visibility: 'hidden', 'pointer-events': 'none' }),
      dimensions: el('text', { class: 'interaction-dimensions', 'text-anchor': 'middle', visibility: 'hidden', 'pointer-events': 'none' }),
      regions: el('g', { class: 'region-previews', 'pointer-events': 'none' }),
    };
    this.overlay.rotationControls.append(this.overlay.rotationStem, this.overlay.rotationHandle);
    // Handles live in their own group so they can be hidden as a unit.
    this.handleGroup = el('g', { class: 'handles' });
    for (const name of Object.keys(worldHandleAnchors({ x: 0, y: 0, width: 1, height: 1 }))) {
      const h = el('rect', {
        class: `handle handle-${name}`,
        width: HANDLE_SIZE, height: HANDLE_SIZE,
        fill: '#ffffff', stroke: '#0284c7', 'stroke-width': 1,
        'data-handle': name, ...chromeHaloAttrs(),
      });
      this.overlay.handles[name] = h;
      this.handleGroup.append(h);
    }
    this.pathEditingRoot = el('g', { class: 'path-editing-anchors', 'pointer-events': 'none' });
    // Traces of the selected objects themselves, under the box and handles.
    this.selectionRoot = el('g', { class: 'selection-paths', 'pointer-events': 'none' });
    // Thin highlight of the object under the pointer, plus a Smart-Guide style label.
    this.guideRoot = el('g', { class: 'ruler-guides', 'pointer-events': 'none' });
    this.hoverRoot = el('g', { class: 'hover-highlight', 'pointer-events': 'none' });
    this.hoverLabel = el('text', { class: 'interaction-label', visibility: 'hidden', 'pointer-events': 'none' });
    this.overlayRoot.prepend(this.overlay.brushCursorRing);
    this.overlayRoot.append(this.guideRoot, this.hoverRoot, this.hoverLabel, this.selectionRoot, this.overlay.outline, this.handleGroup, this.overlay.rotationControls, this.overlay.ghost, this.overlay.ghostEllipse, this.overlay.ghostLine, this.overlay.ghostPath, this.overlay.marquee, this.overlay.penPath, this.overlay.penAnchors, this.overlay.penCursor, this.overlay.guides, this.overlay.anchors, this.overlay.brushCursor, this.overlay.dimensions, this.overlay.regions, this.pathEditingRoot);
  }

  /* ---------------------------------------------------------------- */
  /* Main entry                                                        */
  /* ---------------------------------------------------------------- */

  /** Full reactive sync: cheap diffing, safe to call on every state bump. */
  render() {
    const vp = this.store.viewport.peek();
    const doc = this.store.doc.peek();
    const preview = this.store.dragPreview.peek();
    const resizePreview = this.store.resizePreview.peek();
    const rotationPreview = this.store.rotationPreview.peek();
    const pathEditPreview = this.store.pathEditPreview?.peek() || null;
    this._draft = this.store.draftShapes?.peek() || null;
    const selected = new Set(this.store.selection.peek());
    const mode = this.store.viewMode?.peek?.() || 'preview';
    this.svg.classList.toggle('view-outline', mode === 'outline');
    this.svg.classList.toggle('view-pixel', mode === 'pixel');
    this.svg.classList.toggle('view-cmyk-proof', !!this.store.cmykSoftProof?.peek?.());

    // Viewport transform: single group update, never re-renders children.
    this.sceneRoot.setAttribute(
      'transform',
      `translate(${fmt(vp.x)},${fmt(vp.y)}) scale(${fmt(vp.scale, 6)})`
    );
    this.svg.setAttribute('viewBox', `0 0 ${vp.width} ${vp.height}`);

    // Artboard backdrop: a user preference (never artwork), applied inline so a
    // dark or coloured backdrop can make light artwork visible again.
    this.artboardRect.style.fill = this.store.artboardBackground?.peek?.() || '#ffffff';
    const [primary, ...others] = artboardsOf(doc);
    for (const [key, value] of Object.entries({ x: primary.x, y: primary.y, width: primary.width, height: primary.height })) {
      this.artboardRect.setAttribute(key, value);
    }
    this.#syncExtraArtboards(others, this.artboardRect.style.fill, vp);
    this.artboardRect.setAttribute('transform',
      `translate(${fmt(vp.x)},${fmt(vp.y)}) scale(${fmt(vp.scale, 6)})`);

    // Document grid is a world-space overlay behind artwork, clipped to the
    // primary artboard. Pattern spacing follows document units and therefore
    // remains stable while zooming and panning.
    const gridStep = Math.max(1, Number(this.store.gridSize?.peek?.() || 0));
    const gridVisible = !!this.store.showGrid?.peek?.() && gridStep > 0;
    if (gridVisible) {
      if (!this.gridPattern) {
        this.gridPattern = el('pattern', { id: 'vectorize-document-grid', patternUnits: 'userSpaceOnUse' });
        this.gridPath = el('path', { fill: 'none', stroke: 'rgba(100,116,139,.32)', 'stroke-width': 0.7 });
        this.gridPattern.append(this.gridPath);
        this.defs.append(this.gridPattern);
      }
      this.gridPattern.setAttribute('width', String(gridStep));
      this.gridPattern.setAttribute('height', String(gridStep));
      this.gridPath.setAttribute('d', `M ${gridStep} 0 L 0 0 0 ${gridStep}`);
      this.gridRect.setAttribute('x', String(primary.x));
      this.gridRect.setAttribute('y', String(primary.y));
      this.gridRect.setAttribute('width', String(primary.width));
      this.gridRect.setAttribute('height', String(primary.height));
      this.gridRect.setAttribute('fill', 'url(#vectorize-document-grid)');
      this.gridRect.setAttribute('visibility', 'visible');
      this.sceneRoot.insertBefore(this.gridRect, this.sceneRoot.firstChild);
    } else {
      this.gridRect.setAttribute('visibility', 'hidden');
    }

    this.#syncGuides(doc, vp);

    // Layers → groups (order matters for z).
    this.#syncLayers(doc);

    // Shapes → nodes.
    const liveIds = new Set();
    this._isoIds = this.store.isolationIdSet ? this.store.isolationIdSet() : null;
    for (const layer of doc.layers) {
      const g = this.layerGroup.get(layer.id);
      if (!layer.visible) { g.setAttribute('display', 'none'); continue; }
      g.removeAttribute('display');
      for (const shape of layer.shapes) this.#syncShape(g, shape, vp, selected.has(shape.id), preview, resizePreview, rotationPreview, liveIds, pathEditPreview, selected);
      // The scene DOM must always paint in document order: when an object is
      // reordered without a geometry change, #syncShape leaves its node in the
      // old slot. Re-appending in array order keeps canvas paint order and
      // exported z-order identical to the document.
      for (const shape of layer.shapes) {
        const entry = this.nodes.get(shape.id);
        if (entry?.node && entry.node.parentNode === g) g.append(entry.node);
      }
    }
    if (this._draft?.add?.length) {
      this.draftGroup ||= el('g', { class: 'draft-shapes' });
      this.sceneRoot.append(this.draftGroup);
      for (const shape of this._draft.add) this.#syncShape(this.draftGroup, shape, vp, false, null, null, null, liveIds);
    }
    this.#pruneNodes(liveIds);

    // Overlay (screen space). During a move preview the selection box rides
    // along with the shapes via a screen-space offset.
    const overlayOffset = preview && preview.ids.length ? { x: preview.dx, y: preview.dy } : null;
    this.#renderSelectionPaths(doc, vp, selected, { preview, resizePreview, rotationPreview, pathEditPreview });
    this.#renderOverlay(doc, vp, selected, overlayOffset, resizePreview, rotationPreview);
    this.#renderPathEditing(doc, vp, selected, pathEditPreview);

    this.#renderToolOverlay();

    // Chrome contrast: every halo above is repainted from the live preference.
    syncOverlayHalos(this.overlayRoot, { high: isHighChromeContrast() });
  }

  /* ---------------------------------------------------------------- */
  /* Internals                                                         */
  /* ---------------------------------------------------------------- */

  #syncExtraArtboards(frames, fill, vp) {
    if (!frames.length && !this.extraArtboards) return;
    if (!this.extraArtboards) {
      this.extraArtboards = el('g', { class: 'extra-artboards' });
      this.svg.insertBefore(this.extraArtboards, this.sceneRoot);
    }
    this.extraArtboards.setAttribute('transform', `translate(${fmt(vp.x)},${fmt(vp.y)}) scale(${fmt(vp.scale, 6)})`);
    this.extraArtboards.replaceChildren(...frames.map((frame) => {
      const rect = el('rect', { class: 'artboard', x: frame.x, y: frame.y, width: frame.width, height: frame.height });
      rect.style.fill = fill;
      return rect;
    }));
  }

  #syncLayers(doc) {
    const wanted = new Set(doc.layers.map((l) => l.id));
    for (const [id, g] of this.layerGroup) {
      if (!wanted.has(id)) { g.remove(); this.layerGroup.delete(id); }
    }
    for (const layer of doc.layers) {
      if (!this.layerGroup.has(layer.id)) {
        const g = el('g', { 'data-layer': layer.id });
        this.layerGroup.set(layer.id, g);
      }
      // Re-append in document order each pass keeps z-order correct with
      // minimal DOM churn (append of an existing child is a move).
      this.sceneRoot.append(this.layerGroup.get(layer.id));
    }
  }

  #paintAttrs(shape) {
    const s = shape.style;
    const gradientId = `vectorize-gradient-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    return {
      fill: s.fillImage ? `url(#vectorize-image-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')})` : s.fillPattern ? `url(#vectorize-pattern-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')})` : s.fillGradient ? `url(#${gradientId})` : (s.fill || 'none'),
      stroke: s.stroke || 'none',
      'stroke-width': s.stroke ? fmt(s.strokeWidth) : '0',
      opacity: fmt(s.opacity),
      'stroke-linecap': s.strokeLinecap || 'butt',
      'stroke-linejoin': s.strokeLinejoin || 'miter',
      'stroke-miterlimit': fmt(s.strokeMiterLimit ?? 10),
      'clip-path': 'none',
      mask: s.opacityMask ? `url(#vectorize-opacity-mask-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')})` : 'none',
      'marker-start': 'none',
      'marker-end': 'none',
      'stroke-dasharray': s.strokeDasharray || 'none',
      'fill-rule': shape.kind === 'compound' ? 'evenodd' : 'nonzero',
      style: (s.blendMode && s.blendMode !== 'normal' ? `mix-blend-mode:${s.blendMode};` : '') + filterCss(s),
    };
  }

  #syncGuides(doc, vp) {
    const visible = this.store.showGuides?.peek?.() !== false;
    const preview = this.store.guidePreview?.peek?.() ?? null;
    const guides = (doc.guides ?? []).filter((g) => !(preview && preview.id === g.id));
    const all = preview ? [...guides, { id: preview.id ?? '__new', axis: preview.axis, position: preview.position }] : guides;
    const key = visible ? JSON.stringify([all, vp.x, vp.y, vp.scale, vp.width, vp.height]) : '';
    if (key === this._guideKey) return;
    this._guideKey = key;
    if (!visible) { this.guideRoot.replaceChildren(); return; }
    const width = Math.max(vp.width || 0, 4000), height = Math.max(vp.height || 0, 4000);
    this.guideRoot.replaceChildren(...all.map((g) => {
      const screen = g.axis === 'x' ? vp.x + g.position * vp.scale : vp.y + g.position * vp.scale;
      const d = g.axis === 'x' ? `M ${fmt(screen)} 0 V ${height}` : `M 0 ${fmt(screen)} H ${width}`;
      return el('path', { class: 'ruler-guide', d, 'data-guide-id': g.id, 'pointer-events': 'stroke', 'stroke-width': 10 });
    }));
  }

  #syncImage(shape) {
    const image = shape.style?.fillImage;
    const existing = this.imageNodes.get(shape.id);
    if (!image) { existing?.remove(); this.imageNodes.delete(shape.id); return; }
    const id = `vectorize-image-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    let pattern = existing;
    if (!pattern) {
      pattern = el('pattern', { id, patternUnits: 'objectBoundingBox', width: 1, height: 1 });
      this.imageNodes.set(shape.id, pattern);
      this.defs.append(pattern);
    }
    pattern.setAttribute('viewBox', `0 0 ${image.width} ${image.height}`);
    pattern.setAttribute('preserveAspectRatio', image.fit === 'stretch' ? 'none' : image.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice');
    let node = pattern.firstChild;
    if (!node) { node = el('image', {}); pattern.append(node); }
    node.setAttribute('width', image.width);
    node.setAttribute('height', image.height);
    if (node.getAttribute('href') !== image.href) node.setAttribute('href', image.href);
  }

  #syncPattern(shape) {
    const descriptor = shape.style?.fillPattern;
    const id = `vectorize-pattern-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    let pattern = this.patternNodes.get(shape.id);
    if (!descriptor) { pattern?.remove(); this.patternNodes.delete(shape.id); return; }
    if (!pattern) { pattern = el('pattern', { id, patternUnits: 'userSpaceOnUse' }); this.patternNodes.set(shape.id, pattern); this.defs.append(pattern); }
    const size = Math.max(4, Math.min(256, Number(descriptor.size) || 16));
    pattern.setAttribute('width', String(size)); pattern.setAttribute('height', String(size));
    pattern.setAttribute('patternTransform', `rotate(${Number(descriptor.angle) || 0})`);
    const color = descriptor.color || '#1e3a8a', bg = descriptor.background || 'none';
    const children = [];
    if (bg !== 'none') children.push(el('rect', { x: 0, y: 0, width: size, height: size, fill: bg }));
    if (descriptor.type === 'dots') children.push(el('circle', { cx: size / 2, cy: size / 2, r: Math.max(1, size * 0.12), fill: color }));
    else if (descriptor.type === 'checker') { children.push(el('rect', { x: 0, y: 0, width: size / 2, height: size / 2, fill: color })); children.push(el('rect', { x: size / 2, y: size / 2, width: size / 2, height: size / 2, fill: color })); }
    else if (descriptor.type === 'crosshatch') children.push(el('path', { d: `M 0 0 L ${size} ${size} M ${size} 0 L 0 ${size}`, fill: 'none', stroke: color, 'stroke-width': Math.max(1, size * 0.07) }));
    else children.push(el('path', { d: `M 0 0 L ${size} ${size}`, fill: 'none', stroke: color, 'stroke-width': Math.max(1, size * 0.12) }));
    pattern.replaceChildren(...children);
  }

  #syncOpacityMask(shape) {
    const descriptor = shape.style?.opacityMask;
    const id = `vectorize-opacity-mask-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const existing = this.opacityMaskNodes.get(shape.id);
    if (!descriptor) { existing?.remove(); this.opacityMaskNodes.delete(shape.id); return; }
    let mask = existing;
    if (!mask) { mask = el('mask', { id, maskUnits: 'objectBoundingBox', maskContentUnits: 'objectBoundingBox' }); this.opacityMaskNodes.set(shape.id, mask); this.defs.append(mask); }
    const gradientId = `${id}-gradient`, tag = descriptor.type === 'radial' ? 'radialGradient' : 'linearGradient';
    const gradient = el(tag, { id: gradientId });
    if (tag === 'radialGradient') { gradient.setAttribute('cx', '0.5'); gradient.setAttribute('cy', '0.5'); gradient.setAttribute('r', '0.7'); }
    else { const angle = (Number(descriptor.angle) || 0) * Math.PI / 180, dx = Math.cos(angle) * 0.5, dy = Math.sin(angle) * 0.5; gradient.setAttribute('x1', String(0.5 - dx)); gradient.setAttribute('y1', String(0.5 - dy)); gradient.setAttribute('x2', String(0.5 + dx)); gradient.setAttribute('y2', String(0.5 + dy)); }
    gradient.replaceChildren(...descriptor.stops.map((stop) => el('stop', { offset: String(Math.max(0, Math.min(1, stop.offset))), 'stop-color': '#ffffff', 'stop-opacity': String(Math.max(0, Math.min(1, stop.opacity))) })));
    mask.replaceChildren(gradient, el('rect', { x: 0, y: 0, width: 1, height: 1, fill: `url(#${gradientId})` }));
  }

  #syncGradient(shape) {
    const descriptor = shape.style?.fillGradient;
    const id = `vectorize-gradient-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const existing = this.gradientNodes.get(shape.id);
    if (!descriptor) {
      existing?.remove();
      this.gradientNodes.delete(shape.id);
      return;
    }
    const tag = descriptor.type === 'freeform' ? 'pattern' : descriptor.type === 'radial' ? 'radialGradient' : 'linearGradient';
    let gradient = existing;
    if (!gradient || gradient.tagName !== tag) {
      gradient?.remove();
      gradient = el(tag, tag === 'pattern' ? { id, patternUnits: 'objectBoundingBox', patternContentUnits: 'objectBoundingBox', width: 1, height: 1 } : { id, gradientUnits: 'objectBoundingBox' });
      this.gradientNodes.set(shape.id, gradient);
      this.defs.append(gradient);
    }
    if (descriptor.type === 'freeform') {
      gradient.setAttribute('patternUnits', 'objectBoundingBox');
      gradient.setAttribute('patternContentUnits', 'objectBoundingBox');
      gradient.setAttribute('width', '1'); gradient.setAttribute('height', '1');
      const defs = el('defs', {});
      const circles = [];
      const pointDefs = [];
      (descriptor.points || []).forEach((point, index) => {
        const pointId = id + '-point-' + index;
        const radial = el('radialGradient', { id: pointId, gradientUnits: 'objectBoundingBox', cx: fmt(point.x, 6), cy: fmt(point.y, 6), r: fmt(point.radius, 6) });
        radial.append(el('stop', { offset: '0', 'stop-color': point.color, 'stop-opacity': fmt(point.opacity ?? 1) }));
        radial.append(el('stop', { offset: '1', 'stop-color': point.color, 'stop-opacity': '0' }));
        pointDefs.push(radial);
        circles.push(el('circle', { cx: fmt(point.x, 6), cy: fmt(point.y, 6), r: fmt(point.radius, 6), fill: 'url(#' + pointId + ')' }));
      });
      defs.replaceChildren(...pointDefs);
      gradient.replaceChildren(
        el('rect', { x: 0, y: 0, width: 1, height: 1, fill: descriptor.background || 'none' }),
        defs,
        ...circles,
      );
      return;
    }
    const { from, to } = descriptor;
    if (from && to) {
      const radius = Math.hypot(to.x - from.x, to.y - from.y);
      const attrs = tag === 'linearGradient' ? { x1: from.x, y1: from.y, x2: to.x, y2: to.y } : { cx: from.x, cy: from.y, r: radius };
      for (const [name, value] of Object.entries(attrs)) gradient.setAttribute(name, fmt(value, 6));
    } else if (tag === 'linearGradient') {
      const angle = (Number(descriptor.angle) || 0) * Math.PI / 180;
      const dx = Math.cos(angle) * 0.5, dy = Math.sin(angle) * 0.5;
      gradient.setAttribute('x1', fmt(0.5 - dx, 6));
      gradient.setAttribute('y1', fmt(0.5 - dy, 6));
      gradient.setAttribute('x2', fmt(0.5 + dx, 6));
      gradient.setAttribute('y2', fmt(0.5 + dy, 6));
    } else {
      gradient.setAttribute('cx', '0.5');
      gradient.setAttribute('cy', '0.5');
      gradient.setAttribute('r', '0.5');
    }
    const stops = Array.isArray(descriptor.stops) ? descriptor.stops : [];
    gradient.replaceChildren(...stops.map((stop) => el('stop', {
      offset: fmt(Math.max(0, Math.min(1, stop.offset))),
      'stop-color': stop.color,
      'stop-opacity': fmt(Math.max(0, Math.min(1, stop.opacity ?? 1))),
    })));
  }

  #geometryAttrs(shape) {
    const g = shape.geometry;
    switch (shape.kind) {
      case 'rect':
        return { x: fmt(g.x), y: fmt(g.y), width: fmt(g.width), height: fmt(g.height), rx: fmt(g.rx || 0), ry: fmt(g.ry || 0) };
      case 'ellipse': {
        const attrs = { cx: fmt(g.cx), cy: fmt(g.cy), rx: fmt(g.rx), ry: fmt(g.ry) };
        const rotation = Number(g.rotation || 0);
        if (Math.abs(rotation) > 1e-9) attrs.transform = `rotate(${fmt(rotation, 6)} ${fmt(g.cx)} ${fmt(g.cy)})`;
        return attrs;
      }
      case 'line':
        return { x1: fmt(g.points[0].x), y1: fmt(g.points[0].y), x2: fmt(g.points[1].x), y2: fmt(g.points[1].y) };
      case 'path': {
        const pts = g.points;
        let d = pts.length ? `M ${fmt(pts[0].x)} ${fmt(pts[0].y)}` : '';
        const appendSegment = (from, to) => {
          const c1 = from.outHandle || from;
          const c2 = to.inHandle || to;
          if (from.outHandle || to.inHandle) {
            d += ` C ${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(to.x)} ${fmt(to.y)}`;
          } else d += ` L ${fmt(to.x)} ${fmt(to.y)}`;
        };
        for (let i = 1; i < pts.length; i++) appendSegment(pts[i - 1], pts[i]);
        if (g.closed && pts.length > 1) {
          appendSegment(pts[pts.length - 1], pts[0]);
          d += ' Z';
        }
        return { d };
      }
      case 'compound': {
        let d = '';
        for (const ring of g.subpaths || []) {
          const pts = ring.points;
          if (pts.length < 2) continue;
          d += `M ${fmt(pts[0].x)} ${fmt(pts[0].y)}`;
          for (let i = 1; i < pts.length; i += 1) d += ` L ${fmt(pts[i].x)} ${fmt(pts[i].y)}`;
          if (ring.closed !== false) d += ' Z';
        }
        return { d };
      }
      case 'text':
        return {
          x: fmt(g.x),
          y: fmt(g.y),
          'font-family': String(g.fontFamily || 'Arial, Helvetica, sans-serif').slice(0, 120),
          'font-size': fmt(g.fontSize || 16),
          'font-weight': String(Math.round(g.fontWeight || 400)),
          'letter-spacing': fmt(g.letterSpacing || 0),
          'font-style': g.fontStyle === 'italic' ? 'italic' : 'normal',
          'text-decoration': g.textDecoration === 'underline' || g.textDecoration === 'line-through' ? g.textDecoration : 'none',
          'text-anchor': g.anchor === 'middle' ? 'middle' : g.anchor === 'end' ? 'end' : 'start',
          // Laid-out glyphs carry their own positions.
          ...(needsLayout(g) ? { 'letter-spacing': '0', 'text-anchor': 'start' } : {}),
        };
      default:
        return {};
    }
  }

  #syncShape(group, shape, vp, isSelected, preview, resizePreview, rotationPreview, liveIds = new Set(), pathEditPreview = null, selectedIds = new Set()) {
    shape = renderableShape(shape); // per-corner radii draw as a path
    if (pathEditPreview?.shapeId === shape.id) {
      const closed = pathEditPreview.closed ?? shape.geometry.closed;
      shape = { ...shape, kind: 'path', geometry: { closed, points: pathEditPreview.points } };
    }
    if (this._draft?.replace?.has(shape.id)) shape = this._draft.replace.get(shape.id);
    liveIds.add(shape.id);
    let entry = this.nodes.get(shape.id);
    const profiled = shape.kind === 'path' && Boolean(shape.geometry.widths?.length);
    const outside = !profiled && this.#alignMode(shape) === 'outside';
    const kindTag = profiled ? 'profiled' : outside ? 'outside' : shape.kind;
    if (!entry || entry.kindTag !== kindTag) {
      // A shape may change SVG element type when converted to editable path
      // geometry (for example, rotating a rectangle). Remove the previous
      // node first; otherwise stale nodes with the same data-id remain visible
      // and browser queries can observe the uncommitted element.
      entry?.node.remove();
      const tag = shape.kind === 'group' || shape.kind === 'mesh' || profiled || outside ? 'g' : (shape.kind === 'path' || shape.kind === 'compound') ? 'path' : shape.kind;
      const node = el(tag, { 'data-id': shape.id });
      entry = { node, kindTag, sig: '' };
      this.nodes.set(shape.id, entry);
      group.append(node);
    } else if (entry.node.parentNode !== group) {
      group.append(entry.node); // moved between layers
    }

    if (shape.kind === 'group') {
      const dx = preview && preview.ids.includes(shape.id) ? preview.dx / vp.scale : 0;
      const dy = preview && preview.ids.includes(shape.id) ? preview.dy / vp.scale : 0;
      let transform = '';
      if (rotationPreview && rotationPreview.ids.includes(shape.id)) {
        const center = rotationPreview.center;
        transform = `rotate(${fmt(rotationPreview.angle, 6)} ${fmt(center.x)} ${fmt(center.y)})`;
      } else if (resizePreview && resizePreview.ids.includes(shape.id)) {
        const a = resizePreview.startBox, b = resizePreview.endBox;
        const sx = a.width === 0 ? 1 : b.width / a.width;
        const sy = a.height === 0 ? 1 : b.height / a.height;
        transform = `translate(${fmt(b.x - sx * a.x)},${fmt(b.y - sy * a.y)}) scale(${fmt(sx, 6)},${fmt(sy, 6)})`;
      } else if (dx || dy) transform = `translate(${fmt(dx)},${fmt(dy)})`;
      const isClip = shape.clip === true;
      const dimmed = Boolean(this._isoIds) && !this._isoIds.has(shape.id);
      const groupStyle = shape.style || {};
      const groupOpacity = (Number.isFinite(groupStyle.opacity) ? groupStyle.opacity : 1) * (dimmed ? 0.25 : 1);
      const groupBlend = groupStyle.blendMode && groupStyle.blendMode !== 'normal' ? `mix-blend-mode:${groupStyle.blendMode};` : '';
      const groupCss = groupBlend + (groupStyle.isolateBlending ? 'isolation:isolate;' : '') + filterCss(groupStyle);
      const signature = JSON.stringify([shape.visible, transform, isClip, dimmed, groupOpacity, groupCss]);
      if (signature !== entry.sig) {
        entry.sig = signature;
        if (transform) entry.node.setAttribute('transform', transform);
        else entry.node.removeAttribute('transform');
        if (!shape.visible) entry.node.setAttribute('display', 'none');
        else entry.node.removeAttribute('display');
        if (groupOpacity !== 1) entry.node.setAttribute('opacity', fmt(groupOpacity, 4));
        else entry.node.removeAttribute('opacity');
        if (groupCss) entry.node.setAttribute('style', groupCss);
        else entry.node.removeAttribute('style');
        if (isClip) entry.node.setAttribute('clip-path', `url(#vectorize-clip-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')})`);
        else entry.node.removeAttribute('clip-path');
      }
      if (isClip) this.#syncClipMask(shape);
      else { this.clipNodes.get(shape.id)?.remove(); this.clipNodes.delete(shape.id); }
      const all = shape.children || [];
      const children = isClip ? all.slice(0, -1) : all; // the topmost child is the mask
      for (const child of children) this.#syncShape(entry.node, child, vp, selectedIds.has(child.id), preview, resizePreview, rotationPreview, liveIds, pathEditPreview, selectedIds);
      return;
    }

    // Build a signature; skip setAttribute work when nothing changed.
    this.#syncGradient(shape);
    this.#syncPattern(shape);
    this.#syncOpacityMask(shape);
    this.#syncImage(shape);
    const dimmed = Boolean(this._isoIds) && !this._isoIds.has(shape.id);
    const geo = this.#geometryAttrs(shape);
    const paint = this.#paintAttrs(shape);
    if (dimmed) paint.opacity = fmt(shape.style.opacity * 0.25);
    const dx = preview && preview.ids.includes(shape.id) ? preview.dx / vp.scale : 0;
    const dy = preview && preview.ids.includes(shape.id) ? preview.dy / vp.scale : 0;
    let liveTransform = '';
    if (rotationPreview && rotationPreview.ids.includes(shape.id)) {
      const c = rotationPreview.center;
      liveTransform = `rotate(${fmt(rotationPreview.angle, 6)} ${fmt(c.x)} ${fmt(c.y)})`;
    } else if (resizePreview && resizePreview.ids.includes(shape.id)) {
      const a = resizePreview.startBox;
      const b = resizePreview.endBox;
      const sx = a.width === 0 ? 1 : b.width / a.width;
      const sy = a.height === 0 ? 1 : b.height / a.height;
      const tx = b.x - sx * a.x;
      const ty = b.y - sy * a.y;
      liveTransform = `translate(${fmt(tx)},${fmt(ty)}) scale(${fmt(sx, 6)},${fmt(sy, 6)})`;
    } else if (dx || dy) {
      liveTransform = `translate(${fmt(dx)},${fmt(dy)})`;
    }
    if (shape.kind === 'mesh') {
      this.#syncMesh(entry, shape, paint, liveTransform);
      return;
    }
    if (profiled) {
      this.#syncProfiled(entry, shape, geo, paint, liveTransform);
      return;
    }
    this.#applyStrokeAlign(shape, geo, paint);
    this.#applyArrowheads(shape, paint);
    if (outside) {
      this.#syncOutside(entry, shape, geo, paint, liveTransform);
      return;
    }
    const matrix = shape.kind === 'text' && shape.geometry.matrix;
    if (matrix) liveTransform = `${liveTransform} matrix(${matrix.map((v) => fmt(v, 6)).join(' ')})`.trim();
    if (shape.kind === 'text') this.#syncText(entry, shape.geometry);
    const sig = JSON.stringify([geo, paint, shape.visible, liveTransform]);
    if (sig !== entry.sig) {
      entry.sig = sig;
      for (const [k, v] of Object.entries(paint)) entry.node.setAttribute(k, v);
      if (liveTransform) entry.node.setAttribute('transform', liveTransform);
      else entry.node.removeAttribute('transform');
      for (const [k, v] of Object.entries(geo)) entry.node.setAttribute(k, v);
      if (!shape.visible) entry.node.setAttribute('display', 'none');
      else entry.node.removeAttribute('display');
    }
    void isSelected; // selection styling lives in the overlay, not per-node
  }

  /**
   * Inside/outside stroke: draw a stroke twice as wide and keep only the half
   * that is inside (clip) or outside (mask) the object's own outline.
   */
  #alignMode(shape) {
    const mode = shape.style?.strokeAlign;
    const closed = shape.kind === 'rect' || shape.kind === 'ellipse' || shape.kind === 'compound' ||
      (shape.kind === 'path' && shape.geometry.closed);
    const width = Number(shape.style?.strokeWidth) || 0;
    if ((mode !== 'inside' && mode !== 'outside') || !closed || !shape.style.stroke || width <= 0) return null;
    return mode;
  }

  /** Outside strokes are a fill plus a masked stroke, so the mask never hides the fill. */
  #syncOutside(entry, shape, geo, paint, transform) {
    const signature = JSON.stringify([geo, paint, shape.visible, transform]);
    if (signature === entry.sig) return;
    entry.sig = signature;
    const tag = shape.kind === 'path' || shape.kind === 'compound' ? 'path' : shape.kind;
    const rule = shape.kind === 'compound' ? { 'fill-rule': 'evenodd' } : {};
    const fill = el(tag, { ...geo, ...rule, fill: paint.fill, stroke: 'none' });
    const stroke = el(tag, {
      ...geo, fill: 'none', stroke: paint.stroke, 'stroke-width': paint['stroke-width'],
      'stroke-linecap': paint['stroke-linecap'], 'stroke-linejoin': paint['stroke-linejoin'],
      'stroke-miterlimit': paint['stroke-miterlimit'], 'stroke-dasharray': paint['stroke-dasharray'], mask: paint.mask,
    });
    entry.node.replaceChildren(fill, stroke);
    entry.node.setAttribute('opacity', paint.opacity);
    entry.node.setAttribute('style', paint.style);
    if (transform) entry.node.setAttribute('transform', transform);
    else entry.node.removeAttribute('transform');
    if (shape.visible) entry.node.removeAttribute('display');
    else entry.node.setAttribute('display', 'none');
  }

  #applyArrowheads(shape, paint) {
    const heads = arrowheadsOf(shape);
    const existing = this.markerNodes.get(shape.id) || [];
    for (const marker of existing) marker.remove();
    if (!heads.length) { this.markerNodes.delete(shape.id); return; }
    const markers = heads.map((head) => {
      const flip = head.end === 'start' ? 'scale(-1 1) ' : '';
      const art = el('path', {
        transform: `${flip}scale(${fmt(head.scale, 4)})`, d: head.d,
        ...(head.filled ? { fill: head.color, stroke: 'none' } : { fill: 'none', stroke: head.color, 'stroke-width': 1, 'stroke-linejoin': 'miter' }),
      });
      const marker = el('marker', { id: head.id, orient: 'auto', markerUnits: 'strokeWidth', markerWidth: 10, markerHeight: 10, refX: 0, refY: 0, overflow: 'visible' });
      marker.append(art);
      this.defs.append(marker);
      paint[`marker-${head.end}`] = `url(#${head.id})`;
      return marker;
    });
    this.markerNodes.set(shape.id, markers);
  }

  #applyStrokeAlign(shape, geo, paint) {
    const mode = this.#alignMode(shape);
    const width = Number(shape.style?.strokeWidth) || 0;
    const existing = this.clipNodes.get(shape.id);
    if (!mode) {
      existing?.remove();
      this.clipNodes.delete(shape.id);
      return;
    }
    const id = `vectorize-align-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const tag = mode === 'inside' ? 'clipPath' : 'mask';
    let def = existing;
    if (!def || def.tagName !== tag) {
      def?.remove();
      def = el(tag, tag === 'mask'
        ? { id, maskUnits: 'userSpaceOnUse', x: -100000, y: -100000, width: 200000, height: 200000 }
        : { id, clipPathUnits: 'userSpaceOnUse' });
      this.clipNodes.set(shape.id, def);
      this.defs.append(def);
    }
    const elementTag = shape.kind === 'path' || shape.kind === 'compound' ? 'path' : shape.kind;
    const outline = el(elementTag, {
      ...geo, 'fill-rule': 'evenodd', 'clip-rule': 'evenodd',
      ...(tag === 'mask' ? { fill: '#000', stroke: 'none' } : {}),
    });
    def.replaceChildren(...(tag === 'mask'
      ? [el('rect', { x: -100000, y: -100000, width: 200000, height: 200000, fill: '#fff' }), outline]
      : [outline]));
    paint['stroke-width'] = fmt(width * 2);
    paint[tag === 'mask' ? 'mask' : 'clip-path'] = `url(#${id})`;
  }

  /** A fill path plus the variable-width stroke drawn as its own outline. */
  #syncProfiled(entry, shape, geo, paint, transform) {
    const outline = widthOutline(shape);
    const signature = JSON.stringify([geo, paint, shape.visible, transform, outline]);
    if (signature === entry.sig) return;
    entry.sig = signature;
    const fill = el('path', { d: geo.d, fill: paint.fill, stroke: 'none' });
    const stroke = el('path', { d: outline, fill: paint.stroke, stroke: 'none' });
    entry.node.replaceChildren(fill, stroke);
    entry.node.setAttribute('opacity', paint.opacity);
    entry.node.setAttribute('style', paint.style);
    if (transform) entry.node.setAttribute('transform', transform);
    else entry.node.removeAttribute('transform');
    if (shape.visible) entry.node.removeAttribute('display');
    else entry.node.setAttribute('display', 'none');
  }

  /** Plain text is one string; laid-out text is one positioned tspan per glyph. */
  #syncText(entry, g) {
    const layout = needsLayout(g) ? layoutText(g) : null;
    const content = JSON.stringify(layout || g.text || '');
    if (content === entry.content) return;
    entry.content = content;
    if (!layout) { entry.node.textContent = g.text || ''; return; }
    entry.node.replaceChildren(...layout.map((glyph) => {
      const span = el('tspan', { x: fmt(glyph.x), y: fmt(glyph.y), rotate: fmt(glyph.rotate), 'font-size': fmt(glyph.size) });
      span.textContent = glyph.ch;
      return span;
    }));
  }

  /** Mesh facets clipped to the outline the mesh was made from. */
  #syncMesh(entry, shape, paint, transform) {
    const signature = JSON.stringify([shape.geometry, paint, shape.visible, transform]);
    if (signature === entry.sig) return;
    entry.sig = signature;
    const clipId = `vectorize-mesh-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const outline = this.#geometryAttrs({ kind: 'path', geometry: { points: shape.geometry.clip, closed: true } }).d;
    const clip = el('clipPath', { id: clipId, clipPathUnits: 'userSpaceOnUse' });
    clip.append(el('path', { d: outline }));
    const body = el('g', { 'clip-path': `url(#${clipId})` });
    body.append(...meshFacets(shape.geometry).map((facet) => el('path', {
      d: `M ${facet.points.map((p) => `${fmt(p.x)} ${fmt(p.y)}`).join(' L ')} Z`, fill: facet.color, stroke: facet.color, 'stroke-width': '0.5',
    })));
    const edge = el('path', { d: outline, fill: 'none', stroke: paint.stroke, 'stroke-width': paint['stroke-width'] });
    entry.node.replaceChildren(clip, body, edge);
    entry.node.setAttribute('opacity', paint.opacity);
    entry.node.setAttribute('style', paint.style);
    if (transform) entry.node.setAttribute('transform', transform);
    else entry.node.removeAttribute('transform');
    if (shape.visible) entry.node.removeAttribute('display');
    else entry.node.setAttribute('display', 'none');
  }

  #pruneNodes(liveIds) {
    for (const [id, gradient] of this.gradientNodes) {
      if (!liveIds.has(id)) { gradient.remove(); this.gradientNodes.delete(id); }
    }
    for (const [id, pattern] of this.imageNodes) {
      if (!liveIds.has(id)) { pattern.remove(); this.imageNodes.delete(id); }
    }
    for (const [id, markers] of this.markerNodes) {
      if (!liveIds.has(id)) { markers.forEach((m) => m.remove()); this.markerNodes.delete(id); }
    }
    for (const [id, clip] of this.clipNodes) {
      if (!liveIds.has(id)) { clip.remove(); this.clipNodes.delete(id); }
    }
    for (const [id, entry] of this.nodes) {
      if (!liveIds.has(id)) {
        entry.node.remove();
        this.nodes.delete(id);
      }
    }
  }

  /** Keep a clipPath in defs mirroring a clipping group's topmost (mask) child. */
  #syncClipMask(group) {
    const id = `vectorize-clip-${String(group.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    let clip = this.clipNodes.get(group.id);
    if (!clip) {
      clip = el('clipPath', { id, clipPathUnits: 'userSpaceOnUse' });
      this.clipNodes.set(group.id, clip);
      this.defs.append(clip);
    }
    const mask = (group.children || []).at(-1);
    if (!mask || mask.kind === 'group') { clip.replaceChildren(); return; }
    const tag = mask.kind === 'path' || mask.kind === 'compound' ? 'path' : mask.kind;
    clip.replaceChildren(el(tag, {
      ...this.#geometryAttrs(mask),
      ...(mask.kind === 'compound' ? { 'fill-rule': 'evenodd' } : {}),
    }));
  }

  /** Outline and anchor points of every selected object, following previews. */
  #renderSelectionPaths(doc, vp, selected, { preview, resizePreview, rotationPreview, pathEditPreview }) {
    const nodes = [];
    const anchors = [];
    // Path tools draw their own, editable anchors.
    const showAnchors = !PATH_TOOLS.includes(this.store.activeTool.peek());
    let d = '';
    for (const id of selected) {
      const found = findShape(doc, id);
      if (!found || found.layer?.visible === false) continue;
      let shape = this._draft?.replace?.get(id) || found.shape;
      if (pathEditPreview?.shapeId === id) {
        const closed = pathEditPreview.closed ?? shape.geometry.closed;
        shape = { ...shape, kind: 'path', geometry: { closed, points: pathEditPreview.points } };
      }
      const toScreen = this.#previewMapper(id, vp, preview, resizePreview, rotationPreview);
      const at = (p) => { const s = toScreen(p); return `${fmt(s.x)} ${fmt(s.y)}`; };
      for (const { points, closed } of selectionContours(shape)) {
        d += `M ${at(points[0])}`;
        const count = closed ? points.length : points.length - 1;
        for (let i = 0; i < count; i += 1) {
          const from = points[i], to = points[(i + 1) % points.length];
          d += from.outHandle || to.inHandle
            ? ` C ${at(from.outHandle || from)} ${at(to.inHandle || to)} ${at(to)}`
            : ` L ${at(to)}`;
        }
        if (closed) d += ' Z';
        if (!showAnchors) continue;
        let last = null;
        for (const point of points) {
          if (anchors.length >= SELECTION_ANCHOR_LIMIT) break;
          const s = toScreen(point);
          if (last && Math.hypot(s.x - last.x, s.y - last.y) < SELECTION_ANCHOR_SPACING) continue;
          anchors.push(s);
          last = s;
        }
      }
    }
    if (d) {
      // A white underlay keeps the blue line readable on blue or dark artwork.
      const high = isHighChromeContrast();
      nodes.push(
        el('path', { class: 'selection-path-halo', d, 'stroke-width': high ? 4 : 3 }),
        el('path', { class: 'selection-path', d, 'stroke-width': high ? 2 : 1.25 }),
      );
      for (const point of anchors) {
        nodes.push(el('rect', {
          class: 'selection-anchor', width: SELECTION_ANCHOR_SIZE, height: SELECTION_ANCHOR_SIZE,
          x: fmt(point.x - SELECTION_ANCHOR_SIZE / 2), y: fmt(point.y - SELECTION_ANCHOR_SIZE / 2),
        }));
      }
    }
    this.selectionRoot.replaceChildren(...nodes);
  }

  /** World point -> screen point, including any move/resize/rotate in progress. */
  #previewMapper(id, vp, preview, resizePreview, rotationPreview) {
    if (rotationPreview?.ids.includes(id)) {
      const { center, angle } = rotationPreview;
      const t = angle * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
      return (p) => worldToScreen(vp, {
        x: center.x + (p.x - center.x) * c - (p.y - center.y) * s,
        y: center.y + (p.x - center.x) * s + (p.y - center.y) * c,
      });
    }
    if (resizePreview?.ids.includes(id)) {
      const a = resizePreview.startBox, b = resizePreview.endBox;
      const sx = a.width === 0 ? 1 : b.width / a.width;
      const sy = a.height === 0 ? 1 : b.height / a.height;
      return (p) => worldToScreen(vp, { x: b.x + (p.x - a.x) * sx, y: b.y + (p.y - a.y) * sy });
    }
    if (preview?.ids.includes(id)) {
      return (p) => { const s = worldToScreen(vp, p); return { x: s.x + preview.dx, y: s.y + preview.dy }; };
    }
    return (p) => worldToScreen(vp, p);
  }

  #renderPathEditing(doc, vp, selected, pathEditPreview) {
    this.pathEditingRoot.replaceChildren();
    if (!PATH_TOOLS.includes(this.store.activeTool.peek())) return;
    const picked = this.store.selectedAnchors?.peek?.() || { shapeId: null, indices: [] };
    for (const id of selected) {
      const shape = findShape(doc, id)?.shape;
      const outline = shapeToPath(shape);
      if (!outline) continue;
      const points = pathEditPreview?.shapeId === id ? pathEditPreview.points : outline.points;
      const showFor = handleVisibleSet(points.length, picked.shapeId === id ? picked.indices : [], { closed: outline.closed });
      points.forEach((point, index) => {
        const isPicked = picked.shapeId === id && picked.indices.includes(index);
        const anchor = worldToScreen(vp, point);
        for (const handleName of ['inHandle', 'outHandle']) {
          const handle = point[handleName];
          if (!handle || (showFor && !showFor.has(index))) continue;
          const screen = worldToScreen(vp, handle);
          this.pathEditingRoot.append(el('line', {
            class: 'path-handle-line', x1: fmt(anchor.x), y1: fmt(anchor.y),
            x2: fmt(screen.x), y2: fmt(screen.y),
          }));
          this.pathEditingRoot.append(el('circle', {
            class: isPicked ? 'path-handle path-handle-active' : 'path-handle', cx: fmt(screen.x), cy: fmt(screen.y), r: 4,
            'data-anchor-index': index, 'data-anchor-handle': handleName,
          }));
        }
        this.pathEditingRoot.append(el('circle', {
          class: isPicked ? 'path-anchor path-anchor-selected' : 'path-anchor', cx: fmt(anchor.x), cy: fmt(anchor.y), r: isPicked ? 5.5 : 4.5,
          'data-anchor-index': index,
        }));
      });
    }
  }

  #renderOverlay(doc, vp, selected, offset, resizePreview, rotationPreview) {
    const pathEditing = ['directSelect', 'anchor'].includes(this.store.activeTool.peek());
    const ids = pathEditing ? [] : [...selected];
    const shapes = ids.map((id) => findShape(doc, id)?.shape).filter(Boolean);

    if (shapes.length > 0) {
      let box = shapes.reduce((acc, s) => {
        const b = shapeBounds(s);
        if (!acc) return { ...b };
        return {
          x: Math.min(acc.x, b.x), y: Math.min(acc.y, b.y),
          width: Math.max(acc.x + acc.width, b.x + b.width) - Math.min(acc.x, b.x),
          height: Math.max(acc.y + acc.height, b.y + b.height) - Math.min(acc.y, b.y),
        };
      }, null);
      if (resizePreview && resizePreview.ids.some((id) => selected.has(id))) {
        box = resizePreview.endBox;
      }
      if (box) {
        const ox = offset ? offset.x : 0;
        const oy = offset ? offset.y : 0;
        const tl = worldToScreen(vp, { x: box.x, y: box.y });
        const br = worldToScreen(vp, { x: box.x + box.width, y: box.y + box.height });
        const o = this.overlay.outline;
        o.setAttribute('x', fmt(tl.x + ox)); o.setAttribute('y', fmt(tl.y + oy));
        o.setAttribute('width', fmt(br.x - tl.x)); o.setAttribute('height', fmt(br.y - tl.y));
        o.setAttribute('visibility', 'visible');
        const anchors = worldHandleAnchors(box);
        for (const [name, node] of Object.entries(this.overlay.handles)) {
          const p = worldToScreen(vp, anchors[name]);
          node.setAttribute('x', fmt(p.x + ox - HANDLE_SIZE / 2));
          node.setAttribute('y', fmt(p.y + oy - HANDLE_SIZE / 2));
        }
        this.handleGroup.removeAttribute('display');
        const center = worldToScreen(vp, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        center.x += ox; center.y += oy;
        const rotationAnchor = { x: center.x, y: tl.y + oy - 28 };
        this.overlay.rotationStem.setAttribute('x1', fmt(center.x));
        this.overlay.rotationStem.setAttribute('y1', fmt(tl.y));
        this.overlay.rotationStem.setAttribute('x2', fmt(rotationAnchor.x));
        this.overlay.rotationStem.setAttribute('y2', fmt(rotationAnchor.y));
        this.overlay.rotationHandle.setAttribute('cx', fmt(rotationAnchor.x));
        this.overlay.rotationHandle.setAttribute('cy', fmt(rotationAnchor.y));
        this.overlay.rotationControls.removeAttribute('display');
        const angle = rotationPreview?.ids.some((id) => selected.has(id)) ? rotationPreview.angle : 0;
        const chromeTransform = angle ? `rotate(${fmt(angle, 6)} ${fmt(center.x)} ${fmt(center.y)})` : '';
        for (const node of [this.overlay.outline, this.handleGroup, this.overlay.rotationControls]) {
          if (chromeTransform) node.setAttribute('transform', chromeTransform);
          else node.removeAttribute('transform');
        }
      }
    } else {
      this.overlay.outline.setAttribute('visibility', 'hidden');
      this.handleGroup.setAttribute('display', 'none');
      this.overlay.rotationControls.setAttribute('display', 'none');
      this.overlay.outline.removeAttribute('transform');
      this.handleGroup.removeAttribute('transform');
      this.overlay.rotationControls.removeAttribute('transform');
    }
  }

  /* ---------------------------------------------------------------- */
  /* Imperative overlays driven by tools (no reactive state touched)   */
  /* ---------------------------------------------------------------- */

  /** Show the "live corner" lever (stem + knob) beside a path corner. */
  showCornerWidget(knob, corner) {
    if (!this._cornerWidget) {
      const stem = el('line', { class: 'corner-widget-stem', stroke: '#0284c7', 'stroke-width': 1.25, 'stroke-dasharray': '3 2' });
      const knobNode = el('circle', { class: haloClassFor('corner-widget'), r: 6, fill: '#ffffff', stroke: '#0284c7', 'stroke-width': 1.5, ...chromeHaloAttrs() });
      const group = el('g', { class: 'corner-widget-group', 'pointer-events': 'none' });
      group.append(stem, knobNode);
      this.overlayRoot.append(group);
      this._cornerWidget = { stem, knob: knobNode, group };
    }
    const vp = this.store.viewport.peek();
    const k = worldToScreen(vp, knob);
    const c = worldToScreen(vp, corner);
    this._cornerWidget.stem.setAttribute('x1', fmt(c.x));
    this._cornerWidget.stem.setAttribute('y1', fmt(c.y));
    this._cornerWidget.stem.setAttribute('x2', fmt(k.x));
    this._cornerWidget.stem.setAttribute('y2', fmt(k.y));
    this._cornerWidget.knob.setAttribute('cx', fmt(k.x));
    this._cornerWidget.knob.setAttribute('cy', fmt(k.y));
    this._cornerWidget.group.removeAttribute('display');
  }

  /** Hide the "live corner" lever. */
  hideCornerWidget() {
    if (this._cornerWidget) this._cornerWidget.group.setAttribute('display', 'none');
  }

  /** Show a shape-accurate outline while dragging out a new object. */
  showGhost(worldBox, kind = 'rect') {
    const vp = this.store.viewport.peek();
    const tl = worldToScreen(vp, { x: worldBox.x, y: worldBox.y });
    const br = worldToScreen(vp, { x: worldBox.x + worldBox.width, y: worldBox.y + worldBox.height });
    const width = Math.max(br.x - tl.x, 0);
    const height = Math.max(br.y - tl.y, 0);
    const rect = this.overlay.ghost;
    const ellipse = this.overlay.ghostEllipse;
    const line = this.overlay.ghostLine;
    const path = this.overlay.ghostPath;
    line.setAttribute('visibility', 'hidden');

    if (kind === 'ellipse') {
      rect.setAttribute('visibility', 'hidden');
      path.setAttribute('visibility', 'hidden');
      ellipse.setAttribute('cx', fmt(tl.x + width / 2));
      ellipse.setAttribute('cy', fmt(tl.y + height / 2));
      ellipse.setAttribute('rx', fmt(width / 2));
      ellipse.setAttribute('ry', fmt(height / 2));
      ellipse.setAttribute('visibility', 'visible');
      return;
    }

    if (['polygon', 'star', 'arc', 'spiral', 'rectGrid', 'polarGrid'].includes(kind)) {
      rect.setAttribute('visibility', 'hidden');
      ellipse.setAttribute('visibility', 'hidden');
      const cx = tl.x + width / 2;
      const cy = tl.y + height / 2;
      let d = '';
      let closed = false;
      if (kind === 'polygon' || kind === 'star') {
        const count = kind === 'star' ? 10 : 6;
        const points = Array.from({ length: count }, (_, index) => {
          const angle = -Math.PI / 2 + index * Math.PI / (kind === 'star' ? 5 : 3);
          const factor = kind === 'star' && index % 2 ? 0.42 : 1;
          return { x: cx + Math.cos(angle) * width / 2 * factor, y: cy + Math.sin(angle) * height / 2 * factor };
        });
        d = points.map((p, index) => `${index ? 'L' : 'M'} ${fmt(p.x)} ${fmt(p.y)}`).join(' ') + ' Z';
        closed = true;
      } else if (kind === 'arc') {
        for (let i = 0; i <= 32; i += 1) {
          const angle = Math.PI * i / 32;
          d += `${i ? ' L' : 'M'} ${fmt(cx + Math.cos(angle) * width / 2)} ${fmt(cy - Math.sin(angle) * height / 2)}`;
        }
      } else if (kind === 'spiral') {
        for (let i = 0; i <= 96; i += 1) {
          const t = i / 96;
          const angle = -Math.PI / 2 + t * Math.PI * 6;
          d += `${i ? ' L' : 'M'} ${fmt(cx + Math.cos(angle) * width * 0.5 * t)} ${fmt(cy + Math.sin(angle) * height * 0.5 * t)}`;
        }
      } else if (kind === 'rectGrid') {
        const divisions = 4;
        for (let i = 0; i <= divisions; i += 1) {
          const x = tl.x + width * i / divisions;
          const y = tl.y + height * i / divisions;
          d += ` M ${fmt(x)} ${fmt(tl.y)} L ${fmt(x)} ${fmt(br.y)} M ${fmt(tl.x)} ${fmt(y)} L ${fmt(br.x)} ${fmt(y)}`;
        }
      } else if (kind === 'polarGrid') {
        for (let i = 1; i <= 4; i += 1) {
          const rx = width * i / 8, ry = height * i / 8;
          d += ` M ${fmt(cx - rx)} ${fmt(cy)} A ${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(cx + rx)} ${fmt(cy)} A ${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(cx - rx)} ${fmt(cy)}`;
        }
        for (let i = 0; i < 12; i += 1) {
          const angle = i * Math.PI / 12;
          d += ` M ${fmt(cx)} ${fmt(cy)} L ${fmt(cx + Math.cos(angle) * width / 2)} ${fmt(cy + Math.sin(angle) * height / 2)}`;
        }
      }
      path.setAttribute('d', d.trim());
      path.setAttribute('class', haloClassFor(closed ? 'ghost ghost-path' : 'ghost ghost-path ghost-path-open'));
      path.setAttribute('visibility', 'visible');
      return;
    }

    path.setAttribute('visibility', 'hidden');
    ellipse.setAttribute('visibility', 'hidden');
    rect.setAttribute('x', fmt(tl.x));
    rect.setAttribute('y', fmt(tl.y));
    rect.setAttribute('width', fmt(width));
    rect.setAttribute('height', fmt(height));
    const radius = kind === 'roundRect' ? Math.min(width, height) * 0.12 : 0;
    rect.setAttribute('rx', fmt(radius));
    rect.setAttribute('ry', fmt(radius));
    rect.setAttribute('visibility', 'visible');
  }

  /** Replace the path ghost with the exact outlines about to be created. */
  setGhostOutlines(outlines) {
    const vp = this.store.viewport.peek();
    const d = outlines.map(({ points, closed }) => points.map((point, index) => {
      const p = worldToScreen(vp, point);
      return `${index ? 'L' : 'M'} ${fmt(p.x)} ${fmt(p.y)}`;
    }).join(' ') + (closed ? ' Z' : '')).join(' ');
    const path = this.overlay.ghostPath;
    const closed = outlines.every((outline) => outline.closed);
    path.setAttribute('d', d);
    path.setAttribute('class', haloClassFor(closed ? 'ghost ghost-path' : 'ghost ghost-path ghost-path-open'));
  }

  /** Transient guides of the active modular tool, in world coordinates. */
  setToolOverlay(items = []) {
    this._toolItems = items;
    this.#renderToolOverlay();
  }

  /**
   * Items: line {a,b}, circle {at,r}, rect {box}, poly {points,closed},
   * text {at,text}. Radii are screen pixels; everything else is world space.
   */
  #renderToolOverlay() {
    const items = [...(this.overlayProvider?.() || []), ...(this._toolItems || [])];
    if (!this.toolLayer) {
      if (!items.length) return;
      this.toolLayer = el('g', { class: 'tool-overlay', 'pointer-events': 'none' });
      this.overlayRoot.append(this.toolLayer);
    }
    const vp = this.store.viewport.peek();
    const at = (p) => worldToScreen(vp, p);
    this.toolLayer.replaceChildren(...items.map((item) => {
      const cls = `tool-guide ${item.cls || ''}`.trim();
      if (item.type === 'line') {
        const a = at(item.a), b = at(item.b);
        return el('line', { class: cls, x1: fmt(a.x), y1: fmt(a.y), x2: fmt(b.x), y2: fmt(b.y) });
      }
      if (item.type === 'circle') {
        const c = at(item.at);
        return el('circle', { class: cls, cx: fmt(c.x), cy: fmt(c.y), r: fmt(item.r ?? 4), ...(item.fill ? { style: `fill:${item.fill}` } : {}) });
      }
      if (item.type === 'rect') {
        const a = at(item.box);
        return el('rect', { class: cls, x: fmt(a.x), y: fmt(a.y), width: fmt(item.box.width * vp.scale), height: fmt(item.box.height * vp.scale) });
      }
      if (item.type === 'poly') {
        const d = item.points.map((point, i) => { const p = at(point); return `${i ? 'L' : 'M'} ${fmt(p.x)} ${fmt(p.y)}`; }).join(' ');
        return el('path', { class: cls, d: item.closed ? `${d} Z` : d });
      }
      const p = at(item.at);
      const node = el('text', { class: `${cls} tool-label`, x: fmt(p.x), y: fmt(p.y) });
      node.textContent = item.text;
      return node;
    }));
  }

  /** Draw a true line preview between the drag start and current pointer. */
  showLineGhost(startWorld, endWorld) {
    this.overlay.ghost.setAttribute('visibility', 'hidden');
    this.overlay.ghostEllipse.setAttribute('visibility', 'hidden');
    this.overlay.ghostPath.setAttribute('visibility', 'hidden');
    const vp = this.store.viewport.peek();
    const start = worldToScreen(vp, startWorld);
    const end = worldToScreen(vp, endWorld);
    const line = this.overlay.ghostLine;
    line.setAttribute('x1', fmt(start.x));
    line.setAttribute('y1', fmt(start.y));
    line.setAttribute('x2', fmt(end.x));
    line.setAttribute('y2', fmt(end.y));
    line.setAttribute('visibility', 'visible');
  }

  hideGhost() {
    this.overlay.ghost.setAttribute('visibility', 'hidden');
    this.overlay.ghostEllipse.setAttribute('visibility', 'hidden');
    this.overlay.ghostLine.setAttribute('visibility', 'hidden');
    this.overlay.ghostPath.setAttribute('visibility', 'hidden');
  }

  /** Marquee selection rectangle in world coords. */
  showMarquee(worldBox) {
    const vp = this.store.viewport.peek();
    const tl = worldToScreen(vp, { x: worldBox.x, y: worldBox.y });
    const br = worldToScreen(vp, { x: worldBox.x + worldBox.width, y: worldBox.y + worldBox.height });
    const m = this.overlay.marquee;
    m.setAttribute('x', fmt(tl.x)); m.setAttribute('y', fmt(tl.y));
    m.setAttribute('width', fmt(Math.max(br.x - tl.x, 0)));
    m.setAttribute('height', fmt(Math.max(br.y - tl.y, 0)));
    m.setAttribute('visibility', 'visible');
  }

  hideMarquee() {
    this.overlay.marquee.setAttribute('visibility', 'hidden');
  }

  /** Live path, fixed anchor markers, and cursor marker for the Pen tool. */
  showPenPreview(pointsWorld, cursorWorld, { showAnchors = true, showCursor = true, anchors = null } = {}) {
    const vp = this.store.viewport.peek();
    const toScreen = (p) => worldToScreen(vp, p);
    const pts = [...pointsWorld, cursorWorld].map((p) => {
      const s = toScreen(p);
      return `${fmt(s.x)},${fmt(s.y)}`;
    }).join(' ');
    this.overlay.penPath.setAttribute('points', pts);
    this.overlay.penPath.setAttribute('visibility', pointsWorld.length ? 'visible' : 'hidden');

    // Rebuild the small anchor markers; these are only present during a pen gesture.
    this.overlay.penAnchors.replaceChildren();
    if (showAnchors) {
      for (const point of anchors || pointsWorld) {
        const p = toScreen(point);
        this.overlay.penAnchors.append(el('circle', {
          class: haloClassFor('pen-anchor'), cx: fmt(p.x), cy: fmt(p.y), r: 3.5, ...chromeHaloAttrs(),
        }));
      }
    }
    const cursor = toScreen(cursorWorld);
    this.overlay.penCursor.setAttribute('cx', fmt(cursor.x));
    this.overlay.penCursor.setAttribute('cy', fmt(cursor.y));
    this.overlay.penCursor.setAttribute('visibility', showCursor && pointsWorld.length ? 'visible' : 'hidden');
  }

  hidePenPreview() {
    this.overlay.penPath.setAttribute('visibility', 'hidden');
    this.overlay.penAnchors.replaceChildren();
    this.overlay.penCursor.setAttribute('visibility', 'hidden');
  }

  /**
   * Render editable path anchors in screen space. Optional handles use
   * { in: {x,y}, out: {x,y} } world-space control points.
   */
  showAnchors(pointsWorld, { activeIndex = -1, handles = false } = {}) {
    const vp = this.store.viewport.peek();
    const nodes = [];
    pointsWorld.forEach((point, index) => {
      const p = worldToScreen(vp, point);
      if (handles && (point.in || point.out)) {
        for (const key of ['in', 'out']) {
          if (!point[key]) continue;
          const h = worldToScreen(vp, point[key]);
          nodes.push(el('line', { x1: fmt(p.x), y1: fmt(p.y), x2: fmt(h.x), y2: fmt(h.y), class: 'anchor-handle-line' }));
          nodes.push(el('circle', { cx: fmt(h.x), cy: fmt(h.y), r: 3, class: haloClassFor('anchor-handle'), ...chromeHaloAttrs() }));
        }
      }
      nodes.push(el('circle', {
        cx: fmt(p.x), cy: fmt(p.y), r: index === activeIndex ? 5 : 3.5,
        class: index === activeIndex ? 'anchor-point anchor-point-active' : 'anchor-point',
        'data-anchor-index': index, ...chromeHaloAttrs(),
      }));
    });
    this.overlay.anchors.replaceChildren(...nodes);
    this.overlay.anchors.setAttribute('visibility', 'visible');
  }

  hideAnchors() {
    this.overlay.anchors.replaceChildren();
    this.overlay.anchors.setAttribute('visibility', 'hidden');
  }

  /** Draw screen-space smart guides from world-space endpoints. */
  showGuides(lines) {
    const vp = this.store.viewport.peek();
    this.overlay.guides.replaceChildren(...lines.map(({ start, end, kind = 'alignment' }) => {
      const a = worldToScreen(vp, start);
      const b = worldToScreen(vp, end);
      return el('line', {
        x1: fmt(a.x), y1: fmt(a.y), x2: fmt(b.x), y2: fmt(b.y),
        class: `smart-guide smart-guide-${kind}`,
      });
    }));
    this.overlay.guides.setAttribute('visibility', 'visible');
  }

  hideGuides() {
    this.overlay.guides.replaceChildren();
    this.overlay.guides.setAttribute('visibility', 'hidden');
  }

  /** Brush radius is specified in world units and remains zoom-aware. */
  showBrushCursor(worldPoint, worldRadius) {
    const vp = this.store.viewport.peek();
    const point = worldToScreen(vp, worldPoint);
    // `non-scaling-stroke` keeps the stroke 1 CSS px, so the radius is screen px.
    const radius = fmt(Math.max(6, worldRadius * vp.scale));
    this.overlay.brushCursor.setAttribute('cx', fmt(point.x));
    this.overlay.brushCursor.setAttribute('cy', fmt(point.y));
    this.overlay.brushCursor.setAttribute('r', radius);
    this.overlay.brushCursor.setAttribute('visibility', 'visible');
    // Opaque twin of the ring, drawn underneath by paint-order: stroke; it
    // keeps the footprint visible when the blue core lands on blue artwork.
    const ring = this.overlay.brushCursorRing;
    ring.setAttribute('cx', fmt(point.x));
    ring.setAttribute('cy', fmt(point.y));
    ring.setAttribute('r', radius);
    ring.setAttribute('visibility', 'visible');
  }

  hideBrushCursor() {
    this.overlay.brushCursor.setAttribute('visibility', 'hidden');
    this.overlay.brushCursorRing.setAttribute('visibility', 'hidden');
  }

  /**
   * Shape Builder region highlights in screen space. Each face is an
   * even-odd ring set; queued (active) faces render with the accent tint.
   */
  showRegions(facesWorld, { activeKeys = null, hoveredKey = null } = {}) {
    const vp = this.store.viewport.peek();
    const nodes = facesWorld.map((face) => {
      const key = regionKeyOf(face);
      const active = activeKeys ? activeKeys.has(key) : false;
      const hovered = hoveredKey === key;
      const d = face.map((ring) => {
        const points = ring.map((point) => {
          const s = worldToScreen(vp, point);
          return `${fmt(s.x)} ${fmt(s.y)}`;
        }).join(' L ');
        return `M ${points} Z`;
      }).join(' ');
      return el('path', {
        d,
        class: hovered ? 'region-preview region-preview-hover' : active ? 'region-preview region-preview-active' : 'region-preview',
      });
    });
    this.overlay.regions.replaceChildren(...nodes);
    this.overlay.regions.setAttribute('visibility', 'visible');
  }

  /** Outline `shape` (null clears) as a hover preview; labelled near `label.at` (screen). */
  showHover(shape, label = null) {
    const key = shape ? `${JSON.stringify(this.store.viewport.peek())}:${shape.id}:${JSON.stringify(shape.geometry)}:${JSON.stringify(shape.transform ?? null)}` : '';
    if (key !== this._hoverKey) {
      this._hoverKey = key;
      if (!shape) this.hoverRoot.replaceChildren();
      else {
        const vp = this.store.viewport.peek();
        const at = (p) => { const s = worldToScreen(vp, p); return `${fmt(s.x)} ${fmt(s.y)}`; };
        let d = '';
        for (const { points, closed } of selectionContours(shape)) {
          d += `M ${at(points[0])}`;
          const count = closed ? points.length : points.length - 1;
          for (let i = 0; i < count; i += 1) {
            const from = points[i], to = points[(i + 1) % points.length];
            d += from.outHandle || to.inHandle ? ` C ${at(from.outHandle || from)} ${at(to.inHandle || to)} ${at(to)}` : ` L ${at(to)}`;
          }
          if (closed) d += ' Z';
        }
        this.hoverRoot.replaceChildren(
          el('path', { class: 'hover-path-halo', d, 'stroke-width': 3 }),
          el('path', { class: 'hover-path', d, 'stroke-width': 1.25 }),
        );
      }
    }
    if (label?.text) {
      this.hoverLabel.textContent = label.text;
      this.hoverLabel.setAttribute('x', fmt(label.at.x + 14));
      this.hoverLabel.setAttribute('y', fmt(label.at.y + 26));
      this.hoverLabel.setAttribute('visibility', 'visible');
    } else this.hoverLabel.setAttribute('visibility', 'hidden');
  }

  hideRegions() {
    this.overlay.regions.replaceChildren();
    this.overlay.regions.setAttribute('visibility', 'hidden');
  }

  /** Display a compact live size/measurement label above a preview box. */
  showDimensions(worldBox, label = null) {
    const vp = this.store.viewport.peek();
    const center = worldToScreen(vp, {
      x: worldBox.x + worldBox.width / 2,
      y: worldBox.y,
    });
    const text = label || `W ${fmt(Math.abs(worldBox.width), 2)} × H ${fmt(Math.abs(worldBox.height), 2)}`;
    this.overlay.dimensions.textContent = text;
    this.overlay.dimensions.setAttribute('x', fmt(center.x));
    this.overlay.dimensions.setAttribute('y', fmt(center.y - 8));
    this.overlay.dimensions.setAttribute('visibility', 'visible');
  }

  hideDimensions() {
    this.overlay.dimensions.setAttribute('visibility', 'hidden');
  }

  /** Screen point -> world point convenience for tools. */
  toWorld(clientPoint) {
    return screenToWorld(this.store.viewport.peek(), clientPoint);
  }
}
