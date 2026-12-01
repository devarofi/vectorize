/**
 * Shared transient interaction feedback.
 *
 * This class intentionally contains no document mutations. It translates
 * semantic feedback requests into renderer overlay calls and centralizes
 * cleanup so tools cannot leave stale ghosts, anchors, guides or cursors.
 */
export class InteractionFeedback {
  constructor(renderer, { setCursor = null } = {}) {
    this.renderer = renderer;
    this.setCursorCallback = setCursor;
    this.active = new Set();
  }

  setCursor(cursor) {
    this.setCursorCallback?.(cursor);
    this.renderer.setCursor?.(cursor);
  }

  showGeometry(kind, box, start, end) {
    if (kind === 'line') this.renderer.showLineGhost(start, end);
    else this.renderer.showGhost(box, kind);
    this.active.add('geometry');
  }

  showPath(points, cursor) {
    this.renderer.showPenPreview(points, cursor);
    this.active.add('path');
  }

  showMarquee(box) {
    this.renderer.showMarquee(box);
    this.active.add('marquee');
  }

  showAnchors(points, options) {
    this.renderer.showAnchors?.(points, options);
    this.active.add('anchors');
  }

  showGuides(lines) {
    this.renderer.showGuides?.(lines);
    this.active.add('guides');
  }

  showBrushCursor(point, radius) {
    this.renderer.showBrushCursor?.(point, radius);
    this.active.add('brush');
  }

  hideGeometry() {
    this.renderer.hideGhost();
    this.active.delete('geometry');
  }

  hidePath() {
    this.renderer.hidePenPreview();
    this.active.delete('path');
  }

  hideMarquee() {
    this.renderer.hideMarquee();
    this.active.delete('marquee');
  }

  clearTransient() {
    this.renderer.hideGhost();
    this.renderer.hideMarquee();
    this.renderer.hidePenPreview();
    this.renderer.hideAnchors?.();
    this.renderer.hideGuides?.();
    this.renderer.hideBrushCursor?.();
    this.active.clear();
  }
}
