/**
 * Interaction controller — the ONLY place that touches raw pointer events.
 *
 * Responsibilities:
 *  - translate pointer/keyboard/wheel events into tool gestures,
 *  - keep per-frame work OUT of the reactive store (rAF-coalesced preview),
 *  - commit final results to the store exactly once per gesture.
 *
 * The store never sees PointerEvent objects.
 */

import { buildDefaultToolKeys, comboFromEvent, resolveToolKey } from '../core/shortcuts.js';
import { findShape, shapeBounds, translateShape, artboardsOf } from '../core/document.js';
import { createRect, createEllipse, createLine, createPath, createText, rectFromDrag } from '../core/document.js';
import { pointInRings, shapeToRings } from '../core/booleans.js';
import { regionKeyOf } from '../core/regions.js';
import { cubicPoint, moveAnchor, moveAnchorHandle, filletAnchor, cornerWidgetGeometry, handleVisibleSet, anchorsInBox, nearestSegment, bendSegment } from '../core/pathEditing.js';
import { autoSmooth, simplifyPoints, flattenOutline, resample, shapeToPath, radialPoints, quarterArc } from '../core/freeform.js';
import { boxFromCorners, resizeBox, snapToGrid } from '../utils/geometry.js';
import { CURSORS } from './cursors.js';
import { nearestGuide, snapBoxToGuides, snapPointToGuides } from '../core/guides.js';
import { hitTest, shapesInMarquee, pickHandle, pickRotationHandle, HANDLE_CURSORS } from '../core/hitTest.js';
import { screenToWorld, worldToScreen, wheelZoomFactor } from '../core/viewport.js';
import { magnetMove } from '../core/magnet.js';
import { lazyFollow, relax, widthStopsFor } from '../core/strokeShaping.js';
import { snapAngle, constrainDirection, squareDelta, SHIFT_ROTATE_STEP } from '../core/constraints.js';
import { nextId } from '../core/id.js';
import * as store from '../store/editorStore.js';
import { getToolProfile } from './toolProfiles.js';
import { InteractionFeedback } from './interactionFeedback.js';
import { EXTENSION_TOOLS } from './tools/index.js';
import { findTool } from './toolCatalog.js';

const MIN_CREATE_SIZE = 2; // world units — ignore accidental micro-drags
const DRAG_THRESHOLD = 3; // screen px before a press counts as a drag
const CREATE_TOOLS = ['rect', 'roundRect', 'ellipse', 'line', 'polygon', 'star', 'arc', 'spiral', 'rectGrid', 'polarGrid'];
const ANCHOR_TOOLS = ['directSelect', 'anchor', 'addAnchor', 'deleteAnchor'];
const PATH_TOOL_IDS = ['directSelect', 'anchor'];
const DRAWING_TOOLS = ['pen', 'curvature'];

/** Default tool keys: core table plus hotkeys declared by tool modules. */
export const defaultToolKeys = () => (defaultToolKeys.cache ||= buildDefaultToolKeys(Object.fromEntries(Object.entries(EXTENSION_TOOLS).map(([id, tool]) => [id, tool.hotkey]))));

export class InteractionController {
  /**
   * @param {{ svg: SVGSVGElement, renderer: import('./renderer.js').SvgRenderer, requestFrame?: Function }} opts
   */
  constructor({ svg, renderer, requestFrame }) {
    this.svg = svg;
    this.renderer = renderer;
    this.feedback = new InteractionFeedback(renderer, { setCursor: (cursor) => { this.svg.style.cursor = cursor; } });
    this.activeProfile = getToolProfile(store.activeTool.peek());
    this.raf = requestFrame || ((cb) => requestAnimationFrame(cb));

    /** @type {null|Object} active gesture descriptor */
    this.gesture = null;
    this.spaceDown = false;
    this.lastScreen = { x: 0, y: 0 };
    this.penPoints = [];
    this.penDocId = null;
    this.penTool = 'pen';
    this.textEditor = null;
    this.brushWidth = 5;
    this.eraserRadius = 10;
    this._frameQueued = false;
    this._pendingPreview = null;
    this._disposers = [];

    this.toolContext = this.#createToolContext();
    renderer.overlayProvider = () => EXTENSION_TOOLS[store.activeTool.peek()]?.overlay?.(this.toolContext) || [];

    this.#bind();
    // Changing tools keeps unfinished work, as Illustrator does.
    this._disposers.push(store.onToolExit((previous) => {
      this.#leaveExtensionTool(previous);
      this.#closeTextEditor(true);
      if (this.penPoints.length) this.#finishPen(true);
    }));
  }

  #snapshot() {
    return [store.doc.peek(), store.selection.peek(), store.draftShapes.peek()];
  }

  /** Everything a modular tool is allowed to touch. */
  #createToolContext() {
    const self = this;
    return {
      store,
      /** Per-tool memory that survives between gestures (pivots, radii...). */
      memory: {},
      scale: () => store.viewport.peek().scale,
      snap: (p) => self.#snap(p),
      render: () => self.renderer.render(),
      status: (message) => { store.statusText.value = message; },
      preview(nodes = [], add = []) {
        store.draftShapes.value = { replace: new Map(nodes.map((node) => [node.id, node])), add };
        self.renderer.render();
      },
      clearPreview() {
        store.draftShapes.value = null;
        self.renderer.render();
      },
      overlay: (items) => self.renderer.setToolOverlay(items),
      brush: (p, radius) => self.feedback.showBrushCursor(p, radius),
      cursor: (cursor) => self.#setCursor(cursor),
      ask: (label, initial) => (typeof window !== 'undefined' && window.prompt ? window.prompt(label, initial) : null),
      screenPoint: (p) => worldToScreen(store.viewport.peek(), p),
      host: () => self.svg.parentElement,
      svg: () => self.svg,
    };
  }

  #leaveExtensionTool(toolId) {
    const tool = EXTENSION_TOOLS[toolId];
    if (this.gesture?.mode === 'ext') {
      this.gesture.session.cancel?.();
      this.gesture = null;
    }
    tool?.exit?.(this.toolContext);
    store.draftShapes.value = null;
    this.renderer.setToolOverlay?.([]);
    this.feedback.hideBrushCursor();
  }

  /** Radius of a brush-style modular tool, adjustable with [ and ]. */
  #brushRadius(toolId) {
    const tool = EXTENSION_TOOLS[toolId];
    if (!tool?.brush) return 0;
    return this.toolContext.memory[`${toolId}:radius`] ??= tool.brush;
  }

  /* ---------------------------------------------------------------- */
  /* Wiring                                                            */
  /* ---------------------------------------------------------------- */

  #bind() {
    const on = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      this._disposers.push(() => target.removeEventListener(type, fn, opts));
    };

    on(this.svg, 'pointerdown', (e) => { this.renderer.showHover?.(null); this.#onPointerDown(e); });
    on(this.svg, 'pointerleave', () => { if (!this.gesture) this.renderer.showHover?.(null); });
    on(window, 'pointermove', (e) => this.#onPointerMove(e));
    on(window, 'pointerup', (e) => this.#onPointerUp(e));
    on(window, 'pointercancel', () => this.#onPointerCancel());
    on(this.svg, 'wheel', (e) => this.#onWheel(e), { passive: false });
    on(this.svg, 'dblclick', (e) => this.#onDoubleClick(e));
    on(this.svg, 'contextmenu', (e) => {
      e.preventDefault();
      if (this.penPoints.length || this.textEditor) return;
      if (this.gesture) this.#onPointerCancel();
      this.onContextMenu?.({ x: e.clientX, y: e.clientY, ...this.resolveContextTarget(e) });
    });
    on(window, 'keydown', (e) => this.#onKeyDown(e));
    on(window, 'keyup', (e) => this.#onKeyUp(e));
  }

  dispose() {
    this.#closeTextEditor(false);
    this.feedback.clearTransient();
    this._disposers.forEach((d) => d());
    this._disposers.length = 0;
  }

  /** Client coords -> canvas-local CSS px (accounts for element offset & DPR-free layout). */
  /** Guide within 4 screen px of the pointer, if guides can be grabbed. */
  #guideAt(e) {
    const point = this.#world(e);
    const tol = 4 / (store.viewport.peek().scale || 1);
    const guides = store.documentGuides();
    return nearestGuide(guides, 'x', point.x, tol) || nearestGuide(guides, 'y', point.y, tol);
  }

  /**
   * What a right-click at `e` means (docs/architecture/08-CONTEXT-MENU-PLAN.md): selects the object under the
   * pointer when it is not already part of the selection and reports which menu applies.
   */
  resolveContextTarget(e) {
    const doc = store.doc.peek();
    const vp = store.viewport.peek();
    const point = this.#world(e);
    const tool = store.activeTool.peek();
    const anchorTool = tool === 'directSelect' || tool === 'anchor';
    const tolerance = 10 / Math.max(vp.scale, 1e-6);
    if (anchorTool) {
      // Right-click on an anchor of a selected path picks it (unless it is already picked).
      for (const id of store.selection.peek()) {
        const outline = shapeToPath(findShape(doc, id)?.shape);
        const index = outline ? outline.points.findIndex((a) => Math.hypot(a.x - point.x, a.y - point.y) < tolerance) : -1;
        if (index >= 0) {
          if (!(store.anchorSets()[id] || []).includes(index)) store.selectAnchors(id, [index]);
          this.renderer.render();
          return { kind: 'anchors' };
        }
      }
    }
    const leaf = hitTest(store.selectableShapes(), point, 6, vp.scale);
    if (!leaf) return { kind: 'canvas' };
    const chain = [...(findShape(doc, leaf.id)?.path || []), leaf.id];
    const isolated = chain.indexOf(store.isolationId.peek());
    const topId = anchorTool ? leaf.id : (chain[isolated + 1] ?? leaf.id);
    const selected = store.selection.peek();
    if (!selected.includes(topId) && !selected.some((id) => chain.includes(id))) {
      store.select([topId]);
      this.renderer.render();
    }
    if (anchorTool && store.anchorCount() > 0 && Object.keys(store.anchorSets()).some((id) => chain.includes(id))) return { kind: 'anchors' };
    return { kind: 'object' };
  }

  #toCanvasPoint(e) {
    const r = this.svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  #world(e) {
    return screenToWorld(store.viewport.peek(), this.#toCanvasPoint(e));
  }

  #snap(p, profile = getToolProfile(store.activeTool.peek())) {
    if (!profile.snapping) return p;
    const g = store.gridSize.peek();
    let out = { x: snapToGrid(p.x, g), y: snapToGrid(p.y, g) };
    if (store.showGuides.peek() && store.documentGuides().length) {
      const hit = snapPointToGuides(p, store.documentGuides(), 6 / (store.viewport.peek().scale || 1));
      out = { x: hit.snappedX ? hit.x : out.x, y: hit.snappedY ? hit.y : out.y };
    }
    return out;
  }

  /**
   * Apply the Shift constraint of a drawing gesture.
   *
   * rect/roundRect -> square, ellipse -> circle, line -> 45 degree direction.
   * Everything else (polygon, star, grids, ...) keeps the free drag. The same
   * helper runs for the live preview and for the commit, so the shape that is
   * previewed is exactly the shape that is added.
   */
  #constrainDraw(gesture, point, shiftKey) {
    if (!shiftKey) return point;
    const delta = { x: point.x - gesture.start.x, y: point.y - gesture.start.y };
    if (gesture.kind === 'line') {
      const direction = constrainDirection(delta);
      return { x: gesture.start.x + direction.x, y: gesture.start.y + direction.y };
    }
    if (gesture.kind === 'rect' || gesture.kind === 'roundRect' || gesture.kind === 'ellipse') {
      const square = squareDelta(delta);
      return { x: gesture.start.x + square.x, y: gesture.start.y + square.y };
    }
    return point;
  }

  /**
   * Apply the Shift constraint of a move gesture: the selection travels along
   * the nearest 45 degree direction by the length of the pointer displacement
   * (distance preserving, like Illustrator).
   */
  #constrainMove(gesture, point, shiftKey, magnet = false) {
    const delta = { x: point.x - gesture.origin.x, y: point.y - gesture.origin.y };
    let constrained = shiftKey ? constrainDirection(delta) : delta;
    if (store.showGuides.peek() && store.documentGuides().length) {
      if (!gesture.guideBox) {
        const doc = store.doc.peek();
        const boxes = gesture.ids.map((id) => findShape(doc, id)?.shape).filter(Boolean).map(shapeBounds);
        const gx1 = Math.min(...boxes.map((b) => b.x)), gy1 = Math.min(...boxes.map((b) => b.y));
        gesture.guideBox = { x: gx1, y: gy1, width: Math.max(...boxes.map((b) => b.x + b.width)) - gx1, height: Math.max(...boxes.map((b) => b.y + b.height)) - gy1 };
      }
      const snapped = snapBoxToGuides(gesture.guideBox, constrained, store.documentGuides(), 6 / (store.viewport.peek().scale || 1));
      constrained = { x: snapped.x, y: snapped.y };
    }
    if (!magnet) { if (gesture.magnetShown) { this.renderer.hideGuides?.(); gesture.magnetShown = false; } return constrained; }
    // Magnet (hold Ctrl/Cmd while dragging): attach edges and centres to other objects.
    if (!gesture.magnetBox) {
      const doc = store.doc.peek();
      const moving = new Set(gesture.ids);
      const boxes = gesture.ids.map((id) => findShape(doc, id)?.shape).filter(Boolean).map(shapeBounds);
      const x1 = Math.min(...boxes.map((b) => b.x)), y1 = Math.min(...boxes.map((b) => b.y));
      const x2 = Math.max(...boxes.map((b) => b.x + b.width)), y2 = Math.max(...boxes.map((b) => b.y + b.height));
      gesture.magnetBox = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
      const inside = (shape, selected) => selected || moving.has(shape.id);
      const collect = (nodes, selected, out) => {
        for (const node of nodes || []) {
          if (node.visible === false) continue;
          const isMoving = inside(node, selected);
          if (isMoving) continue;
          out.push(shapeBounds(node));
        }
        return out;
      };
      gesture.magnetTargets = [
        ...artboardsOf(doc).map((a) => ({ x: a.x, y: a.y, width: a.width, height: a.height })),
        ...doc.layers.filter((layer) => layer.visible && !layer.template).flatMap((layer) => collect(layer.shapes, false, [])),
      ];
    }
    const scale = store.viewport.peek().scale || 1;
    const result = magnetMove(gesture.magnetBox, constrained, gesture.magnetTargets, 8 / scale);
    this.feedback.showGuides(result.guides);
    gesture.magnetShown = true;
    return { x: result.dx, y: result.dy };
  }

  /**
   * Apply the Shift constraint to a Bézier handle drag: the handle keeps its
   * distance from the anchor while its direction snaps to 45 degree steps.
   */
  #constrainHandle(gesture, anchor, point, shiftKey) {
    if (!shiftKey || !gesture.handle) return point;
    const direction = constrainDirection({ x: point.x - anchor.x, y: point.y - anchor.y });
    return { x: anchor.x + direction.x, y: anchor.y + direction.y };
  }

  /* ---------------------------------------------------------------- */
  /* Preview scheduling — at most one DOM update per frame             */
  /* ---------------------------------------------------------------- */

  #queuePreview(ids, dx, dy) {
    this._pendingPreview = { ids, dx, dy };
    if (this._frameQueued) return;
    this._frameQueued = true;
    this.raf(() => {
      this._frameQueued = false;
      if (!this._pendingPreview) return;
      const { ids: a, dx: x, dy: y } = this._pendingPreview;
      this._pendingPreview = null;
      store.previewTransform(a, x, y); // cheap state; renderer patches attrs
      this.renderer.render(); // draw this frame's offset now, not on the next event
    });
  }

  /* ---------------------------------------------------------------- */
  /* Pointer down                                                      */
  /* ---------------------------------------------------------------- */

  /** Double-click with a selection tool enters/exits group isolation mode. */
  #onDoubleClick(e) {
    const extension = EXTENSION_TOOLS[store.activeTool.peek()];
    if (extension) {
      extension.dblclick?.(this.toolContext, this.#world(e), e);
      return;
    }
    if (DRAWING_TOOLS.includes(store.activeTool.peek())) {
      this.#finishPen(true);
      this.renderer.render();
      return;
    }
    if (store.activeTool.peek() === 'hand') { store.resetView(); this.renderer.render(); return; }
    if (!['select', 'directSelect'].includes(store.activeTool.peek())) return;
    const doc = store.doc.peek();
    const point = this.#world(e);
    const hit = hitTest(store.selectableShapes(), point, 6, store.viewport.peek().scale);
    if (hit) {
      const path = findShape(doc, hit.id)?.path || [];
      const groupId = [...path].reverse().find((id) => findShape(doc, id)?.shape.kind === 'group');
      if (groupId) {
        store.enterIsolation(groupId);
        this.renderer.render();
      }
      return;
    }
    if (store.isolationId.peek()) {
      store.exitIsolation();
      this.renderer.render();
    }
  }

  #onPointerDown(e) {
    const initialTool = store.activeTool.peek();
    if (this.textEditor) {
      this.#closeTextEditor(true);
      e.preventDefault();
      return;
    }
    if (e.button === 0 && this.spaceDown && (e.ctrlKey || e.metaKey)) {
      // Ctrl+Space: temporary Zoom tool (Alt zooms out).
      store.zoom(e.altKey ? 0.8 : 1.25, this.#toCanvasPoint(e));
      this.renderer.render();
      e.preventDefault();
      return;
    }
    if (e.button === 1 || (e.button === 0 && (this.spaceDown || initialTool === 'hand'))) {
      this.gesture = { mode: 'pan', profile: getToolProfile(initialTool), last: this.#toCanvasPoint(e) };
      this.#setCursor('grabbing');
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;

    if ((initialTool === 'select' || initialTool === 'directSelect') && store.showGuides.peek() && !store.lockGuides.peek()) {
      const hitGuide = this.#guideAt(e);
      if (hitGuide) {
        this.gesture = { mode: 'guide-move', profile: getToolProfile(initialTool), guide: hitGuide };
        store.guidePreview.value = { id: hitGuide.id, axis: hitGuide.axis, position: hitGuide.position };
        this.#setCursor(hitGuide.axis === 'x' ? 'col-resize' : 'row-resize');
        e.preventDefault();
        return;
      }
    }

    const point = this.#world(e);
    const tool = store.activeTool.peek();
    this.activeProfile = getToolProfile(tool);
    const scale = store.viewport.peek().scale;
    const hitAt = (tolerance = 8) => hitTest(store.selectableShapes(), point, tolerance, scale);

    const extension = EXTENSION_TOOLS[tool];
    if (extension) {
      e.preventDefault();
      this.toolContext.radius = this.#brushRadius(tool);
      const session = extension.down?.(this.toolContext, point, e);
      if (session) this.gesture = { mode: 'ext', profile: this.activeProfile, session, tool };
      else this.renderer.render();
      return;
    }

    if (tool === 'magicWand') {
      const hit = hitAt();
      if (hit) {
        const matches = store.selectableShapes().filter((shape) =>
          shape.style.fill === hit.style.fill &&
          shape.style.stroke === hit.style.stroke &&
          shape.style.strokeWidth === hit.style.strokeWidth &&
          shape.style.opacity === hit.style.opacity
        ).map((shape) => shape.id);
        store.select(matches, { additive: e.shiftKey });
        this.renderer.render();
      }
      return;
    }
    if (tool === 'lasso') {
      this.gesture = { mode: 'lasso', profile: this.activeProfile, points: [point], additive: e.shiftKey };
      return;
    }
    if (tool === 'zoom') {
      this.gesture = { mode: 'zoom', profile: this.activeProfile, start: point, screen: this.#toCanvasPoint(e) };
      return;
    }
    if (tool === 'type') {
      const hit = hitAt(4);
      e.preventDefault();
      this.#editText(hit?.kind === 'text' ? hit : null, hit?.kind === 'text' ? null : this.#snap(point));
      return;
    }
    if (tool === 'eyedropper') {
      const hit = hitAt();
      if (hit && e.altKey) {
        // Alt+click pours the sampled (current) appearance onto the clicked object.
        store.select([hit.id]);
        const { fill, stroke, strokeWidth } = store.currentStyle.peek();
        store.patchSelectedStyle({ fill, stroke, strokeWidth });
        store.statusText.value = `Applied appearance to ${hit.name}`;
        this.renderer.render();
        return;
      }
      if (hit) {
        store.setCurrentStyle(hit.style);
        if (!store.selection.peek().length) store.select([hit.id]);
        else store.patchSelectedStyle({ ...hit.style });
        store.statusText.value = `Sampled appearance from ${hit.name}`;
        this.renderer.render();
      }
      return;
    }
    if (tool === 'eraser') {
      this.gesture = { mode: 'erase', profile: this.activeProfile, points: [point] };
      this.feedback.showBrushCursor(point, this.eraserRadius, this.activeProfile);
      return;
    }
    if (tool === 'smooth') {
      const hit = hitAt();
      if (hit?.kind !== 'path') {
        store.statusText.value = 'Smooth: click or drag on a path';
        return;
      }
      if (!store.selection.peek().includes(hit.id)) store.select([hit.id]);
      this.gesture = { mode: 'smooth', profile: this.activeProfile, points: [point] };
      this.renderer.render();
      return;
    }
    if (tool === 'shapeBuilder') {
      const faces = store.shapeBuilderRegions();
      const face = faces.find((rings) => pointInRings(point, rings));
      if (e.altKey) {
        if (face) store.shapeBuilderSubtract(face);
      } else {
        if (face) store.shapeBuilderToggle(face);
        this.gesture = { mode: 'shape-builder', profile: this.activeProfile, faces, screen: this.#toCanvasPoint(e), dragged: false, last: point };
      }
      this.#updateShapeBuilderHover(e);
      this.renderer.render();
      return;
    }
    if (tool === 'pencil' || tool === 'brush') {
      const start = { ...this.#snap(point), pressure: this.#pressure(e) };
      this.gesture = { mode: 'freehand', profile: this.activeProfile, points: [start], last: point, kind: tool, brushAt: start, options: this.#drawingOptions() };
      if (tool === 'brush') this.brushWidth = this.gesture.options.width;
      return;
    }
    if (CREATE_TOOLS.includes(tool)) {
      this.gesture = {
        mode: 'create', kind: tool, profile: this.activeProfile, start: this.#snap(point), current: this.#snap(point),
        screen: this.#toCanvasPoint(e), prev: point, sides: 6, tips: 5, turns: 3, rows: 4, columns: 4, corner: null,
      };
      return;
    }
    if (tool === 'pen') {
      this.#penDown(e, point);
      return;
    }
    if (tool === 'curvature') {
      // Drag an anchor of a selected path to reshape it; anywhere else draws.
      let picked = null;
      if (!this.penPoints.length) {
        let best = 12 / scale;
        for (const shape of store.getSelectedShapes().filter((item) => item.kind === 'path')) {
          shape.geometry.points.forEach((anchor, index) => {
            const distance = Math.hypot(point.x - anchor.x, point.y - anchor.y);
            if (distance < best) {
              best = distance;
              picked = { shapeId: shape.id, index, originalPoints: structuredClone(shape.geometry.points), closed: shape.geometry.closed };
            }
          });
        }
      }
      if (picked) this.gesture = { mode: 'curvature-bend', profile: this.activeProfile, ...picked, screen: this.#toCanvasPoint(e), points: null };
      else this.#penDown(e, point);
      return;
    }

    // --- Direct Selection / anchor editing ---------------------------
    if (ANCHOR_TOOLS.includes(tool)) {
      this.#anchorDown(e, tool, point);
      return;
    }

    // --- Select tool -------------------------------------------------
    const doc = store.doc.peek();
    const vp = store.viewport.peek();
    const shapes = store.selectableShapes();

    // 1. Bounding-box handles win priority.
    const selIds = store.selection.peek();
    if (selIds.length) {
      const selShapes = selIds.map((id) => findShape(doc, id)?.shape).filter(Boolean);
      const box = selShapes.length ? unionBoundsOf(selShapes) : null;
      if (box) {
        if (pickRotationHandle(box, point, vp.scale)) {
          const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          store.beginTransformGesture();
          this.gesture = { mode: 'rotate', profile: this.activeProfile, ids: selIds.slice(), center,
            startAngle: Math.atan2(point.y - center.y, point.x - center.x), angle: 0 };
          return;
        }
        const handle = pickHandle(box, point, vp.scale);
        if (handle) {
          store.beginTransformGesture();
          this.gesture = { mode: 'resize', profile: this.activeProfile, handle, startBox: { ...box }, origin: point, keepAspect: e.shiftKey };
          return;
        }
      }
    }

    // 2. Shape hit? Selection picks the whole group, not the leaf inside it.
    const leaf = hitTest(shapes, point, 6, vp.scale);
    if (leaf) {
      const chain = [...(findShape(doc, leaf.id)?.path || []), leaf.id];
      const isolated = chain.indexOf(store.isolationId.peek());
      const hit = { id: chain[isolated + 1] ?? leaf.id };
      // Ctrl/Cmd+click behaves additively: an unselected object joins the
      // selection, an already-selected object becomes the key object.
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
        if (selIds.includes(hit.id)) {
          // Becomes the key object, and the same press may still start a
          // (magnet) drag of the selection.
          store.setKeyObject(hit.id);
          this.renderer.render();
        } else if (selIds.length) {
          store.select([...selIds, hit.id]);
          this.renderer.render();
          return;
        }
      }
      const additive = e.shiftKey;
      let ids = selIds.slice();
      const hitPath = findShape(doc, hit.id)?.path || [];
      const hitBelongsToSelectedGroup = selIds.some((id) => hitPath.includes(id));
      if (additive) {
        if (ids.includes(hit.id)) {
          // Shift-click removes the object from the selection, but Shift-drag
          // moves it along a 45 degree axis. Keep it selected for now and let
          // pointer-up decide (see g.shiftSelect / g.wasSelected / g.nowSelected).
          ids = ids.slice();
        } else {
          ids = [...ids, hit.id];
          store.select(ids);
        }
      } else if (hitBelongsToSelectedGroup) {
        ids = selIds.slice();
      } else if (!ids.includes(hit.id)) {
        ids = [hit.id];
        store.select(ids);
      }
      if (ids.length) {
        store.beginTransformGesture();
        // Shift+click toggles selection, but Shift+drag constrains the move.
        // Which one it is can only be known on pointer-up, so remember the
        // toggle candidate and apply it only when no drag happened.
        this.gesture = {
          mode: 'move', profile: this.activeProfile, ids, origin: point, moved: false,
          shiftSelect: additive, wasSelected: selIds.includes(hit.id), nowSelected: store.selection.peek().includes(hit.id),
          toggledId: hit.id,
        };
      }
      return;
    }

    // 3. Empty canvas → marquee selection.
    if (!e.shiftKey) store.clearSelection();
    this.gesture = { mode: 'marquee', profile: this.activeProfile, start: point, additive: e.shiftKey };
  }

  /* ---------------------------------------------------------------- */
  /* Pointer move                                                      */
  /* ---------------------------------------------------------------- */

  /**
   * "Live corner" lever: with Direct/Anchor Selection, the knob appears next
   * to the nearest path vertex and can be pulled to round that corner.
   */
  #updateCornerWidget(e) {
    const tool = store.activeTool.peek();
    if (!['directSelect', 'anchor'].includes(tool)) {
      this._cornerTarget = null;
      this.renderer.hideCornerWidget();
      return;
    }
    const point = this.#world(e);
    const vp = store.viewport.peek();
    let best = 36 / vp.scale;
    let target = null;
    for (const shape of store.selectableShapes()) {
      if (shape.kind !== 'path' || shape.locked) continue;
      const closed = !!shape.geometry.closed;
      const points = shape.geometry.points || [];
      points.forEach((anchor, index) => {
        const geometry = cornerWidgetGeometry(points, index, { closed, offset: 15 / vp.scale });
        if (!geometry) return;
        const distance = Math.hypot(point.x - geometry.knob.x, point.y - geometry.knob.y);
        if (distance < best) {
          best = distance;
          target = { shapeId: shape.id, index, closed, knob: geometry.knob, corner: geometry.corner, bisector: geometry.bisector };
        }
      });
    }
    this._cornerTarget = target;
    if (target) this.renderer.showCornerWidget(target.knob, target.corner);
    else this.renderer.hideCornerWidget();
  }

  #onPointerMove(e) {
    const g = this.gesture;
    const screen = this.#toCanvasPoint(e);
    this.lastScreen = screen;

    if (!g) {
      const hoverTool = store.activeTool.peek();
      const hoverProfile = getToolProfile(hoverTool);
      const extension = EXTENSION_TOOLS[hoverTool];
      if (extension) {
        if (e.target !== this.svg && !this.svg.contains?.(e.target)) return;
        const radius = this.#brushRadius(hoverTool);
        if (radius) this.feedback.showBrushCursor(this.#world(e), radius);
        else this.feedback.hideBrushCursor();
        this.toolContext.radius = radius;
        this.#setCursor(this.spaceDown ? 'grab' : extension.cursor || hoverProfile.cursor);
        extension.hover?.(this.toolContext, this.#world(e), e);
        return;
      }
      if (hoverProfile.preview.brushCursor) {
        const radius = hoverTool === 'brush' ? this.brushWidth / 2 : hoverTool === 'eraser' ? this.eraserRadius : 12;
        this.feedback.showBrushCursor(this.#world(e), radius, hoverProfile);
      } else {
        this.feedback.hideBrushCursor();
      }
      if (hoverTool === 'shapeBuilder') {
        this.#updateShapeBuilderHover(e);
      } else {
        this.feedback.hideRegions();
      }
      this.#updateHoverCursor(e);
      this.#updateCornerWidget(e);
      if (DRAWING_TOOLS.includes(hoverTool) && this.penPoints.length) {
        this.#previewPen(this.#snap(this.#world(e)));
      }
      return;
    }

    switch (g.mode) {
      case 'ext': {
        const p = this.#world(e);
        const radius = this.#brushRadius(g.tool);
        if (radius) this.feedback.showBrushCursor(p, radius);
        g.session.move?.(p, e);
        break;
      }
      case 'curvature-bend': {
        if (!g.points && !this.#dragged(g, screen)) break;
        const moved = moveAnchor(g.originalPoints, g.index, this.#snap(this.#world(e)));
        const n = moved.length;
        g.points = autoSmooth(moved, g.closed, new Set([(g.index + n - 1) % n, g.index, (g.index + 1) % n]));
        store.previewPathEdit(g.shapeId, g.points, g.closed);
        this.renderer.render();
        break;
      }
      case 'pen-handle': {
        if (!g.moved && !this.#dragged(g, screen)) break;
        g.moved = true;
        const anchor = this.penPoints[g.index];
        if (!anchor) break;
        const to = this.#constrainHandle({ handle: true }, anchor, this.#world(e), e.shiftKey);
        anchor.outHandle = { x: to.x, y: to.y };
        anchor.inHandle = { x: anchor.x * 2 - to.x, y: anchor.y * 2 - to.y };
        this.#previewPen(anchor);
        break;
      }
      case 'erase': {
        const p = this.#world(e);
        g.points.push(p);
        if (g.points.length > 1) this.feedback.showPath(g.points, p, { preview: { realtime: true, anchors: false } });
        this.feedback.showBrushCursor(p, this.eraserRadius, g.profile);
        break;
      }
      case 'smooth':
        g.points.push(this.#world(e));
        this.feedback.showPath(g.points, this.#world(e), { preview: { realtime: true, anchors: false } });
        break;
      case 'shape-builder': {
        if (!g.dragged && !this.#dragged(g, screen)) break;
        g.dragged = true;
        const p = this.#world(e);
        // Sample between events so a fast drag cannot jump over a region.
        for (const sample of resample([g.last, p], 4 / store.viewport.peek().scale)) {
          const face = g.faces.find((rings) => pointInRings(sample, rings));
          if (face && !store.shapeBuilderPending.peek().some((entry) => entry.key === regionKeyOf(face))) {
            store.shapeBuilderToggle(face);
          }
        }
        g.last = p;
        this.#updateShapeBuilderHover(e);
        break;
      }
      case 'zoom':
        this.feedback.showMarquee(boxFromCorners(g.start, this.#world(e)));
        break;
      case 'corner-fillet': {
        const p = this.#world(e);
        const along = Math.max(0, (p.x - g.origin.x) * g.bisector.x + (p.y - g.origin.y) * g.bisector.y);
        const found = findShape(store.doc.peek(), g.shapeId)?.shape;
        if (found?.kind === 'path') {
          store.previewPathEdit(g.shapeId, filletAnchor(found.geometry.points, g.index, along, { closed: g.closed }));
          this.renderer.render();
        }
        break;
      }

      case 'pan': {
        const dx = screen.x - g.last.x;
        const dy = screen.y - g.last.y;
        g.last = screen;
        // Pan mutates only the viewport transform group — no doc churn.
        store.pan(dx, dy);
        this.renderer.render();
        break;
      }
      case 'guide-move': {
        const w = this.#world(e);
        store.guidePreview.value = { id: g.guide.id, axis: g.guide.axis, position: g.guide.axis === 'x' ? w.x : w.y };
        this.renderer.render();
        break;
      }
      case 'segment-bend': {
        if (!g.points && !this.#dragged(g, screen)) break;
        const w = this.#world(e);
        const to = { x: g.grab.x + (w.x - g.start.x), y: g.grab.y + (w.y - g.start.y) };
        g.points = bendSegment(g.originalPoints, g.index, g.t, to, { closed: g.closed });
        store.previewPathEdit(g.shapeId, g.points, g.closed);
        this.renderer.render();
        break;
      }
      case 'anchor-edit': {
        if (!g.moved && !this.#dragged(g, screen)) break;
        g.moved = true;
        const anchor = g.originalPoints[g.index];
        const position = this.#constrainHandle(g, anchor, this.#world(e), e.shiftKey);
        if (g.handle) {
          g.points = moveAnchorHandle(g.originalPoints, g.index, g.handle, position, { mirrored: g.mirrored, independent: g.breakHandles || e.altKey });
        } else if (g.multiSets) {
          const edits = store.moveAnchorSets(g.multiSets, g.multiOriginals, position.x - anchor.x, position.y - anchor.y);
          g.multiEdits = edits;
          store.previewPathEditMulti(edits);
          this.renderer.render();
          break;
        } else if (g.group) {
          const ddx = position.x - anchor.x, ddy = position.y - anchor.y;
          g.points = g.group.reduce((pts, i) => moveAnchor(pts, i, { x: g.originalPoints[i].x + ddx, y: g.originalPoints[i].y + ddy }), g.originalPoints);
        } else g.points = moveAnchor(g.originalPoints, g.index, position);
        store.previewPathEdit(g.shapeId, g.points, g.closed);
        this.renderer.render();
        break;
      }
      case 'move': {
        const p = this.#snap(this.#world(e), g.profile);
        const { x: dx, y: dy } = this.#constrainMove(g, p, e.shiftKey, store.snapToObjects.peek() !== (e.ctrlKey || e.metaKey));
        if (Math.abs(dx) + Math.abs(dy) > 1e-9) g.moved = true;
        const vp = store.viewport.peek();
        this.#queuePreview(g.ids, dx * vp.scale, dy * vp.scale);
        break;
      }
      case 'rotate': {
        const p = this.#world(e);
        const current = Math.atan2(p.y - g.center.y, p.x - g.center.x);
        let degrees = (current - g.startAngle) * 180 / Math.PI;
        // Shift snaps to 45 degree steps (Illustrator behaviour); the committed
        // angle uses the very same helper so preview and result always agree.
        if (e.shiftKey) degrees = snapAngle(degrees, SHIFT_ROTATE_STEP);
        g.angle = degrees;
        store.previewRotation(g.ids, g.center, degrees);
        this.renderer.render();
        break;
      }
      case 'resize': {
        const p = this.#snap(this.#world(e), g.profile);
        const delta = { x: p.x - g.origin.x, y: p.y - g.origin.y };
        const next = this.#resizedBox(g, delta, e);
        g.nextBox = next;
        // Transform the actual selected SVG nodes every frame; document data
        // remains untouched until pointer-up commits the single history entry.
        store.previewResize(store.selection.peek(), g.startBox, next);
        this.renderer.render();
        break;
      }
      case 'lasso': {
        const p = this.#world(e);
        const last = g.points[g.points.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) >= 3 / store.viewport.peek().scale) {
          g.points.push(p);
          this.feedback.showPath(g.points, p, g.profile);
          if (g.profile.preview.brushCursor) this.feedback.showBrushCursor(p, 2.5, g.profile);
        }
        break;
      }
      case 'freehand': {
        const scale = store.viewport.peek().scale;
        const raw = { ...this.#snap(this.#world(e), g.profile), pressure: this.#pressure(e) };
        g.rawLast = raw;
        // Stabiliser: the pen trails the pointer by a "string" whose length grows with Smoothing.
        const string = g.options.smoothing / 100 * 36 / scale;
        const follow = lazyFollow(g.brushAt, raw, string);
        const p = { ...follow, pressure: raw.pressure };
        g.brushAt = p;
        const last = g.points[g.points.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) >= 1.5 / scale) {
          g.points.push(p);
          this.feedback.showPath(g.points, p, g.profile);
          if (g.profile.preview.brushCursor) this.feedback.showBrushCursor(p, 2.5, g.profile);
        }
        break;
      }
      case 'create': {
        const raw = this.#world(e);
        // Holding Space while drawing moves the whole shape instead of resizing it.
        if (this.spaceDown && g.prev) { g.start = { x: g.start.x + raw.x - g.prev.x, y: g.start.y + raw.y - g.prev.y }; }
        g.prev = raw;
        g.current = this.spaceDown ? { x: raw.x, y: raw.y } : this.#snap(raw, g.profile);
        g.shift = e.shiftKey;
        g.alt = e.altKey;
        this.#previewCreate(g);
        break;
      }
      case 'anchor-marquee': {
        const box = boxFromCorners(g.start, this.#world(e));
        g.box = box;
        this.feedback.showMarquee(box);
        break;
      }
      case 'marquee': {
        const p = this.#world(e);
        const box = boxFromCorners(g.start, p);
        this.feedback.showMarquee(box, this.activeProfile);
        g.box = box;
        break;
      }
    }
  }

  /**
   * Cursor, hover outline and label for the pointer at rest, by tool. Mirrors
   * Illustrator's feedback: the object under the pointer lights up, Smart-Guide
   * labels name what is there ("anchor", "path"), and Pen/Direct cursors say
   * what the next click will do.
   */
  #updateHoverCursor(e) {
    const tool = store.activeTool.peek();
    const vp = store.viewport.peek();
    const point = this.#world(e);
    const screen = this.#toCanvasPoint(e);
    const doc = store.doc.peek();
    const hover = (shape, text = null) => this.renderer.showHover?.(shape, text ? { text, at: screen } : null);
    if (this.spaceDown) { this.#setCursor('grab'); hover(null); return; }
    if ((tool === 'select' || tool === 'directSelect') && store.showGuides.peek() && !store.lockGuides.peek()) {
      const guide = this.#guideAt(e);
      if (guide) { hover(null); this.#setCursor(guide.axis === 'x' ? 'col-resize' : 'row-resize'); return; }
    }

    const selectedPaths = () => store.getSelectedShapes().filter((s) => shapeToPath(s));
    const near = (a, b) => Math.hypot(point.x - a.x, point.y - a.y) * vp.scale;
    const anchorHit = (shapes) => {
      for (const shape of shapes) {
        const path = shapeToPath(shape);
        const idx = path.points.findIndex((p) => near(p, point) <= 7);
        if (idx >= 0) return { shape, path, index: idx };
      }
      return null;
    };
    const segmentHit = (shapes) => {
      for (const shape of shapes) {
        const path = shapeToPath(shape);
        const seg = nearestSegment(path.points, point, { closed: path.closed, tolerance: 6 / vp.scale });
        if (seg) return { shape, path, seg };
      }
      return null;
    };

    if (tool === 'pen' || tool === 'addAnchor' || tool === 'deleteAnchor') {
      hover(null);
      if (this.penPoints.length) {
        const first = this.penPoints[0];
        this.#setCursor(this.penPoints.length > 2 && near(first, point) <= 8 ? CURSORS.penClose : getToolProfile(tool).cursor);
        return;
      }
      const paths = selectedPaths();
      const a = anchorHit(paths);
      if (a) {
        const last = a.path.points.length - 1;
        const endpoint = !a.path.closed && (a.index === 0 || a.index === last);
        this.#setCursor(tool === 'addAnchor' ? 'not-allowed' : endpoint && tool === 'pen' ? CURSORS.penContinue : CURSORS.penDelete);
        return;
      }
      if (tool !== 'deleteAnchor' && segmentHit(paths)) { this.#setCursor(CURSORS.penAdd); return; }
      this.#setCursor(getToolProfile(tool).cursor);
      return;
    }
    if (tool === 'directSelect' || tool === 'anchor') {
      const paths = selectedPaths();
      const a = anchorHit(paths);
      if (a) { hover(null, 'anchor'); this.#setCursor(CURSORS.directAnchor); return; }
      const sg = segmentHit(paths);
      if (sg) { hover(null, 'path'); this.#setCursor(CURSORS.directSegment); return; }
      const leaf = hitTest(store.selectableShapes(), point, 6, vp.scale);
      hover(leaf, leaf ? 'path' : null);
      this.#setCursor(CURSORS.direct);
      return;
    }
    if (tool !== 'select') { hover(null); this.#setCursor(getToolProfile(tool).cursor); return; }

    const selIds = store.selection.peek();
    if (selIds.length) {
      const shapes = store.selectableShapes();
      const selShapes = selIds.map((id) => shapes.find((s) => s.id === id)).filter(Boolean);
      const box = selShapes.length ? unionBoundsOf(selShapes) : null;
      if (box) {
        if (pickRotationHandle(box, point, vp.scale)) { hover(null); this.#setCursor('grab'); return; }
        const h = pickHandle(box, point, vp.scale);
        if (h) { hover(null); this.#setCursor(HANDLE_CURSORS[h]); return; }
      }
    }
    const leaf = hitTest(store.selectableShapes(), point, 6, vp.scale);
    if (!leaf) { hover(null); this.#setCursor(CURSORS.select); return; }
    // Selection picks the whole group, so the whole group lights up.
    const chain = [...(findShape(doc, leaf.id)?.path || []), leaf.id];
    const isolated = chain.indexOf(store.isolationId.peek());
    const top = findShape(doc, chain[isolated + 1] ?? leaf.id)?.shape ?? leaf;
    hover(selIds.includes(top.id) ? null : top, null);
    this.#setCursor(CURSORS.selectHover);
  }

  /** Highlight the Shape Builder face under the pointer plus queued faces. */
  #updateShapeBuilderHover(e) {
    const point = this.#world(e);
    const faces = store.shapeBuilderRegions();
    const hovered = faces.find((rings) => pointInRings(point, rings));
    const activeKeys = new Set(store.shapeBuilderPending.peek().map((entry) => entry.key));
    this.feedback.showRegions(faces, {
      activeKeys,
      hoveredKey: hovered ? regionKeyOf(hovered) : null,
      toolProfile: getToolProfile('shapeBuilder'),
    });
  }

  #setCursor(c) {
    this.feedback.setCursor(c);
  }

  /* ---------------------------------------------------------------- */
  /* Pointer up                                                        */
  /* ---------------------------------------------------------------- */

  #onPointerUp(e) {
    const g = this.gesture;
    if (!g) return;
    this.gesture = null;

    switch (g.mode) {
      case 'ext': {
        const before = this.#snapshot();
        g.session.up?.(this.#world(e), e);
        // A repaint after a plain click would stop dblclick from firing.
        if (!EXTENSION_TOOLS[g.tool].dblclick || this.#snapshot().some((value, i) => value !== before[i])) this.renderer.render();
        break;
      }

      case 'curvature-bend': {
        store.pathEditPreview.value = null;
        if (g.points) store.commitPathEdit(g.shapeId, g.points, 'Reshape curve');
        this.renderer.render();
        break;
      }
      case 'pen-handle':
        if (g.closing) this.#finishPen(true, { closed: true });
        break;
      case 'erase':
        this.feedback.hidePath();
        store.eraseAlong(g.points, this.eraserRadius);
        this.renderer.render();
        break;
      case 'smooth': {
        this.feedback.hidePath();
        const scale = store.viewport.peek().scale;
        const [first] = g.points;
        const clicked = g.points.every((p) => Math.hypot(p.x - first.x, p.y - first.y) * scale <= DRAG_THRESHOLD);
        store.smoothSelectedPaths(clicked ? {} : { trail: resample(g.points, 4 / scale), radius: 16 / scale });
        this.renderer.render();
        break;
      }
      case 'shape-builder':
        if (g.dragged) {
          store.shapeBuilderCommit();
          this.feedback.clearTransient();
          this.renderer.render();
        }
        break;
      case 'zoom': {
        this.feedback.hideMarquee();
        const screen = this.#toCanvasPoint(e);
        if (Math.hypot(screen.x - g.screen.x, screen.y - g.screen.y) > 6) store.zoomToBox(boxFromCorners(g.start, this.#world(e)));
        else store.zoom(e.altKey ? 0.8 : 1.25, g.screen);
        this.renderer.render();
        break;
      }

      case 'corner-fillet': {
        const p = this.#snap(this.#world(e));
        const along = Math.max(0, (p.x - g.origin.x) * g.bisector.x + (p.y - g.origin.y) * g.bisector.y);
        store.pathEditPreview.value = null;
        store.setPathAnchorRadius(g.shapeId, g.index, along);
        this.renderer.render();
        break;
      }

      case 'guide-move': {
        const c = this.#toCanvasPoint(e), w = this.#world(e);
        // Dropping a guide back on its ruler removes it.
        const onRuler = store.showRulers.peek() && (g.guide.axis === 'x' ? c.x < 18 : c.y < 18);
        if (onRuler || c.x < 0 || c.y < 0) store.removeGuide(g.guide.id);
        else store.moveGuide(g.guide.id, g.guide.axis === 'x' ? w.x : w.y);
        store.guidePreview.value = null;
        this.#setCursor('default');
        this.renderer.render();
        break;
      }
      case 'segment-bend': {
        if (g.points) store.commitPathEdit(g.shapeId, g.points, 'Bend segment');
        else store.pathEditPreview.value = null;
        this.#setCursor('default');
        this.renderer.render();
        break;
      }
      case 'anchor-edit': {
        if (g.moved && g.multiEdits) {
          store.commitPathEditMulti(g.multiEdits, 'Move anchors');
        } else if (g.moved) {
          store.commitPathEdit(g.shapeId, g.points, g.handle ? 'Edit Bézier handle' : 'Move path anchor');
        } else {
          store.pathEditPreview.value = null;
          const anchor = g.originalPoints[g.index];
          // Anchor Point tool: a click turns a smooth point into a corner.
          if (g.tool === 'anchor' && !g.hitHandle && (anchor.inHandle || anchor.outHandle)) {
            const points = g.originalPoints.map((point, i) => (i === g.index ? { x: point.x, y: point.y } : point));
            store.commitPathEdit(g.shapeId, points, 'Convert to corner');
          }
        }
        this.renderer.render();
        break;
      }

      case 'pan':
        this.#setCursor(this.spaceDown ? 'grab' : 'default');
        break;

      case 'move': {
        if (g.shiftSelect && g.wasSelected && g.nowSelected && !g.moved) {
          // A Shift-click that never turned into a drag keeps its selection
          // meaning: remove the object instead of moving it.
          this._pendingPreview = null;
          store.endTransformGesture(null);
          store.select(g.ids.filter((id) => id !== g.toggledId));
          this.renderer.render();
          break;
        }
        const p = this.#snap(this.#world(e), g.profile);
        const { x: dx, y: dy } = this.#constrainMove(g, p, e.shiftKey, store.snapToObjects.peek() !== (e.ctrlKey || e.metaKey));
        this._pendingPreview = null; // drop queued frames; commit is final
        this.renderer.hideGuides?.();
        let copies = null;
        store.endTransformGesture((draft, markChanged) => {
          if (!g.moved || (dx === 0 && dy === 0)) return;
          markChanged();
          if (e.altKey) {
            copies = store.duplicateInDraft(draft, g.ids, dx, dy);
            return;
          }
          for (const id of g.ids) {
            const found = findShape(draft, id);
            if (found) translateShape(found.shape, dx, dy);
          }
        });
        // Repaint only when something was copied: re-appending nodes after a
        // plain click would stop the browser from firing dblclick.
        if (copies) { store.select(copies); this.renderer.render(); }
        if (g.moved && (dx || dy)) store.recordTransform({ dx, dy });
        break;
      }

      case 'rotate': {
        const p = this.#world(e);
        const current = Math.atan2(p.y - g.center.y, p.x - g.center.x);
        let finalAngle = (current - g.startAngle) * 180 / Math.PI;
        if (e.shiftKey) finalAngle = snapAngle(finalAngle, SHIFT_ROTATE_STEP);
        g.angle = finalAngle;
        store.endTransformGesture((draft, markChanged) => {
          if (Math.abs(g.angle) < 1e-6) return;
          if (store.applyRotationToShapes(draft, g.ids, g.center, g.angle)) markChanged();
        });
        this.renderer.render();
        break;
      }

      case 'resize': {
        this.feedback.hideGeometry();
        if (g.nextBox) {
          const box = g.nextBox;
          store.endTransformGesture((draft, markChanged) => {
            markChanged();
            for (const id of store.selection.peek()) {
              const found = findShape(draft, id);
              if (found) store.applyBoxToShape(found.shape, scaleFromBox(found.shape, g.startBox, box));
            }
          });
        } else {
          store.endTransformGesture(null);
        }
        // Remove the transient SVG transform and sync committed geometry.
        this.renderer.render();
        break;
      }

      case 'lasso': {
        this.feedback.hidePath();
        if (g.points.length >= 3) {
          const picked = store.selectableShapes()
            .filter((shape) => outlineSamples(shape).some((p) => pointInPolygon(p, g.points)))
            .map((shape) => shape.id);
          store.select(picked, { additive: g.additive });
        }
        this.renderer.render();
        break;
      }
      case 'freehand': {
        this.feedback.hidePath();
        this.#finishFreehand(g);
        break;
      }
      case 'create': {
        this.feedback.hideGeometry();
        g.current = this.#snap(this.#world(e), g.profile);
        g.shift = e.shiftKey;
        g.alt = e.altKey;
        const screen = this.#toCanvasPoint(e);
        const clicked = Math.hypot(screen.x - g.screen.x, screen.y - g.screen.y) <= DRAG_THRESHOLD;
        const shapes = clicked ? this.#shapesFromDialog(g) : this.#buildShapes(g);
        if (shapes.length) {
          if (g.kind === 'rectGrid' || g.kind === 'polarGrid') {
            store.addShape({
              id: nextId('group'), kind: 'group', visible: true, locked: false, children: shapes,
              name: g.kind === 'rectGrid' ? 'Rectangular Grid' : 'Polar Grid',
            });
          } else {
            store.addShape(shapes[0]);
          }
          this.renderer.render();
        }
        break;
      }

      case 'anchor-marquee': {
        this.feedback.hideMarquee();
        if (g.box && (g.box.width > 2 || g.box.height > 2)) {
          // Picks anchors inside the box on every path of the document, not just the selected one.
          const found = {};
          const visit = (node) => {
            if (node.visible === false || node.locked) return;
            if (node.kind === 'group') { node.children.forEach(visit); return; }
            const outline = shapeToPath(node);
            if (!outline) return;
            const inside = anchorsInBox(outline.points, g.box);
            if (inside.length) found[node.id] = inside;
          };
          store.selectableShapes().forEach(visit);
          const ids = Object.keys(found);
          const prior = g.additive ? store.anchorSets() : {};
          const merged = { ...prior };
          for (const id of ids) merged[id] = [...new Set([...(prior[id] || []), ...found[id]])];
          const mergedIds = Object.keys(merged);
          if (mergedIds.length) {
            store.select(mergedIds);
            const [first, ...rest] = mergedIds;
            store.selectAnchors(first, merged[first], Object.fromEntries(rest.map((id) => [id, merged[id]])));
          }
        }
        this.renderer.render();
        break;
      }
      case 'marquee': {
        this.feedback.hideMarquee();
        if (g.box && (g.box.width > 2 || g.box.height > 2)) {
          const picked = shapesInMarquee(store.selectableShapes(), g.box).map((s) => s.id);
          store.select(picked, { additive: g.additive });
        }
        break;
      }
    }
  }

  #onPointerCancel() {
    const gesture = this.gesture;
    if (!gesture) return;
    this.gesture = null;
    if (gesture.mode === 'shape-builder') store.shapeBuilderDiscard();
    if (gesture.mode === 'ext') gesture.session.cancel?.();
    store.draftShapes.value = null;
    store.pathEditPreview.value = null;
    this._pendingPreview = null;
    if (gesture.mode === 'move' || gesture.mode === 'resize' || gesture.mode === 'rotate') store.endTransformGesture(null);
    this.feedback.clearTransient();
    this.renderer.render();
    this.#setCursor('default');
  }

  /* ---------------------------------------------------------------- */
  /* Wheel zoom                                                        */
  /* ---------------------------------------------------------------- */

  #onWheel(e) {
    e.preventDefault();
    // Illustrator: Ctrl/Cmd or Alt + wheel zooms at the pointer (trackpad pinch
    // arrives as ctrl+wheel); a plain wheel scrolls, Shift scrolls sideways.
    if (e.ctrlKey || e.metaKey || e.altKey || store.activeTool.peek() === 'zoom') {
      store.zoom(wheelZoomFactor(e.deltaY), this.#toCanvasPoint(e));
    } else {
      const sideways = e.shiftKey && !e.deltaX;
      store.pan(sideways ? -e.deltaY : -e.deltaX, sideways ? 0 : -e.deltaY);
    }
    this.renderer.render();
  }

  /* ---------------------------------------------------------------- */
  /* Keyboard                                                          */
  /* ---------------------------------------------------------------- */

  #isTypingTarget(e) {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }

  #onKeyDown(e) {
    if (this.#isTypingTarget(e)) return;
    const mod = e.ctrlKey || e.metaKey;

    if (e.code === 'Space' && !this.spaceDown) {
      this.spaceDown = true;
      if (!this.gesture) this.#setCursor('grab');
      e.preventDefault();
      return;
    }
    const activeId = store.activeTool.peek();
    const extension = EXTENSION_TOOLS[activeId];
    if (extension) {
      if (e.key === 'Escape' && this.gesture?.mode === 'ext') {
        this.#onPointerCancel();
        return;
      }
      if (this.gesture?.session?.key?.(e) || (!this.gesture && extension.key?.(this.toolContext, e))) {
        e.preventDefault();
        this.renderer.render();
        return;
      }
      if (extension.brush && (e.key === '[' || e.key === ']')) {
        const key = `${activeId}:radius`;
        const radius = Math.max(4, this.#brushRadius(activeId) + (e.key === ']' ? 4 : -4));
        this.toolContext.memory[key] = this.toolContext.radius = radius;
        this.feedback.showBrushCursor(screenToWorld(store.viewport.peek(), this.lastScreen), radius);
        store.statusText.value = `Brush size ${radius * 2}`;
        return;
      }
    }
    if (!mod && !e.altKey && e.key.length === 1) {
      const target = resolveToolKey(comboFromEvent(e), store.getToolKeys(), defaultToolKeys());
      const match = target && findTool(target)?.status === 'ready' ? [target] : null;
      if (match) {
        e.preventDefault();
        store.setActiveTool(match[0]);
        this.renderer.render();
        return;
      }
    }
    if (this.penPoints.length && (e.key === 'Backspace' || e.key === 'Delete' || (mod && !e.shiftKey && e.key.toLowerCase() === 'z'))) {
      e.preventDefault();
      this.penPoints.pop();
      if (this.penPoints.length) this.#previewPen(this.#snap(screenToWorld(store.viewport.peek(), this.lastScreen)));
      else this.feedback.hidePath();
      return;
    }
    if (this.gesture?.mode === 'create' && e.key.startsWith('Arrow')) {
      e.preventDefault();
      this.#adjustCreate(this.gesture, e.key);
      return;
    }
    if (e.key === '[' || e.key === ']') {
      const step = e.key === ']' ? 1 : -1;
      const tool = store.activeTool.peek();
      if (tool === 'brush') { this.brushWidth = Math.max(1, this.brushWidth + step); store.setDrawingOptions?.({ width: this.brushWidth }); }
      if (tool === 'eraser') this.eraserRadius = Math.max(2, this.eraserRadius + step * 2);
      if (tool === 'brush' || tool === 'eraser') {
        store.statusText.value = tool === 'brush' ? `Brush width ${this.brushWidth}` : `Eraser size ${this.eraserRadius * 2}`;
        this.feedback.showBrushCursor(screenToWorld(store.viewport.peek(), this.lastScreen),
          tool === 'brush' ? this.brushWidth / 2 : this.eraserRadius, getToolProfile(tool));
        return;
      }
    }
    if (mod && e.key.toLowerCase() === 'g') {
      e.preventDefault();
      if (e.shiftKey) store.ungroupSelected();
      else store.groupSelected();
      this.renderer.render();
      return;
    }
    // Clipboard shortcuts: internal clipboard, independent of the OS one.
    if (mod && !e.shiftKey && e.code === 'KeyX') {
      e.preventDefault();
      store.cutSelected();
      this.renderer.render();
      return;
    }
    if (mod && !e.shiftKey && e.code === 'KeyC') {
      e.preventDefault();
      store.copySelected();
      this.renderer.render();
      return;
    }
    if (mod && e.code === 'KeyV' && (e.shiftKey || e.altKey)) {
      e.preventDefault();
      store.pasteClipboard('place');
      this.renderer.render();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === 'KeyF' || e.code === 'KeyB')) {
      e.preventDefault();
      store.pasteClipboard(e.code === 'KeyF' ? 'front' : 'back');
      this.renderer.render();
      return;
    }
    if (mod && e.code === 'Digit3') {
      e.preventDefault();
      if (e.altKey) store.showAll(); else store.hideSelected();
      this.renderer.render();
      return;
    }
    if (mod && !e.shiftKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
      e.preventDefault();
      store.arrangeSelected(e.code === 'BracketRight' ? 'forward' : 'backward');
      this.renderer.render();
      return;
    }
    if (mod && !e.shiftKey && e.code === 'KeyV') {
      e.preventDefault();
      store.pasteClipboard();
      this.renderer.render();
      return;
    }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'j') {
      e.preventDefault();
      store.joinSelectedPaths();
      this.renderer.render();
      return;
    }
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.shiftKey ? store.redo() : store.undo();
      this.renderer.render();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      store.redo();
      this.renderer.render();
      return;
    }
    // Contextual taskbar shortcuts: duplicate, transform again and arrange.
    if (mod && e.code === 'KeyD' && !e.shiftKey) {
      e.preventDefault();
      store.duplicateSelected();
      this.renderer.render();
      return;
    }
    if (mod && e.shiftKey && e.code === 'KeyD') {
      e.preventDefault();
      store.transformAgain();
      this.renderer.render();
      return;
    }
    // Object commands: compound paths, clipping masks and locking.
    if (mod && e.code === 'Digit8') {
      e.preventDefault();
      if (e.shiftKey && e.altKey) store.releaseCompoundPath();
      else store.makeCompoundPath();
      this.renderer.render();
      return;
    }
    if (mod && e.altKey && e.code === 'Digit7') {
      e.preventDefault();
      if (e.shiftKey) store.releaseClippingMask();
      else store.makeClippingMask();
      this.renderer.render();
      return;
    }
    if (mod && e.code === 'Digit2') {
      e.preventDefault();
      if (e.altKey) store.unlockAll();
      else store.lockSelected();
      this.renderer.render();
      return;
    }
    if (mod && e.shiftKey && e.code === 'KeyA') {
      e.preventDefault();
      store.clearSelection();
      this.renderer.render();
      return;
    }
    if (mod && e.code === 'KeyA') {
      e.preventDefault();
      store.selectAll();
      this.renderer.render();
      return;
    }
    if (mod && e.shiftKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
      e.preventDefault();
      store.arrangeSelected(e.code === 'BracketRight' ? 'front' : 'back');
      this.renderer.render();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (PATH_TOOL_IDS.includes(store.activeTool.peek()) && store.anchorCount() > 0) store.deleteSelectedAnchors();
      else store.deleteSelected();
      this.renderer.render();
      return;
    }
    if (e.key === 'Escape') {
      this.#finishPen();
      if (store.activeTool.peek() === 'shapeBuilder' && store.shapeBuilderDiscard()) {
        this.feedback.clearTransient();
        this.renderer.render();
        return;
      }
      if (this.gesture) this.#onPointerCancel();
      else this.feedback.clearTransient();
      if (store.isolationId.peek()) {
        store.exitIsolation();
        this.renderer.render();
        return;
      }
      store.clearSelection();
      return;
    }
    // Arrow-key nudging (Shift multiplies the step by ten).
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key] && !mod && !this.penPoints.length) {
      e.preventDefault();
      const [dx, dy] = arrows[e.key];
      const step = e.shiftKey ? 10 : 1;
      // Direct Selection: arrows move only the picked anchors, like Illustrator.
      const moved = PATH_TOOL_IDS.includes(store.activeTool.peek()) && store.anchorCount() > 0
        ? store.nudgeAnchors(dx * step, dy * step)
        : store.nudgeSelected(dx * step, dy * step);
      if (moved) this.renderer.render();
      return;
    }
    if (e.key === 'Enter' && store.activeTool.peek() === 'shapeBuilder') {
      e.preventDefault();
      store.shapeBuilderCommit();
      this.feedback.clearTransient();
      this.renderer.render();
      return;
    }
    if (e.key === 'Enter') {
      if (this.penPoints.length) {
        if (DRAWING_TOOLS.includes(store.activeTool.peek())) this.#finishPen(true);
        return;
      }
      if (store.isolationId.peek()) {
        store.exitIsolation();
        this.renderer.render();
        return;
      }
      if (store.isolateSelection()) this.renderer.render();
      return;
    }
    // Tool hotkeys (Illustrator's defaults).
    if (mod) return;
    let tool = null;
    if (e.shiftKey && e.code === 'Backquote') tool = 'curvature';
    else tool = resolveToolKey(comboFromEvent(e), store.getToolKeys(), defaultToolKeys());
    if (!tool) return;
    store.setActiveTool(tool);
    this.feedback.clearTransient();
    this.renderer.render();
  }

  #onKeyUp(e) {
    if (e.code === 'Space') {
      this.spaceDown = false;
      if (!this.gesture) this.#setCursor('default');
    }
  }

  /* ---------------------------------------------------------------- */
  /* Pen and Curvature                                                 */
  /* ---------------------------------------------------------------- */

  #dragged(gesture, screen) {
    return Math.hypot(screen.x - gesture.screen.x, screen.y - gesture.screen.y) > DRAG_THRESHOLD;
  }

  #penDown(e, point) {
    const snapped = this.#snap(point);
    const tool = store.activeTool.peek();
    if (this.penPoints.length && this.penDocId !== store.doc.peek().id) this.penPoints = [];
    const screen = this.#toCanvasPoint(e);
    // Double-point close on clicking the first anchor again.
    if (this.penPoints.length > 1) {
      const first = this.penPoints[0];
      if (Math.hypot(first.x - snapped.x, first.y - snapped.y) < 8 / store.viewport.peek().scale) {
        this.gesture = { mode: 'pen-handle', profile: this.activeProfile, index: 0, closing: true, screen, moved: false };
        return;
      }
    }
    // A double-click ends the current path. Handle it here (before the
    // browser's dblclick event) so the second click is not stored twice.
    if (e.detail >= 2) {
      this.#finishPen(true);
      return;
    }
    this.penDocId = store.doc.peek().id;
    this.penTool = tool;
    this.penPoints.push({ x: snapped.x, y: snapped.y });
    if (tool === 'pen') this.gesture = { mode: 'pen-handle', profile: this.activeProfile, index: this.penPoints.length - 1, screen, moved: false };
    this.#previewPen(snapped);
    store.statusText.value = tool === 'pen'
      ? 'Pen: click for corners, drag for curves · Enter finishes · Backspace removes a point · Esc cancels'
      : 'Curvature: click to add points · Enter finishes · Backspace removes a point · Esc cancels';
  }

  #previewPen(cursor) {
    const all = [...this.penPoints, { x: cursor.x, y: cursor.y }];
    const curve = flattenOutline(this.penTool === 'curvature' ? autoSmooth(all, false) : all, false);
    const end = curve.pop() || cursor;
    this.feedback.showPath(curve, end, getToolProfile(this.penTool), this.penPoints);
  }

  #finishPen(commit = false, { closed = false } = {}) {
    this.feedback.hidePath();
    if (this.gesture?.mode === 'pen-handle') this.gesture = null;
    const stale = this.penDocId !== store.doc.peek().id;
    let pts = this.penPoints;
    this.penPoints = [];
    if (stale) return;
    if (pts.length >= 2) {
      const a = pts[pts.length - 1];
      const b = pts[pts.length - 2];
      if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) pts.pop();
    }
    if (commit && pts.length >= 2) {
      // Clicking the first anchor again closes the path for real, so the
      // result can feed Boolean/Shape Builder operations (Illustrator parity).
      const shut = closed && pts.length >= (this.penTool === 'curvature' || !pts.some((p) => p.outHandle) ? 3 : 2);
      if (this.penTool === 'curvature') pts = autoSmooth(pts, shut);
      store.addShape(createPath(pts, { closed: shut }, store.newStyle({ open: true })));
      this.renderer.render();
    } else if (!commit && pts.length) {
      store.statusText.value = 'Pen path cancelled';
    }
  }

  /* ---------------------------------------------------------------- */
  /* Anchor tools                                                      */
  /* ---------------------------------------------------------------- */

  #anchorDown(e, tool, point) {
    const doc = store.doc.peek();
    const tolerance = 10 / Math.max(store.viewport.peek().scale, 1e-6);
    const editable = (shape) => (shape && shapeToPath(shape) ? shape : null);
    const selectedPaths = store.selection.peek().map((id) => editable(findShape(doc, id)?.shape)).filter(Boolean);
    // With several paths selected, the one whose anchor is under the pointer is the one being edited.
    let shape = selectedPaths.find((candidate) => shapeToPath(candidate).points.some((anchor) => Math.hypot(anchor.x - point.x, anchor.y - point.y) < tolerance)) || selectedPaths[0];
    const hit = hitTest(store.selectableShapes(), point, 6, store.viewport.peek().scale);
    if (!shape || (hit && hit.id !== shape.id)) {
      if (hit) {
        store.select([hit.id]);
        shape = editable(hit);
      } else if (!shape) {
        store.clearSelection();
        if (tool === 'directSelect') {
          store.clearAnchorSelection();
          this.gesture = { mode: 'anchor-marquee', profile: this.activeProfile, shapeId: null, start: point, additive: e.shiftKey, box: null };
        }
      }
    }
    this.renderer.render();
    if (!shape) return;
    const { points, closed } = shapeToPath(shape);

    if (tool === 'addAnchor') {
      let segment = null;
      let nearest = tolerance;
      const segmentCount = closed ? points.length : points.length - 1;
      for (let index = 0; index < segmentCount; index += 1) {
        const from = points[index], to = points[(index + 1) % points.length];
        const c1 = from.outHandle || from, c2 = to.inHandle || to;
        for (let step = 1; step <= 100; step += 1) {
          const t = step / 100;
          const sample = from.outHandle || to.inHandle ? cubicPoint(from, c1, c2, to, t) : {
            x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t,
          };
          const distance = Math.hypot(point.x - sample.x, point.y - sample.y);
          if (distance < nearest) { nearest = distance; segment = { index, t }; }
        }
      }
      if (segment) store.insertSelectedPathAnchor(shape.id, segment.index, segment.t);
      this.renderer.render();
      return;
    }
    if (tool === 'deleteAnchor') {
      let anchorIndex = -1;
      let nearest = tolerance;
      points.forEach((anchor, index) => {
        const distance = Math.hypot(point.x - anchor.x, point.y - anchor.y);
        if (distance < nearest) { nearest = distance; anchorIndex = index; }
      });
      if (anchorIndex >= 0) store.removeSelectedPathAnchor(shape.id, anchorIndex);
      this.renderer.render();
      return;
    }
    if (this._cornerTarget && this._cornerTarget.shapeId === shape.id) {
      const scale = store.viewport.peek().scale;
      const knob = Math.hypot(point.x - this._cornerTarget.knob.x, point.y - this._cornerTarget.knob.y) * scale;
      const vertex = Math.hypot(point.x - this._cornerTarget.corner.x, point.y - this._cornerTarget.corner.y) * scale;
      // Grab only the knob itself: the vertex (15px away by construction)
      // must keep its ordinary anchor-edit behavior.
      if (knob <= 9 && vertex >= 12) {
        this.gesture = {
          mode: 'corner-fillet', shapeId: shape.id, index: this._cornerTarget.index,
          closed: this._cornerTarget.closed, bisector: this._cornerTarget.bisector, origin: point,
        };
        return;
      }
    }
    let target = null;
    let best = tolerance;
    const pickedNow = store.selectedAnchors.peek();
    const showFor = handleVisibleSet(points.length, pickedNow.shapeId === shape.id ? pickedNow.indices : [], { closed });
    points.forEach((anchor, index) => {
      for (const handle of ['inHandle', 'outHandle']) {
        if (showFor && !showFor.has(index)) continue;
        const at = anchor[handle];
        // A collapsed handle must never steal the anchor underneath it.
        if (!at || Math.hypot(at.x - anchor.x, at.y - anchor.y) < 1e-6) continue;
        const distance = Math.hypot(point.x - at.x, point.y - at.y);
        if (distance < best) { best = distance; target = { index, handle }; }
      }
      const distance = Math.hypot(point.x - anchor.x, point.y - anchor.y);
      if (distance < best) { best = distance; target = { index, handle: null }; }
    });
    if (!target && tool === 'directSelect' && e.altKey && points.length > 1
      && nearestSegment(points, point, { closed, tolerance })) {
      // Alt+click on a path picks every anchor of it.
      store.selectAnchors(shape.id, points.map((_, i) => i));
      this.renderer.render();
      return;
    }
    if (!target && (tool === 'directSelect' || tool === 'anchor') && points.length > 1) {
      // Pressing on a segment drags it: the curve bends under the pointer.
      const seg = nearestSegment(points, point, { closed, tolerance: Math.min(tolerance, 8 / Math.max(store.viewport.peek().scale, 1e-6)) });
      if (seg) {
        this.gesture = {
          mode: 'segment-bend', profile: this.activeProfile, shapeId: shape.id, index: seg.index, t: seg.t,
          closed, originalPoints: structuredClone(points), points: null, screen: this.#toCanvasPoint(e), grab: seg.point, start: point,
        };
        this.#setCursor('grabbing');
        return;
      }
    }
    if (!target) {
      // Empty space: drag a box to pick the anchors inside it.
      if (tool === 'directSelect') {
        if (!e.shiftKey) store.clearAnchorSelection();
        this.gesture = { mode: 'anchor-marquee', profile: this.activeProfile, shapeId: shape.id, start: point, additive: e.shiftKey, box: null };
      } else store.clearAnchorSelection();
      this.renderer.render();
      return;
    }
    // Click picks the anchor (Shift adds/removes). Dragging one of several picked anchors moves them all.
    const sets = store.anchorSets();
    const already = sets[shape.id] || [];
    const keepOthers = Object.fromEntries(Object.entries(sets).filter(([id]) => id !== shape.id));
    let indices;
    let others = {};
    if (e.shiftKey && !target.handle) {
      indices = already.includes(target.index) ? already.filter((i) => i !== target.index) : [...already, target.index];
      others = keepOthers;
    } else if (already.includes(target.index) && !target.handle) {
      indices = already;
      others = keepOthers;
    } else indices = [target.index];
    store.selectAnchors(shape.id, indices, others);
    const multi = !target.handle && Object.keys(others).length > 0 && indices.includes(target.index);
    const multiSets = multi ? store.anchorSets() : null;
    const multiOriginals = multi ? Object.fromEntries(Object.keys(multiSets).map((id) => { const o = shapeToPath(findShape(doc, id)?.shape); return [id, { points: structuredClone(o.points), closed: o.closed }]; })) : null;
    const createHandle = tool === 'anchor' && !target.handle;
    this.gesture = {
      mode: 'anchor-edit', tool, shapeId: shape.id, index: target.index, closed, multiSets, multiOriginals,
      hitHandle: Boolean(target.handle), handle: target.handle || (createHandle ? 'outHandle' : null),
      mirrored: createHandle, breakHandles: e.altKey && Boolean(target.handle),
      group: !target.handle && !createHandle && indices.length > 1 && indices.includes(target.index) ? indices : null,
      originalPoints: structuredClone(points), points: null,
      screen: this.#toCanvasPoint(e), moved: false,
    };
    this.renderer.render();
  }

  /* ---------------------------------------------------------------- */
  /* Freehand, resize and shape creation                               */
  /* ---------------------------------------------------------------- */

  #drawingOptions() {
    const stored = store.drawingOptions?.peek?.();
    return { smoothing: 0, taper: 'none', taperAmount: 0.3, pressure: true, width: this.brushWidth, ...(stored || {}) };
  }

  /** Pen pressure for pen input; mouse and touch report none. */
  #pressure(e) {
    return e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : null;
  }

  #finishFreehand(g) {
    const scale = store.viewport.peek().scale;
    const brush = g.kind === 'brush';
    const options = g.options;
    let points = g.points;
    // The stabiliser lags behind the pointer; finish the line where the pointer ended.
    if (g.rawLast && points.length > 1 && options.smoothing > 0) {
      const last = points[points.length - 1];
      if (Math.hypot(g.rawLast.x - last.x, g.rawLast.y - last.y) > 0.5 / scale) points = [...points, g.rawLast];
    }
    if (points.length < 2) {
      if (!brush) return;
      points = [points[0], points[0]]; // a brush tap leaves a dot
    }
    const samples = points.map((p) => ({ x: p.x, y: p.y, pressure: p.pressure ?? null }));
    const first = points[0], last = points[points.length - 1];
    const closed = !brush && options.taper === 'none' && points.length > 4 && Math.hypot(first.x - last.x, first.y - last.y) * scale <= 8;
    if (closed) points = points.slice(0, -1);
    points = points.map(({ x, y }) => ({ x, y }));
    if (options.smoothing > 0) points = relax(points, Math.round(options.smoothing / 12));
    if (points.length > 2) points = simplifyPoints(points, (1.5 + options.smoothing / 40) / scale);
    if (points.length > 2) points = autoSmooth(points, closed);
    const base = brush ? options.width : store.newStyle({ open: true }).strokeWidth;
    const shape = createPath(points, { closed: closed && points.length > 2 }, {
      ...store.newStyle({ open: true, strokeWidth: brush ? options.width : undefined }),
      strokeLinecap: 'round', strokeLinejoin: 'round',
    });
    const widths = closed ? null : widthStopsFor({
      samples, base: Math.max(base, 1), taper: options.taper, taperAmount: options.taperAmount, usePressure: options.pressure,
    });
    if (widths) shape.geometry.widths = widths;
    shape.name = brush ? 'Brush stroke' : 'Pencil path';
    store.addShape(shape);
    this.renderer.render();
  }

  #resizedBox(g, delta, e) {
    const start = g.startBox;
    const next = resizeBox(start, g.handle, delta, { keepAspect: e.shiftKey || g.keepAspect });
    if (!e.altKey) return next;
    // Alt resizes about the centre: the opposite side mirrors the dragged one.
    const width = Math.max(1, 2 * next.width - start.width);
    const height = Math.max(1, 2 * next.height - start.height);
    return { x: start.x + (start.width - width) / 2, y: start.y + (start.height - height) / 2, width, height };
  }

  /** The exact objects a creation drag would add; preview and commit share it. */
  #buildShapes(g) {
    const { kind, start } = g;
    const shape = [];
    const style = (open = false) => store.newStyle({ open });
    if (kind === 'polygon' || kind === 'star' || kind === 'spiral') {
      // Drawn from the centre; the drag sets radius and rotation (Shift locks upright).
      const dx = g.current.x - start.x, dy = g.current.y - start.y;
      const radius = Math.hypot(dx, dy);
      if (radius < MIN_CREATE_SIZE) return shape;
      const angle = g.shift ? -Math.PI / 2 : Math.atan2(dy, dx);
      if (kind === 'spiral') {
        const count = 32 * g.turns;
        const points = Array.from({ length: count + 1 }, (_, i) => {
          const t = i / count, a = angle + t * Math.PI * 2 * g.turns;
          return { x: start.x + Math.cos(a) * radius * t, y: start.y + Math.sin(a) * radius * t };
        });
        shape.push(Object.assign(createPath(points, { closed: false }, style(true)), { name: 'Spiral' }));
      } else {
        const sides = kind === 'star' ? g.tips : g.sides;
        const points = radialPoints(start, radius, sides, angle, kind === 'star' ? 0.42 : null);
        shape.push(Object.assign(createPath(points, { closed: true }, style()), { name: kind === 'star' ? 'Star' : 'Polygon' }));
      }
      return shape;
    }

    const end = this.#constrainDraw(g, g.current, g.shift);
    const from = g.alt ? { x: start.x * 2 - end.x, y: start.y * 2 - end.y } : start;
    const b = boxFromCorners(from, end);
    if (kind === 'line') {
      if (Math.hypot(b.width, b.height) >= MIN_CREATE_SIZE) shape.push(createLine(from, end, style(true)));
      return shape;
    }
    if (b.width < MIN_CREATE_SIZE || b.height < MIN_CREATE_SIZE) return shape;
    if (kind === 'rect') shape.push(rectFromDrag(from, end, style()));
    if (kind === 'roundRect') {
      const rect = Object.assign(rectFromDrag(from, end, style()), { name: 'Rounded Rectangle' });
      rect.geometry.rx = Math.min(g.corner ?? Math.min(b.width, b.height) * 0.12, b.width / 2, b.height / 2);
      rect.geometry.ry = rect.geometry.rx;
      shape.push(rect);
    }
    if (kind === 'ellipse') shape.push(createEllipse(b, style()));
    if (kind === 'arc') shape.push(Object.assign(createPath(quarterArc(from, end), { closed: false }, style(true)), { name: 'Arc' }));
    const line = (a, c, name) => Object.assign(createLine(a, c, { ...style(true), fill: null }), { name });
    if (kind === 'rectGrid') {
      for (let i = 0; i <= g.columns; i += 1) {
        const x = b.x + (b.width * i) / g.columns;
        shape.push(line({ x, y: b.y }, { x, y: b.y + b.height }, 'Grid line'));
      }
      for (let i = 0; i <= g.rows; i += 1) {
        const y = b.y + (b.height * i) / g.rows;
        shape.push(line({ x: b.x, y }, { x: b.x + b.width, y }, 'Grid line'));
      }
    }
    if (kind === 'polarGrid') {
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      for (let i = 1; i <= g.rows; i += 1) {
        const w = (b.width * i) / g.rows, h = (b.height * i) / g.rows;
        const ring = createEllipse({ x: cx - w / 2, y: cy - h / 2, width: w, height: h }, { ...style(true), fill: null });
        shape.push(Object.assign(ring, { name: 'Polar Grid Ring' }));
      }
      for (let i = 0; i < 12; i += 1) {
        const angle = (i * Math.PI) / 6;
        shape.push(line({ x: cx, y: cy }, { x: cx + (Math.cos(angle) * b.width) / 2, y: cy + (Math.sin(angle) * b.height) / 2 }, 'Polar grid line'));
      }
    }
    return shape;
  }

  #previewCreate(g) {
    const boxed = ['rect', 'roundRect', 'ellipse', 'line'].includes(g.kind);
    const shapes = this.#buildShapes(g);
    const end = this.#constrainDraw(g, g.current, g.shift);
    const from = g.alt ? { x: g.start.x * 2 - end.x, y: g.start.y * 2 - end.y } : g.start;
    let box = boxFromCorners(from, end);
    if (!boxed && shapes.length) {
      const all = shapes.map(shapeBounds);
      const x = Math.min(...all.map((s) => s.x)), y = Math.min(...all.map((s) => s.y));
      box = { x, y, width: Math.max(...all.map((s) => s.x + s.width)) - x, height: Math.max(...all.map((s) => s.y + s.height)) - y };
    }
    this.feedback.showGeometry(g.kind, box, from, end, g.profile);
    if (!boxed) {
      this.renderer.setGhostOutlines?.(shapes.map((shape) => {
        if (shape.kind === 'ellipse') return { points: flattenOutline(shapeToPath(shape).points, true), closed: true };
        const outline = shapeToPath(shape);
        return { points: flattenOutline(outline.points, outline.closed), closed: outline.closed };
      }));
    }
  }

  #adjustCreate(g, key) {
    const step = key === 'ArrowUp' || key === 'ArrowRight' ? 1 : -1;
    const vertical = key === 'ArrowUp' || key === 'ArrowDown';
    if (g.kind === 'polygon') g.sides = Math.max(3, g.sides + step);
    if (g.kind === 'star') g.tips = Math.max(3, g.tips + step);
    if (g.kind === 'spiral') g.turns = Math.max(1, g.turns + step);
    if (g.kind === 'rectGrid' && !vertical) g.columns = Math.max(1, g.columns + step);
    if (g.kind === 'rectGrid' && vertical) g.rows = Math.max(1, g.rows + step);
    if (g.kind === 'polarGrid') g.rows = Math.max(1, g.rows + step);
    if (g.kind === 'roundRect') {
      const box = boxFromCorners(g.start, g.current);
      g.corner = Math.max(0, (g.corner ?? Math.min(box.width, box.height) * 0.12) + step * 2);
    }
    this.#previewCreate(g);
  }

  /** A plain click asks for exact dimensions, like Illustrator's dialogs. */
  #shapesFromDialog(g) {
    if (typeof window === 'undefined' || !window.prompt) return [];
    const ask = (label, initial) => {
      const answer = window.prompt(label, initial);
      return answer == null ? null : answer.split(/[x×,]/i).map((part) => Number.parseFloat(part));
    };
    const valid = (values, count) => values && values.length >= count && values.slice(0, count).every((v) => Number.isFinite(v) && v > 0);
    const base = { ...g, alt: false, shift: false };
    if (g.kind === 'polygon' || g.kind === 'star') {
      const values = ask(g.kind === 'star' ? 'Star: radius, points' : 'Polygon: radius, sides', g.kind === 'star' ? '50, 5' : '50, 6');
      if (!valid(values, 1)) return [];
      const count = Math.max(3, Math.round(values[1] || (g.kind === 'star' ? 5 : 6)));
      return this.#buildShapes({ ...base, shift: true, sides: count, tips: count, current: { x: g.start.x, y: g.start.y - values[0] } });
    }
    if (g.kind === 'line') {
      const values = ask('Line: length, angle in degrees', '100, 0');
      if (!values || !(values[0] > 0)) return [];
      const angle = (-(values[1] || 0) * Math.PI) / 180;
      return this.#buildShapes({ ...base, current: { x: g.start.x + Math.cos(angle) * values[0], y: g.start.y + Math.sin(angle) * values[0] } });
    }
    const values = ask('Size: width x height', '100 x 100');
    if (!valid(values, 2)) return [];
    const corner = { x: g.start.x + values[0], y: g.start.y + values[1] };
    if (g.kind === 'spiral') return this.#buildShapes({ ...base, shift: true, current: { x: g.start.x, y: g.start.y - values[0] / 2 } });
    return this.#buildShapes({ ...base, current: corner });
  }

  /* ---------------------------------------------------------------- */
  /* On-canvas text editing                                            */
  /* ---------------------------------------------------------------- */

  #measure(content, font) {
    const ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
    if (!ctx) return null;
    ctx.font = `${font.fontWeight || 400} ${font.fontSize}px ${font.fontFamily}`;
    const width = ctx.measureText(content).width;
    return Number.isFinite(width) ? width : null;
  }

  #editText(shape, point) {
    const font = shape
      ? shape.geometry
      : { fontSize: 48, fontWeight: 400, fontFamily: 'Arial, Helvetica, sans-serif' };
    const finish = (value) => {
      const content = value.trim();
      if (shape) {
        store.select([shape.id]);
        if (!content) store.deleteSelected();
        else if (content !== shape.geometry.text) {
          const measuredWidth = this.#measure(content, font);
          store.updateTextGeometry({ text: content, ...(measuredWidth == null ? {} : { measuredWidth }) });
        }
      } else if (content) {
        const current = store.currentStyle.peek();
        const text = createText(point, {
          content, fontSize: font.fontSize, fontWeight: font.fontWeight, fontFamily: font.fontFamily,
          measuredWidth: this.#measure(content, font),
          style: current.fillChosen ? { fill: current.fill } : {},
        });
        store.addShape(text);
      }
      this.renderer.render();
    };

    const host = this.svg.parentElement;
    if (!host || typeof document === 'undefined') {
      const value = typeof window !== 'undefined' && window.prompt
        ? window.prompt('Text content', shape?.geometry.text ?? '') : null;
      if (value != null) finish(value);
      return;
    }
    const viewport = store.viewport.peek();
    const at = worldToScreen(viewport, shape ? shape.geometry : point);
    const input = document.createElement('input');
    input.className = 'canvas-text-editor';
    input.setAttribute('aria-label', 'Text on canvas');
    input.maxLength = 200;
    input.value = shape?.geometry.text ?? '';
    input.style.left = `${(this.svg.offsetLeft || 0) + at.x}px`;
    input.style.top = `${(this.svg.offsetTop || 0) + at.y - font.fontSize * viewport.scale}px`;
    input.style.font = `${font.fontWeight || 400} ${font.fontSize * viewport.scale}px ${font.fontFamily}`;
    this.textEditor = { input, finish };
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') this.#closeTextEditor(true);
      if (event.key === 'Escape') this.#closeTextEditor(false);
    });
    input.addEventListener('blur', () => this.#closeTextEditor(true));
    host.appendChild(input);
    input.focus();
  }

  #closeTextEditor(commit) {
    const editor = this.textEditor;
    if (!editor) return;
    this.textEditor = null;
    const value = editor.input.value;
    editor.input.remove();
    if (commit) editor.finish(value);
    // Let the panels, which repaint on input events, pick up the change.
    if (typeof window !== 'undefined' && window.dispatchEvent && typeof Event === 'function') window.dispatchEvent(new Event('keyup'));
  }
}

/* -------------------------------------------------------------------- */
/* Local geometry helpers (kept here so tools stay readable)             */
/* -------------------------------------------------------------------- */


function pointInPolygon(point, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    const crosses = ((a.y > point.y) !== (b.y > point.y)) &&
      (point.x < ((b.x - a.x) * (point.y - a.y)) / ((b.y - a.y) || Number.EPSILON) + a.x);
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Points along an object's outline, for lasso containment. */
function outlineSamples(shape) {
  const outline = shape.kind === 'path' || shape.kind === 'line' ? shapeToPath(shape) : null;
  if (outline) return resample(flattenOutline(outline.points, outline.closed), 4);
  const boolean = shapeToRings(shape);
  if (boolean.ok) return boolean.rings.flatMap((ring) => resample([...ring, ring[0]], 4));
  const b = shapeBounds(shape);
  return resample([{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y }, { x: b.x + b.width, y: b.y + b.height }, { x: b.x, y: b.y + b.height }, { x: b.x, y: b.y }], 4);
}

function unionBoundsOf(shapes) {
  let acc = null;
  for (const s of shapes) {
    const b = shapeBoundsLocal(s);
    if (!acc) { acc = { ...b }; continue; }
    const x = Math.min(acc.x, b.x);
    const y = Math.min(acc.y, b.y);
    acc = {
      x, y,
      width: Math.max(acc.x + acc.width, b.x + b.width) - x,
      height: Math.max(acc.y + acc.height, b.y + b.height) - y,
    };
  }
  return acc;
}

function shapeBoundsLocal(s) { return shapeBounds(s); }

/** Map a shape's own box through the (startGroupBox -> endBox) affine. */
function scaleFromBox(shape, startBox, endBox) {
  const b = shapeBounds(shape);
  const sx = startBox.width === 0 ? 1 : endBox.width / startBox.width;
  const sy = startBox.height === 0 ? 1 : endBox.height / startBox.height;
  return {
    x: endBox.x + (b.x - startBox.x) * sx,
    y: endBox.y + (b.y - startBox.y) * sy,
    width: b.width * sx,
    height: b.height * sy,
  };
}
