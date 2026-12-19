/**
 * Viewport transform math: world-space <-> screen-space.
 *
 * The viewport is described by a simple affine map:
 *   screen = world * scale + pan
 *   world  = (screen - pan) / scale
 *
 * `pan` is expressed in CSS pixels of the canvas element, origin at its
 * top-left corner. All functions are pure so they can be unit-tested and
 * reused by both the renderer and the interaction controller.
 */

import { clamp } from '../utils/format.js';

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 64;
const ZOOM_STEP = 1.2; // multiplier per wheel notch

/** @typedef {{ x: number, y: number, scale: number }} Viewport */

/** Create a default viewport centred on the origin. */
export function createViewport({ width = 800, height = 600, margin = 48 } = {}) {
  return { x: margin, y: margin, scale: 1, width, height };
}

/** Fit a world rect into the viewport with padding; returns a new viewport. */
export function fitViewport(viewport, worldRect, padding = 48) {
  const w = Math.max(worldRect.width, 1);
  const h = Math.max(worldRect.height, 1);
  const scale = clamp(
    Math.min(
      (viewport.width - padding * 2) / w,
      (viewport.height - padding * 2) / h
    ),
    MIN_ZOOM,
    MAX_ZOOM
  );
  return {
    ...viewport,
    scale,
    x: (viewport.width - w * scale) / 2 - worldRect.x * scale,
    y: (viewport.height - h * scale) / 2 - worldRect.y * scale,
  };
}

const centre = (viewport) => ({ x: (viewport.width || 0) / 2, y: (viewport.height || 0) / 2 });
function rotateAbout(viewport, p, sign = 1) {
  const c = centre(viewport), a = (sign * viewport.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}
const unrotate = (viewport, p) => rotateAbout(viewport, p, -1);

/** SVG transform for the scene group (rotation is about the viewport centre). */
export function viewTransform(viewport) {
  const base = `translate(${Math.round(viewport.x * 1000) / 1000},${Math.round(viewport.y * 1000) / 1000}) scale(${Math.round(viewport.scale * 1e6) / 1e6})`;
  if (!viewport.rotation) return base;
  const c = centre(viewport);
  return `rotate(${Math.round(viewport.rotation * 1000) / 1000} ${c.x} ${c.y}) ${base}`;
}

/** Rotate the view by `degrees` (absolute when `absolute`), keeping the view centre fixed. Returns a new viewport. */
export function rotateView(viewport, degrees, { absolute = false } = {}) {
  const c = centre(viewport);
  const centreWorld = screenToWorld(viewport, c);
  let next = ((absolute ? degrees : (viewport.rotation || 0) + degrees) % 360 + 360) % 360;
  if (next > 180) next -= 360;
  const rotated = { ...viewport, rotation: Math.abs(next) < 1e-9 ? 0 : next };
  const q = rotated.rotation ? unrotate(rotated, c) : c;
  return { ...rotated, x: q.x - centreWorld.x * rotated.scale, y: q.y - centreWorld.y * rotated.scale };
}

/** Convert a screen point ({x,y} CSS px) to world coordinates. */
export function screenToWorld(viewport, p) {
  if (viewport.rotation) { const q = unrotate(viewport, p); return { x: (q.x - viewport.x) / viewport.scale, y: (q.y - viewport.y) / viewport.scale }; }
  return { x: (p.x - viewport.x) / viewport.scale, y: (p.y - viewport.y) / viewport.scale };
}

/** Convert a world point to screen coordinates. */
export function worldToScreen(viewport, p) {
  if (viewport.rotation) return rotateAbout(viewport, { x: p.x * viewport.scale + viewport.x, y: p.y * viewport.scale + viewport.y });
  return { x: p.x * viewport.scale + viewport.x, y: p.y * viewport.scale + viewport.y };
}

/** Pan the viewport by a screen-space delta. Returns a new viewport. */
export function panBy(viewport, dx, dy) {
  if (viewport.rotation) {
    const a = (-viewport.rotation * Math.PI) / 180, c = Math.cos(a), si = Math.sin(a);
    return { ...viewport, x: viewport.x + dx * c - dy * si, y: viewport.y + dx * si + dy * c };
  }
  return { ...viewport, x: viewport.x + dx, y: viewport.y + dy };
}

/**
 * Zoom around a fixed screen anchor (the mouse position), keeping the world
 * point under the cursor stationary.
 *
 * @param {Viewport} viewport
 * @param {{x:number,y:number}} anchor screen point
 * @param {number} factor multiplicative zoom (e.g. 1.2 or 1/1.2)
 */
export function zoomAt(viewport, anchor, factor) {
  const nextScale = clamp(viewport.scale * factor, MIN_ZOOM, MAX_ZOOM);
  if (viewport.rotation) {
    const world = screenToWorld(viewport, anchor);
    const q = unrotate(viewport, anchor);
    return { ...viewport, scale: nextScale, x: q.x - world.x * nextScale, y: q.y - world.y * nextScale };
  }
  const k = nextScale / viewport.scale;
  return {
    ...viewport,
    scale: nextScale,
    x: anchor.x - (anchor.x - viewport.x) * k,
    y: anchor.y - (anchor.y - viewport.y) * k,
  };
}

/** Wheel-friendly helper: convert a normalized deltaY into a zoom factor. */
export function wheelZoomFactor(deltaY) {
  const notches = clamp(deltaY / 100, -3, 3);
  return ZOOM_STEP ** -notches;
}

/** Round a zoom level for display (percent). */
export function zoomPercent(scale) {
  return Math.round(scale * 100);
}
