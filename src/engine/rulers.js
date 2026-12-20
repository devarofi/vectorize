import { screenToWorld } from '../core/viewport.js';
import { rulerStep } from '../core/guides.js';

const THICKNESS = 18;

/**
 * Document rulers drawn on two canvases over the artboard viewport. Dragging out
 * of a ruler creates a guide (Illustrator behaviour); dropping it back on the
 * ruler discards it.
 */
export class Rulers {
  constructor(host, store, onChange) {
    this.host = host;
    this.store = store;
    this.onChange = onChange;
    this.h = Object.assign(document.createElement('canvas'), { className: 'ruler ruler-h', title: 'Drag down to create a horizontal guide' });
    this.v = Object.assign(document.createElement('canvas'), { className: 'ruler ruler-v', title: 'Drag right to create a vertical guide' });
    this.corner = Object.assign(document.createElement('div'), { className: 'ruler-corner' });
    for (const node of [this.h, this.v, this.corner]) { node.hidden = true; host.append(node); }
    this.h.addEventListener('pointerdown', (e) => this.#drag(e, 'y'));
    this.v.addEventListener('pointerdown', (e) => this.#drag(e, 'x'));
    this.corner.title = 'Drag to set the ruler origin; double-click to reset';
    this.corner.addEventListener('dblclick', () => { this.store.resetRulerOrigin(); this.onChange(); });
    this.corner.addEventListener('pointerdown', (event) => this.#dragOrigin(event));
  }

  #dragOrigin(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    const rect = this.host.getBoundingClientRect();
    const up = (e) => {
      target.removeEventListener('pointerup', up);
      target.releasePointerCapture?.(e.pointerId);
      if (e.clientX - rect.left > THICKNESS && e.clientY - rect.top > THICKNESS) {
        const w = screenToWorld(this.store.viewport.peek(), { x: e.clientX - rect.left, y: e.clientY - rect.top });
        this.store.setRulerOrigin(Math.round(w.x * 100) / 100, Math.round(w.y * 100) / 100);
      }
      this.onChange();
    };
    target.addEventListener('pointerup', up);
  }

  #drag(event, axis) {
    if (event.button !== 0 || this.store.lockGuides.peek()) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    const rect = this.host.getBoundingClientRect();
    const position = (e) => {
      const vp = this.store.viewport.peek();
      const w = screenToWorld(vp, { x: e.clientX - rect.left, y: e.clientY - rect.top });
      return axis === 'x' ? w.x : w.y;
    };
    const move = (e) => { this.store.guidePreview.value = { id: null, axis, position: position(e) }; this.onChange(); };
    const up = (e) => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.releasePointerCapture?.(e.pointerId);
      const inside = axis === 'x' ? e.clientX - rect.left > THICKNESS : e.clientY - rect.top > THICKNESS;
      this.store.guidePreview.value = null;
      if (inside) this.store.addGuide(axis, position(e));
      this.onChange();
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    move(event);
  }

  draw() {
    const on = this.store.showRulers.peek() && !this.store.viewport.peek().rotation;
    for (const node of [this.h, this.v, this.corner]) node.hidden = !on;
    if (!on) return;
    const vp = this.store.viewport.peek();
    const rect = this.host.getBoundingClientRect();
    this.#paint(this.h, rect.width - THICKNESS, THICKNESS, 'x', vp);
    this.#paint(this.v, THICKNESS, rect.height - THICKNESS, 'y', vp);
  }

  #paint(canvas, w, h, axis, vp) {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(w)), height = Math.max(1, Math.round(h));
    if (canvas.width !== width * ratio || canvas.height !== height * ratio) { canvas.width = width * ratio; canvas.height = height * ratio; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#3a3a3a'; ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#8a8a8a'; ctx.fillStyle = '#cfcfcf'; ctx.font = '9px system-ui, sans-serif'; ctx.lineWidth = 1;
    const step = rulerStep(vp.scale), sub = step / 10;
    const origin = axis === 'x' ? vp.x - THICKNESS : vp.y - THICKNESS;
    const length = axis === 'x' ? width : height;
    const zero = this.store.getRulerOrigin();
    const off = axis === 'x' ? zero.x : zero.y;
    const first = Math.floor((-origin / vp.scale - off) / sub) * sub;
    for (let value = first; (value + off) * vp.scale + origin <= length; value += sub) {
      const pos = Math.round((value + off) * vp.scale + origin) + 0.5;
      if (pos < 0) continue;
      const major = Math.abs(value / step - Math.round(value / step)) < 1e-6;
      const half = !major && Math.abs(value / (step / 2) - Math.round(value / (step / 2))) < 1e-6;
      const size = major ? THICKNESS : half ? 9 : 5;
      ctx.beginPath();
      if (axis === 'x') { ctx.moveTo(pos, THICKNESS); ctx.lineTo(pos, THICKNESS - size); } else { ctx.moveTo(THICKNESS, pos); ctx.lineTo(THICKNESS - size, pos); }
      ctx.stroke();
      if (major) {
        const label = String(Math.round(value * 100) / 100);
        if (axis === 'x') ctx.fillText(label, pos + 3, 9);
        else { ctx.save(); ctx.translate(9, pos - 3); ctx.rotate(-Math.PI / 2); ctx.fillText(label, 0, 0); ctx.restore(); }
      }
    }
    ctx.strokeStyle = '#1f1f1f';
    ctx.beginPath();
    if (axis === 'x') { ctx.moveTo(0, THICKNESS - 0.5); ctx.lineTo(width, THICKNESS - 0.5); } else { ctx.moveTo(THICKNESS - 0.5, 0); ctx.lineTo(THICKNESS - 0.5, height); }
    ctx.stroke();
  }
}
