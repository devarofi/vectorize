/**
 * Interaction controller — the ONLY place that touches raw pointer events.
 *
 * Responsibilities:
 *  - translate pointer/keyboard/wheel events into tool gestures,
 *  - keep per-frame work OUT of the reactive store (rAF-coalesced preview),
 *  - commit final results to the store exactly once per gesture.
 *
 * Tools implemented: select/move/resize/marquee, rect, ellipse, line,
 * pen (click-to-add, double-click/Enter to finish), space/middle pan, wheel
 * zoom. The store never sees PointerEvent objects.
 */

import { findShape } from '../core/document.js';
import { pointInRings } from '../core/booleans.js';
import { regionKeyOf } from '../core/regions.js';
import { cubicPoint, moveAnchor, moveAnchorHandle, filletAnchor, cornerWidgetGeometry } from '../core/pathEditing.js';
import { createRect, createEllipse, createLine, createPath, createText, rectFromDrag } from '../core/document.js';
import { boxFromCorners, resizeBox, snapToGrid } from '../utils/geometry.js';
import { hitTest, shapesInMarquee, pickHandle, pickRotationHandle, HANDLE_CURSORS } from '../core/hitTest.js';
import { screenToWorld, wheelZoomFactor } from '../core/viewport.js';
import { snapAngle, constrainDirection, squareDelta, SHIFT_ROTATE_STEP } from '../core/constraints.js';
import * as store from '../store/editorStore.js';
import { getToolProfile } from './toolProfiles.js';
import { InteractionFeedback } from './interactionFeedback.js';

const MIN_CREATE_SIZE = 2; // world units — ignore accidental micro-drags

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
    this._frameQueued = false;
    this._pendingPreview = null;
    this._disposers = [];

    this.#bind();
  }

  /* ---------------------------------------------------------------- */
  /* Wiring                                                            */
  /* ---------------------------------------------------------------- */

  #bind() {
    const on = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      this._disposers.push(() => target.removeEventListener(type, fn, opts));
    };

    on(this.svg, 'pointerdown', (e) => this.#onPointerDown(e));
    on(window, 'pointermove', (e) => this.#onPointerMove(e));
    on(window, 'pointerup', (e) => this.#onPointerUp(e));
    on(window, 'pointercancel', () => this.#onPointerCancel());
    on(this.svg, 'wheel', (e) => this.#onWheel(e), { passive: false });
    on(this.svg, 'dblclick', (e) => {
      if (store.activeTool.peek() === 'pen') this.#finishPen(true);
      this.#onDoubleClick(e);
    });
    on(window, 'keydown', (e) => this.#onKeyDown(e));
    on(window, 'keyup', (e) => this.#onKeyUp(e));
  }

  dispose() {
    this.feedback.clearTransient();
    this._disposers.forEach((d) => d());
    this._disposers.length = 0;
  }

  /** Client coords -> canvas-local CSS px (accounts for element offset & DPR-free layout). */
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
    return { x: snapToGrid(p.x, g), y: snapToGrid(p.y, g) };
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
  #constrainMove(gesture, point, shiftKey) {
    const delta = { x: point.x - gesture.origin.x, y: point.y - gesture.origin.y };
    return shiftKey ? constrainDirection(delta) : delta;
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
    });
  }

  /* ---------------------------------------------------------------- */
  /* Pointer down                                                      */
  /* ---------------------------------------------------------------- */

  /** Double-click with a selection tool enters/exits group isolation mode. */
  #onDoubleClick(e) {
    if (store.activeTool.peek() === 'pen') {
      this.#finishPen(true);
      this.renderer.render();
      return;
    }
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
    if (e.button === 1 || (e.button === 0 && (this.spaceDown || initialTool === 'hand'))) {
      this.gesture = { mode: 'pan', profile: getToolProfile(initialTool), last: this.#toCanvasPoint(e) };
      this.#setCursor('grabbing');
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;

    const point = this.#world(e);
    const tool = store.activeTool.peek();
    this.activeProfile = getToolProfile(tool);

    if (tool === 'magicWand') {
      const hit = hitTest(store.selectableShapes(), point, 8, store.viewport.peek().scale);
      if (hit) {
        const sample = store.selectableShapes().find((shape) => shape.id === hit.id);
        const matches = store.selectableShapes().filter((shape) =>
          shape.style.fill === sample.style.fill &&
          shape.style.stroke === sample.style.stroke &&
          shape.style.strokeWidth === sample.style.strokeWidth &&
          shape.style.opacity === sample.style.opacity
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
      store.zoom(e.shiftKey ? 0.8 : 1.25, this.#toCanvasPoint(e));
      this.renderer.render();
      return;
    }
    if (tool === 'type') {
      const content = typeof window !== 'undefined' && window.prompt
        ? window.prompt('Text content', 'RABBIT LOGO') : 'RABBIT LOGO';
      if (content == null || !content.trim()) return;
      const fontSize = 48, fontWeight = 400;
      const fontFamily = 'Arial, Helvetica, sans-serif';
      let measuredWidth = null;
      const ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
      if (ctx) {
        ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
        const m = ctx.measureText(content.trim());
        if (Number.isFinite(m.width)) measuredWidth = m.width;
      }
      const shape = createText(this.#snap(point), { content: content.trim(), fontSize, fontWeight, fontFamily, measuredWidth });
      store.addShape(shape);
      store.select([shape.id]);
      this.renderer.render();
      return;
    }
    if (tool === 'eyedropper') {
      const hit = hitTest(store.selectableShapes(), point, 8, store.viewport.peek().scale);
      if (hit) {
        const sampled = store.selectableShapes().find((shape) => shape.id === hit.id);
        if (sampled) {
          if (!store.selection.peek().length) store.select([sampled.id]);
          else store.patchSelectedStyle({ ...sampled.style });
          store.statusText.value = `Sampled appearance from ${sampled.name}`;
          this.renderer.render();
        }
      }
      return;
    }
    if (tool === 'eraser') {
      const hit = hitTest(store.selectableShapes(), point, 8, store.viewport.peek().scale);
      if (hit) {
        store.select([hit.id]);
        store.deleteSelected();
        this.renderer.render();
      }
      return;
    }
    if (tool === 'smooth') {
      store.smoothSelectedPaths();
      this.renderer.render();
      return;
    }
    if (tool === 'shapeBuilder') {
      const faces = store.shapeBuilderRegions();
      const face = faces.find((rings) => pointInRings(point, rings));
      if (face) {
        if (e.altKey) store.shapeBuilderSubtract(face);
        else store.shapeBuilderToggle(face);
        this.#updateShapeBuilderHover(e);
        this.renderer.render();
      }
      return;
    }
    if (tool === 'pencil' || tool === 'brush') {
      this.gesture = { mode: 'freehand', profile: this.activeProfile, points: [this.#snap(point)], last: point, kind: tool };
      return;
    }
    if (['rect', 'roundRect', 'ellipse', 'line', 'polygon', 'star', 'arc', 'spiral', 'rectGrid', 'polarGrid'].includes(tool)) {
      this.gesture = { mode: 'create', kind: tool, profile: this.activeProfile, start: this.#snap(point), current: this.#snap(point) };
      return;
    }
    if (tool === 'pen') {
      const snapped = this.#snap(point);
      // Double-point close on clicking the first anchor again.
      if (this.penPoints.length > 1) {
        const first = this.penPoints[0];
        if (Math.hypot(first.x - snapped.x, first.y - snapped.y) < 8 / store.viewport.peek().scale) {
          this.#finishPen(true, { closed: true });
          return;
        }
      }
      // A double-click ends the current path. Handle it here (before the
      // browser's dblclick event) so the second click is not stored twice.
      if (e.detail >= 2) {
        this.#finishPen(true);
        return;
      }
      this.penPoints.push(snapped);
      this.feedback.showPath(this.penPoints, snapped, this.activeProfile);
      store.statusText.value = 'Pen: click to add points · double-click or Enter to finish · Esc to cancel';
      return;
    }
    if (tool === 'curvature') {
      // Bend the nearest anchor of a SELECTED path: preview in realtime while
      // dragging, commit as one undoable Bézier step on release.
      const candidates = store.getSelectedShapes().filter((shape) => shape.kind === 'path');
      let best = 12 / store.viewport.peek().scale;
      let picked = null;
      for (const shape of candidates) {
        shape.geometry.points.forEach((anchor, index) => {
          const distance = Math.hypot(point.x - anchor.x, point.y - anchor.y);
          if (distance < best) { best = distance; picked = { shapeId: shape.id, index, anchor: { x: anchor.x, y: anchor.y } }; }
        });
      }
      if (!picked) {
        store.statusText.value = 'Curvature: select a path, then drag an anchor to bend it';
        this.renderer.render();
        return;
      }
      this.gesture = { mode: 'curvature-bend', ...picked, original: point };
      return;
    }

    // --- Direct Selection / anchor editing ---------------------------
    if (['directSelect', 'anchor', 'addAnchor', 'deleteAnchor'].includes(tool)) {
      const doc = store.doc.peek();
      const tolerance = 10 / Math.max(store.viewport.peek().scale, 1e-6);
      let pathShape = store.selection.peek().map((id) => findShape(doc, id)?.shape).find((shape) => shape?.kind === 'path');
      const hit = hitTest(store.selectableShapes(), point, 6, store.viewport.peek().scale);
      if (!pathShape || (hit && hit.id !== pathShape.id)) {
        if (hit) {
          store.select([hit.id]);
          this.renderer.render();
          pathShape = hit.kind === 'path' ? hit : null;
        } else if (!pathShape) {
          store.clearSelection();
        }
      }
      if (!pathShape) {
        this.renderer.render();
        return;
      }
      if (tool === 'addAnchor') {
        const points = pathShape.geometry.points;
        let segment = null;
        let nearest = tolerance;
        const segmentCount = pathShape.geometry.closed ? points.length : points.length - 1;
        for (let index = 0; index < segmentCount; index += 1) {
          const from = points[index], to = points[(index + 1) % points.length];
          const c1 = from.outHandle || from, c2 = to.inHandle || to;
          for (let step = 1; step <= 40; step += 1) {
            const t = step / 40;
            const sample = from.outHandle || to.inHandle ? cubicPoint(from, c1, c2, to, t) : {
              x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t,
            };
            const distance = Math.hypot(point.x - sample.x, point.y - sample.y);
            if (distance < nearest) { nearest = distance; segment = { index, t }; }
          }
        }
        if (segment) store.insertSelectedPathAnchor(pathShape.id, segment.index, segment.t);
        this.renderer.render();
        return;
      }
      if (tool === 'deleteAnchor') {
        let anchorIndex = -1;
        let nearest = tolerance;
        pathShape.geometry.points.forEach((anchor, index) => {
          const distance = Math.hypot(point.x - anchor.x, point.y - anchor.y);
          if (distance < nearest) { nearest = distance; anchorIndex = index; }
        });
        if (anchorIndex >= 0) store.removeSelectedPathAnchor(pathShape.id, anchorIndex);
        this.renderer.render();
        return;
      }
      if (this._cornerTarget && tool !== 'deleteAnchor' && tool !== 'addAnchor') {
        const vp0 = store.viewport.peek();
        const knobScreenDistance = Math.hypot(point.x - this._cornerTarget.knob.x, point.y - this._cornerTarget.knob.y) * vp0.scale;
        const anchorScreenDistance = Math.hypot(point.x - this._cornerTarget.corner.x, point.y - this._cornerTarget.corner.y) * vp0.scale;
        // Grab only the knob itself: the vertex (15px away by construction)
        // must keep its ordinary anchor-edit behavior.
        if (knobScreenDistance <= 9 && anchorScreenDistance >= 12) {
          this.gesture = {
            mode: 'corner-fillet', shapeId: this._cornerTarget.shapeId, index: this._cornerTarget.index,
            closed: this._cornerTarget.closed, bisector: this._cornerTarget.bisector, origin: point,
          };
          return;
        }
      }
      let target = null;
      let best = tolerance;
      pathShape.geometry.points.forEach((anchor, index) => {
        for (const handle of ['inHandle', 'outHandle']) {
          if (!anchor[handle]) continue;
          const distance = Math.hypot(point.x - anchor[handle].x, point.y - anchor[handle].y);
          if (distance < best) { best = distance; target = { index, handle }; }
        }
        const distance = Math.hypot(point.x - anchor.x, point.y - anchor.y);
        if (distance < best) { best = distance; target = { index, handle: null }; }
      });
      if (target) {
        const originalPoints = pathShape.geometry.points;
        const createHandle = tool === 'anchor' && !target.handle;
        this.gesture = {
          mode: 'anchor-edit', shapeId: pathShape.id, index: target.index,
          handle: target.handle || (createHandle ? 'outHandle' : null),
          mirrored: createHandle || e.altKey,
          originalPoints: structuredClone(originalPoints),
          points: structuredClone(originalPoints),
        };
      }
      this.renderer.render();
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

    // 2. Shape hit?
    const hit = hitTest(shapes, point, 6, vp.scale);
    if (hit) {
      // Ctrl/Cmd+click behaves additively: an unselected object joins the
      // selection, an already-selected object becomes the key object.
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
        if (selIds.includes(hit.id)) {
          store.setKeyObject(hit.id);
          this.renderer.render();
          return;
        }
        if (selIds.length) {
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
      if (hoverProfile.preview.brushCursor) {
        this.feedback.showBrushCursor(this.#world(e), hoverTool === 'brush' ? 2.5 : 12, hoverProfile);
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
      if (store.activeTool.peek() === 'pen' && this.penPoints.length) {
        this.feedback.showPath(this.penPoints, this.#snap(this.#world(e)), this.activeProfile);
      }
      return;
    }

    switch (g.mode) {
      case 'curvature-bend': {
        const found = findShape(store.doc.peek(), g.shapeId)?.shape;
        if (found?.kind === 'path') {
          const points = found.geometry.points.map((pt) => ({ ...pt }));
          const anchor = points[g.index];
          // Handles mirror the drag, biased by the local tangent so the bend
          // reads as a smooth arc rather than a spike.
          const dx = this.#world(e).x - anchor.x;
          const dy = this.#world(e).y - anchor.y;
          anchor.inHandle = { x: anchor.x - dx * 0.45, y: anchor.y - dy * 0.45 };
          anchor.outHandle = { x: anchor.x + dx * 0.45, y: anchor.y + dy * 0.45 };
          store.previewPathEdit(g.shapeId, points);
          this.renderer.render();
        }
        break;
      }

      case 'corner-fillet': {
        const p = this.#world(e);
        const along = Math.max(0, (p.x - g.origin.x) * g.bisector.x + (p.y - g.origin.y) * g.bisector.y);
        const found = findShape(store.doc.peek(), g.shapeId)?.shape;
        if (found?.kind === 'path') {
          store.previewPathEdit(g.shapeId, filletAnchor(found.shape.geometry.points, g.index, along, { closed: g.closed }));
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
      case 'anchor-edit': {
        const anchor = g.originalPoints[g.index];
        const position = this.#constrainHandle(g, anchor, this.#world(e), e.shiftKey);
        g.points = g.handle
          ? moveAnchorHandle(g.originalPoints, g.index, g.handle, position, { mirrored: g.mirrored || e.altKey })
          : moveAnchor(g.originalPoints, g.index, position);
        store.previewPathEdit(g.shapeId, g.points);
        this.renderer.render();
        break;
      }
      case 'move': {
        const p = this.#snap(this.#world(e), g.profile);
        const { x: dx, y: dy } = this.#constrainMove(g, p, e.shiftKey);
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
        const next = resizeBox(g.startBox, g.handle, delta, { keepAspect: e.shiftKey || g.keepAspect });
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
        const p = this.#snap(this.#world(e), g.profile);
        const last = g.points[g.points.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) >= 1.5 / store.viewport.peek().scale) {
          g.points.push(p);
          this.feedback.showPath(g.points, p, g.profile);
          if (g.profile.preview.brushCursor) this.feedback.showBrushCursor(p, 2.5, g.profile);
        }
        break;
      }
      case 'create': {
        g.current = this.#constrainDraw(g, this.#snap(this.#world(e), g.profile), e.shiftKey);
        const box = boxFromCorners(g.start, g.current);
        this.feedback.showGeometry(g.kind, box, g.start, g.current, g.profile);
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

  #updateHoverCursor(e) {
    const tool = store.activeTool.peek();
    if (this.spaceDown) { this.#setCursor('grab'); return; }
    if (tool !== 'select') { this.#setCursor(getToolProfile(tool).cursor); return; }
    const point = this.#world(e);
    const vp = store.viewport.peek();
    const selIds = store.selection.peek();
    if (selIds.length) {
      const shapes = store.selectableShapes();
      const selShapes = selIds.map((id) => shapes.find((s) => s.id === id)).filter(Boolean);
      const box = selShapes.length ? unionBoundsOf(selShapes) : null;
      if (box) {
        if (pickRotationHandle(box, point, vp.scale)) { this.#setCursor('grab'); return; }
        const h = pickHandle(box, point, vp.scale);
        if (h) { this.#setCursor(HANDLE_CURSORS[h]); return; }
      }
    }
    const hit = hitTest(store.selectableShapes(), point, 6, vp.scale);
    this.#setCursor(hit ? 'move' : 'default');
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
      case 'curvature-bend': {
        const found = findShape(store.doc.peek(), g.shapeId)?.shape;
        store.pathEditPreview.value = null;
        if (found?.kind === 'path') {
          const points = found.geometry.points.map((pt) => ({ ...pt }));
          const anchor = points[g.index];
          const dx = this.#world(e).x - anchor.x;
          const dy = this.#world(e).y - anchor.y;
          anchor.inHandle = { x: anchor.x - dx * 0.45, y: anchor.y - dy * 0.45 };
          anchor.outHandle = { x: anchor.x + dx * 0.45, y: anchor.y + dy * 0.45 };
          store.commitPathEdit(g.shapeId, points, 'Bend anchor (Curvature)');
        }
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

      case 'anchor-edit': {
        if (g.points) {
          store.commitPathEdit(g.shapeId, g.points, g.handle ? 'Edit Bézier handle' : 'Move path anchor');
        } else {
          store.pathEditPreview.value = null;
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
        const { x: dx, y: dy } = this.#constrainMove(g, p, e.shiftKey);
        this._pendingPreview = null; // drop queued frames; commit is final
        store.endTransformGesture((draft, markChanged) => {
          if (!g.moved || (dx === 0 && dy === 0)) return;
          markChanged();
          for (const id of g.ids) {
            const found = findShapeById(draft, id);
            if (found) store.applyBoxToShape(found.shape, shiftBounds(found.shape, dx, dy));
          }
        });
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
              const found = findShapeById(draft, id);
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
          const picked = store.selectableShapes().filter((shape) => {
            const box = shapeBounds(shape);
            return pointInPolygon({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, g.points);
          }).map((shape) => shape.id);
          store.select(picked, { additive: g.additive });
        }
        this.renderer.render();
        break;
      }
      case 'freehand': {
        this.feedback.hidePath();
        if (g.points.length >= 2) {
          const shape = createPath(g.points, { closed: false }, {
            strokeWidth: g.kind === 'brush' ? 5 : 2,
            fill: null,
          });
          shape.name = g.kind === 'brush' ? 'Brush stroke' : 'Pencil path';
          store.addShape(shape);
        }
        this.renderer.render();
        break;
      }
      case 'create': {
        this.feedback.hideGeometry();
        g.current = this.#constrainDraw(g, g.current, e.shiftKey);
        const b = boxFromCorners(g.start, g.current);
        let shape = null;
        if (b.width >= MIN_CREATE_SIZE && b.height >= MIN_CREATE_SIZE) {
          if (g.kind === 'rect') shape = rectFromDrag(g.start, g.current);
          if (g.kind === 'roundRect') {
            shape = rectFromDrag(g.start, g.current);
            shape.name = 'Rounded Rectangle';
            shape.geometry.rx = Math.min(b.width, b.height) * 0.12;
            shape.geometry.ry = shape.geometry.rx;
          }
          if (g.kind === 'ellipse') shape = createEllipse(b);
          if (g.kind === 'polygon' || g.kind === 'star') {
            const count = g.kind === 'star' ? 5 : 6;
            const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
            const outerX = b.width / 2, outerY = b.height / 2;
            const points = Array.from({ length: count * (g.kind === 'star' ? 2 : 1) }, (_, index) => {
              const angle = -Math.PI / 2 + index * (g.kind === 'star' ? Math.PI / count : Math.PI * 2 / count);
              const inner = g.kind === 'star' && index % 2;
              const factor = inner ? 0.42 : 1;
              return { x: cx + Math.cos(angle) * outerX * factor, y: cy + Math.sin(angle) * outerY * factor };
            });
            shape = createPath(points, { closed: true });
            shape.style.fill = '#4f8ef7';
            shape.name = g.kind === 'star' ? 'Star' : 'Polygon';
          }
          if (g.kind === 'arc') {
            const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
            const points = Array.from({ length: 33 }, (_, index) => {
              const angle = Math.PI * index / 32;
              return { x: cx + Math.cos(angle) * b.width / 2, y: cy - Math.sin(angle) * b.height / 2 };
            });
            shape = createPath(points, { closed: false });
            shape.name = 'Arc';
          }
          if (g.kind === 'spiral') {
            const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
            const points = Array.from({ length: 97 }, (_, index) => {
              const t = index / 96, angle = -Math.PI / 2 + t * Math.PI * 6;
              return { x: cx + Math.cos(angle) * b.width * 0.5 * t, y: cy + Math.sin(angle) * b.height * 0.5 * t };
            });
            shape = createPath(points, { closed: false });
            shape.name = 'Spiral';
          }
        }
        if (g.kind === 'line' && Math.hypot(b.width, b.height) >= MIN_CREATE_SIZE) shape = createLine(g.start, g.current);
        if (g.kind === 'rectGrid' || g.kind === 'polarGrid') {
          const shapes = [];
          if (g.kind === 'rectGrid') {
            const divisions = 4;
            for (let i = 0; i <= divisions; i++) {
              const x = b.x + b.width * i / divisions;
              const y = b.y + b.height * i / divisions;
              shapes.push(createLine({ x, y: b.y }, { x, y: b.y + b.height }));
              shapes.push(createLine({ x: b.x, y }, { x: b.x + b.width, y }));
            }
          } else {
            for (let i = 1; i <= 4; i++) {
              const ellipse = createEllipse({ x: b.x + b.width * (1 - i / 4) / 2, y: b.y + b.height * (1 - i / 4) / 2, width: b.width * i / 4, height: b.height * i / 4 }, { fill: null });
              ellipse.name = 'Polar Grid Ring';
              shapes.push(ellipse);
            }
            const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
            for (let i = 0; i < 12; i++) {
              const angle = i * Math.PI / 12;
              shapes.push(createLine({ x: cx, y: cy }, { x: cx + Math.cos(angle) * b.width / 2, y: cy + Math.sin(angle) * b.height / 2 }));
            }
          }
          shapes.forEach((item) => { item.style.fill = null; item.name = item.name || (g.kind === 'rectGrid' ? 'Grid line' : 'Polar grid line'); });
          store.addShapes(shapes);
          this.renderer.render();
        } else if (shape) {
          store.addShape(shape);
          this.renderer.render();
        }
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
    const factor = wheelZoomFactor(e.deltaY);
    store.zoom(factor, this.#toCanvasPoint(e));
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
      store.deleteSelected();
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
      if (store.nudgeSelected(dx * step, dy * step)) this.renderer.render();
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
        if (store.activeTool.peek() === 'pen') this.#finishPen(true);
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
    // Tool hotkeys.
    if (e.shiftKey && e.key.toLowerCase() === 'e') {
      store.setActiveTool('eraser');
      return;
    }
    if (e.shiftKey && e.key.toLowerCase() === 'm') {
      store.setActiveTool('shapeBuilder');
      this.feedback.clearTransient();
      this.renderer.render();
      return;
    }
    const hotkeys = { v: 'select', a: 'directSelect', r: 'rect', o: 'ellipse', l: 'line', p: 'pen', b: 'brush', n: 'pencil', i: 'eyedropper', t: 'type', h: 'hand', z: 'zoom' };
    const tool = hotkeys[e.key.toLowerCase()];
    if (tool && !mod) {
      store.setActiveTool(tool);
      this.#finishPen();
    }
  }

  #onKeyUp(e) {
    if (e.code === 'Space') {
      this.spaceDown = false;
      if (!this.gesture) this.#setCursor('default');
    }
  }

  /* ---------------------------------------------------------------- */
  /* Pen                                                               */
  /* ---------------------------------------------------------------- */

  #finishPen(commit = false, { closed = false } = {}) {
    this.feedback.hidePath();
    const pts = this.penPoints;
    this.penPoints = [];
    if (pts.length >= 2) {
      const a = pts[pts.length - 1];
      const b = pts[pts.length - 2];
      if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) pts.pop();
    }
    if (commit && pts.length >= (closed ? 3 : 2)) {
      // Clicking the first anchor again closes the path for real, so the
      // result can feed Boolean/Shape Builder operations (Illustrator parity).
      store.addShape(createPath(pts, { closed }));
      this.renderer.render();
    } else if (!commit && pts.length) {
      store.statusText.value = 'Pen path cancelled';
    }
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

function findShapeById(doc, id) {
  return findShape(doc, id);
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

// Re-exported lazily to avoid an import cycle in some bundlers.
import { shapeBounds } from '../core/document.js';
function shapeBoundsLocal(s) { return shapeBounds(s); }

/** Shift a shape's bbox by (dx, dy) and return the resulting world box. */
function shiftBounds(shape, dx, dy) {
  const b = shapeBounds(shape);
  return { x: b.x + dx, y: b.y + dy, width: b.width, height: b.height };
}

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
