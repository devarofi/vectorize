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

  showGeometry(kind, box, start, end, toolProfile = null) {
    if (toolProfile && !toolProfile.preview.realtime) return false;
    if (kind === 'line') this.renderer.showLineGhost(start, end);
    else this.renderer.showGhost(box, kind);
    this.active.add('geometry');
    if (toolProfile?.preview.dimensions) this.showDimensions(box, null, toolProfile);
    return true;
  }

  showPath(points, cursor, toolProfile = null, anchors = null) {
    if (toolProfile && !toolProfile.preview.realtime) return false;
    this.renderer.showPenPreview(points, cursor, {
      showAnchors: toolProfile ? Boolean(toolProfile.preview.anchors) : true,
      showCursor: toolProfile ? Boolean(toolProfile.preview.anchors) : true,
      anchors,
    });
    this.active.add('path');
    return true;
  }

  showMarquee(box, toolProfile = null) {
    if (toolProfile && !toolProfile.preview.realtime) return false;
    this.renderer.showMarquee(box);
    this.active.add('marquee');
    return true;
  }

  showAnchors(points, options, toolProfile = null) {
    if (toolProfile && !toolProfile.preview.anchors) return false;
    this.renderer.showAnchors?.(points, options);
    this.active.add('anchors');
    return true;
  }

  showGuides(lines, toolProfile = null) {
    if (toolProfile && !toolProfile.preview.guides) return false;
    this.renderer.showGuides?.(lines);
    this.active.add('guides');
    return true;
  }

  showDimensions(box, label = null, toolProfile = null) {
    if (toolProfile && !toolProfile.preview.dimensions) return false;
    this.renderer.showDimensions?.(box, label);
    this.active.add('dimensions');
    return true;
  }

  showBrushCursor(point, radius, toolProfile = null) {
    if (toolProfile && !toolProfile.preview.brushCursor) return false;
    this.renderer.showBrushCursor?.(point, radius);
    this.active.add('brush');
    return true;
  }

  showRegions(faces, { activeKeys = null, hoveredKey = null, toolProfile = null } = {}) {
    if (toolProfile && !toolProfile.preview.realtime) return false;
    this.renderer.showRegions?.(faces, { activeKeys, hoveredKey });
    this.active.add('regions');
    return true;
  }

  hideRegions() {
    this.renderer.hideRegions?.();
    this.active.delete('regions');
  }

  hideGeometry() {
    this.renderer.hideGhost();
    this.renderer.hideDimensions?.();
    this.active.delete('geometry');
    this.active.delete('dimensions');
  }

  hidePath() {
    this.renderer.hidePenPreview();
    this.active.delete('path');
  }

  hideMarquee() {
    this.renderer.hideMarquee();
    this.active.delete('marquee');
  }

  hideBrushCursor() {
    this.renderer.hideBrushCursor?.();
    this.active.delete('brush');
  }

  clearTransient() {
    this.renderer.hideGhost();
    this.renderer.hideMarquee();
    this.renderer.hidePenPreview();
    this.renderer.hideAnchors?.();
    this.renderer.hideGuides?.();
    this.renderer.hideBrushCursor?.();
    this.renderer.hideDimensions?.();
    this.renderer.hideRegions?.();
    this.renderer.showHover?.(null);
    this.active.clear();
  }
}
