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
    host.addEventListener('pointerdown', (e) => this.#moveGuide(e), true);
  }

  #moveGuide(event) {
    const node = event.target?.closest?.('.ruler-guide[data-guide-id]');
    if (!node || event.button !== 0 || this.store.lockGuides.peek()) return;
    const id = node.getAttribute('data-guide-id');
    const guide = this.store.documentGuides().find((item) => item.id === id);
    if (!guide) return;
    event.preventDefault(); event.stopPropagation();
    const target = this.host; target.setPointerCapture?.(event.pointerId);
    const rect = this.host.getBoundingClientRect();
    const position = (e) => { const vp = this.store.viewport.peek(); return guide.axis === 'x' ? (e.clientX - rect.left - vp.x) / vp.scale : (e.clientY - rect.top - vp.y) / vp.scale; };
    const move = (e) => { this.store.guidePreview.value = { id, axis: guide.axis, position: position(e) }; this.onChange(); };
    const finish = (e, cancelled) => {
      target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', cancel); target.releasePointerCapture?.(e.pointerId);
      const x = e.clientX - rect.left, y = e.clientY - rect.top, onRuler = guide.axis === 'x' ? x < THICKNESS : y < THICKNESS;
      this.store.guidePreview.value = null;
      if (!cancelled) { if (onRuler) this.store.removeGuide(id); else this.store.moveGuide(id, position(e)); }
      this.onChange();
    };
    const up = (e) => finish(e, false), cancel = (e) => finish(e, true);
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', cancel); move(event);
  }

  #drag(event, axis) {
    if (event.button !== 0 || this.store.lockGuides.peek()) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    const rect = this.host.getBoundingClientRect();
    const position = (e) => {
      const vp = this.store.viewport.peek();
      return axis === 'x' ? (e.clientX - rect.left - vp.x) / vp.scale : (e.clientY - rect.top - vp.y) / vp.scale;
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
    const on = this.store.showRulers.peek();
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
    const zero = this.store.rulerOrigin?.peek?.() ?? { x: 0, y: 0 };
    const origin = axis === 'x' ? vp.x - THICKNESS + zero.x * vp.scale : vp.y - THICKNESS + zero.y * vp.scale;
    const length = axis === 'x' ? width : height;
    const first = Math.floor(-origin / vp.scale / sub) * sub;
    for (let value = first; value * vp.scale + origin <= length; value += sub) {
      const pos = Math.round(value * vp.scale + origin) + 0.5;
      if (pos < 0) continue;
      const major = Math.abs(value / step - Math.round(value / step)) < 1e-6;
      const half = !major && Math.abs(value / (step / 2) - Math.round(value / (step / 2))) < 1e-6;
      const size = major ? THICKNESS : half ? 9 : 5;
      ctx.beginPath();
      if (axis === 'x') { ctx.moveTo(pos, THICKNESS); ctx.lineTo(pos, THICKNESS - size); } else { ctx.moveTo(THICKNESS, pos); ctx.lineTo(THICKNESS - size, pos); }
      ctx.stroke();
      if (major) {
        const offset = axis === 'x' ? zero.x : zero.y;
        const label = String(Math.round((value - offset) * 100) / 100);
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
