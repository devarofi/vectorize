/**
 * Declarative interaction contracts for every toolbar tool.
 *
 * Profiles describe UX feedback and gesture policy; they do not claim that
 * disabled tools are implemented. InteractionController remains the owner
 * of document operations, while InteractionFeedback owns transient visuals.
 */

const profile = (group, gesture, preview, options = {}) => Object.freeze({
  group,
  gesture,
  preview: Object.freeze({
    kind: 'none',
    realtime: false,
    anchors: false,
    handles: false,
    guides: false,
    dimensions: false,
    ...preview,
  }),
  snapping: options.snapping ?? false,
  commit: options.commit || 'immediate',
  cursor: options.cursor || 'crosshair',
  availability: options.availability || 'planned',
});

const active = (group, gesture, preview, options = {}) =>
  profile(group, gesture, preview, { ...options, availability: 'active' });

export const TOOL_PROFILES = Object.freeze({
  // Selection and navigation.
  select: active('selection', 'click-drag', { kind: 'transform', realtime: true, handles: 'bounds+rotation' }, { snapping: true, commit: 'pointerup', cursor: 'default' }),
  directSelect: active('selection', 'click-drag', { kind: 'path-edit', realtime: true, anchors: 'all', handles: 'bezier', guides: true }, { snapping: true, commit: 'pointerup' }),
  groupSelect: profile('selection', 'click', { kind: 'highlight', realtime: false }, { commit: 'immediate' }),
  magicWand: active('selection', 'click', { kind: 'highlight' }, { commit: 'immediate' }),
  lasso: active('selection', 'drag', { kind: 'lasso', realtime: true }, { commit: 'pointerup' }),
  hand: active('navigation', 'drag', { kind: 'viewport', realtime: true }, { commit: 'pointerup', cursor: 'grab' }),
  zoom: active('navigation', 'click-wheel', { kind: 'none' }, { commit: 'immediate', cursor: 'zoom-in' }),

  // Path construction and editing.
  pen: active('path', 'click-drag', { kind: 'path', realtime: true, anchors: 'created' }, { snapping: true, commit: 'enter-or-doubleclick' }),
  curvature: active('path', 'click-drag', { kind: 'path', realtime: true, anchors: 'created', handles: 'bezier' }, { snapping: true, commit: 'pointerup' }),
  pencil: active('path', 'drag', { kind: 'stroke', realtime: true, sample: 'frame' }, { snapping: true, commit: 'pointerup' }),
  brush: active('paint', 'drag', { kind: 'stroke', realtime: true, sample: 'frame', brushCursor: true }, { snapping: true, commit: 'pointerup' }),
  smooth: active('path', 'click', { kind: 'none' }, { commit: 'immediate' }),
  pathEraser: profile('path', 'drag', { kind: 'stroke', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  join: profile('path', 'click', { kind: 'anchor-targets' }, { snapping: true, commit: 'immediate' }),
  anchor: active('path', 'click-drag', { kind: 'path-edit', realtime: true, anchors: 'selected', handles: 'bezier' }, { snapping: true, commit: 'pointerup' }),
  addAnchor: active('path', 'click', { kind: 'anchor-target' }, { snapping: true, commit: 'immediate' }),
  deleteAnchor: active('path', 'click', { kind: 'anchor-target' }, { snapping: true, commit: 'immediate' }),
  convertAnchor: profile('path', 'click-drag', { kind: 'path-edit', realtime: true, anchors: 'selected', handles: 'bezier' }, { snapping: true, commit: 'pointerup' }),

  // Parametric shape creation.
  rect: active('shape', 'drag', { kind: 'geometry', realtime: true, dimensions: true }, { snapping: true, commit: 'pointerup' }),
  roundRect: active('shape', 'drag', { kind: 'geometry', realtime: true, dimensions: true }, { snapping: true, commit: 'pointerup' }),
  ellipse: active('shape', 'drag', { kind: 'geometry', realtime: true, dimensions: true }, { snapping: true, commit: 'pointerup' }),
  polygon: active('shape', 'drag', { kind: 'geometry', realtime: true, dimensions: true }, { snapping: true, commit: 'pointerup' }),
  star: active('shape', 'drag', { kind: 'geometry', realtime: true, dimensions: true }, { snapping: true, commit: 'pointerup' }),
  line: active('shape', 'drag', { kind: 'line', realtime: true, dimensions: true }, { snapping: true, commit: 'pointerup' }),
  arc: active('shape', 'drag', { kind: 'geometry', realtime: true, dimensions: true }, { snapping: true, commit: 'pointerup' }),
  spiral: active('shape', 'drag', { kind: 'geometry', realtime: true, dimensions: true }, { snapping: true, commit: 'pointerup' }),
  rectGrid: active('shape', 'drag', { kind: 'geometry', realtime: true, dimensions: true, guides: true }, { snapping: true, commit: 'pointerup' }),
  polarGrid: active('shape', 'drag', { kind: 'geometry', realtime: true, dimensions: true, guides: true }, { snapping: true, commit: 'pointerup' }),
  flare: profile('shape', 'drag', { kind: 'geometry', realtime: true, dimensions: true, anchors: 'radius-handles' }, { snapping: true, commit: 'pointerup' }),

  // Paint and appearance.
  eyedropper: active('paint', 'click', { kind: 'sample-target' }, { commit: 'immediate' }),
  gradient: profile('paint', 'click-drag', { kind: 'annotator', realtime: true, anchors: 'gradient-stops', handles: 'gradient-midpoints' }, { snapping: true, commit: 'pointerup' }),
  blobBrush: profile('paint', 'drag', { kind: 'stroke', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  mesh: profile('paint', 'click-drag', { kind: 'mesh', realtime: true, anchors: 'mesh-points', handles: 'mesh-handles' }, { commit: 'pointerup' }),
  livePaintBucket: profile('paint', 'click', { kind: 'region-highlight' }, { commit: 'immediate' }),
  livePaintSelection: profile('paint', 'click', { kind: 'region-highlight' }, { commit: 'immediate' }),

  // Transform, deformation and cutting.
  eraser: active('edit', 'click', { kind: 'target-highlight', brushCursor: true }, { commit: 'immediate', cursor: 'crosshair' }),
  scissors: profile('edit', 'click', { kind: 'cut-markers', anchors: 'intersections' }, { snapping: true, commit: 'immediate' }),
  knife: profile('edit', 'drag', { kind: 'cut-path', realtime: true, guides: true }, { snapping: true, commit: 'pointerup' }),
  width: profile('edit', 'click-drag', { kind: 'width-profile', realtime: true, anchors: 'width-points', handles: 'width-handles' }, { snapping: true, commit: 'pointerup' }),
  shapeBuilder: active('edit', 'click-drag', { kind: 'region-highlight', realtime: true }, { commit: 'pointerup' }),
  freeTransform: profile('transform', 'click-drag', { kind: 'transform', realtime: true, handles: 'corners-edges-rotate', guides: true }, { snapping: true, commit: 'pointerup' }),
  rotate: profile('transform', 'click-drag', { kind: 'transform', realtime: true, anchors: 'pivot', guides: true, dimensions: true }, { snapping: true, commit: 'pointerup' }),
  reflect: profile('transform', 'click-drag', { kind: 'axis', realtime: true, anchors: 'pivot', guides: true }, { snapping: true, commit: 'pointerup' }),
  scale: profile('transform', 'click-drag', { kind: 'transform', realtime: true, handles: 'corners', dimensions: true, guides: true }, { snapping: true, commit: 'pointerup' }),
  shear: profile('transform', 'click-drag', { kind: 'transform', realtime: true, handles: 'edges', dimensions: true, guides: true }, { snapping: true, commit: 'pointerup' }),
  reshape: profile('transform', 'click-drag', { kind: 'path-edit', realtime: true, anchors: 'selected', handles: 'bezier' }, { snapping: true, commit: 'pointerup' }),
  warp: profile('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  twirl: profile('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  pucker: profile('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  bloat: profile('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  scallop: profile('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  crystallize: profile('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  wrinkle: profile('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),

  // Document-space and specialized tools.
  type: active('type', 'click', { kind: 'text-caret', realtime: true }, { commit: 'typing' }),
  areaType: profile('type', 'click', { kind: 'text-frame', realtime: true, anchors: 'frame' }, { commit: 'typing' }),
  typeOnPath: profile('type', 'click', { kind: 'path-target' }, { commit: 'typing' }),
  verticalType: profile('type', 'click', { kind: 'text-caret', realtime: true }, { commit: 'typing' }),
  touchType: profile('type', 'click-drag', { kind: 'glyph-transform', realtime: true, handles: 'glyph' }, { commit: 'pointerup' }),
  artboard: profile('document', 'click-drag', { kind: 'artboard', realtime: true, handles: 'corners-edges', dimensions: true, guides: true }, { snapping: true, commit: 'pointerup' }),
  slice: profile('document', 'drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  sliceSelection: profile('document', 'click-drag', { kind: 'transform', realtime: true, handles: 'corners-edges' }, { commit: 'pointerup' }),
  measure: profile('utility', 'click-drag', { kind: 'measurement', realtime: true, dimensions: true, guides: true }, { snapping: true, commit: 'pointerup' }),
  perspectiveGrid: profile('perspective', 'click-drag', { kind: 'perspective-grid', realtime: true, anchors: 'vanishing-points', guides: true }, { snapping: true, commit: 'pointerup' }),
  perspectiveSelection: profile('perspective', 'click-drag', { kind: 'perspective-transform', realtime: true, handles: 'perspective' }, { snapping: true, commit: 'pointerup' }),
  symbolSprayer: profile('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolShifter: profile('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolScruncher: profile('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolSizer: profile('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolSpinner: profile('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolStainer: profile('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolScreener: profile('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolStyler: profile('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  columnGraph: profile('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  stackedColumnGraph: profile('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  barGraph: profile('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  stackedBarGraph: profile('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  lineGraph: profile('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  areaGraph: profile('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  scatterGraph: profile('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  pieGraph: profile('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  radarGraph: profile('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
});

export function getToolProfile(toolId) {
  return TOOL_PROFILES[toolId] || profile('unknown', 'none', { kind: 'none' });
}

export function listToolProfiles({ availability } = {}) {
  return Object.entries(TOOL_PROFILES)
    .filter(([, item]) => !availability || item.availability === availability)
    .map(([id, item]) => ({ id, ...item }));
}
