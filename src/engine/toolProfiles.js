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
  groupSelect: active('selection', 'click', { kind: 'highlight', realtime: false }, { commit: 'immediate' }),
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
  pathEraser: active('path', 'drag', { kind: 'stroke', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  join: active('path', 'click', { kind: 'anchor-targets' }, { snapping: true, commit: 'immediate' }),
  anchor: active('path', 'click-drag', { kind: 'path-edit', realtime: true, anchors: 'selected', handles: 'bezier' }, { snapping: true, commit: 'pointerup' }),
  addAnchor: active('path', 'click', { kind: 'anchor-target' }, { snapping: true, commit: 'immediate' }),
  deleteAnchor: active('path', 'click', { kind: 'anchor-target' }, { snapping: true, commit: 'immediate' }),
  convertAnchor: active('path', 'click-drag', { kind: 'path-edit', realtime: true, anchors: 'selected', handles: 'bezier' }, { snapping: true, commit: 'pointerup' }),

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
  flare: active('shape', 'drag', { kind: 'geometry', realtime: true, dimensions: true, anchors: 'radius-handles' }, { snapping: true, commit: 'pointerup' }),

  // Paint and appearance.
  eyedropper: active('paint', 'click', { kind: 'sample-target' }, { commit: 'immediate' }),
  gradient: active('paint', 'click-drag', { kind: 'annotator', realtime: true, anchors: 'gradient-stops', handles: 'gradient-midpoints' }, { snapping: true, commit: 'pointerup' }),
  blobBrush: active('paint', 'drag', { kind: 'stroke', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  mesh: active('paint', 'click-drag', { kind: 'mesh', realtime: true, anchors: 'mesh-points', handles: 'mesh-handles' }, { commit: 'pointerup' }),
  livePaintBucket: active('paint', 'click', { kind: 'region-highlight' }, { commit: 'immediate' }),
  livePaintSelection: active('paint', 'click', { kind: 'region-highlight' }, { commit: 'immediate' }),

  // Transform, deformation and cutting.
  eraser: active('edit', 'click', { kind: 'target-highlight', brushCursor: true }, { commit: 'immediate', cursor: 'crosshair' }),
  scissors: active('edit', 'click', { kind: 'cut-markers', anchors: 'intersections' }, { snapping: true, commit: 'immediate' }),
  knife: active('edit', 'drag', { kind: 'cut-path', realtime: true, guides: true }, { snapping: true, commit: 'pointerup' }),
  width: active('edit', 'click-drag', { kind: 'width-profile', realtime: true, anchors: 'width-points', handles: 'width-handles' }, { snapping: true, commit: 'pointerup' }),
  shapeBuilder: active('edit', 'click-drag', { kind: 'region-highlight', realtime: true }, { commit: 'pointerup' }),
  freeTransform: active('transform', 'click-drag', { kind: 'transform', realtime: true, handles: 'corners-edges-rotate', guides: true }, { snapping: true, commit: 'pointerup' }),
  rotate: active('transform', 'click-drag', { kind: 'transform', realtime: true, anchors: 'pivot', guides: true, dimensions: true }, { snapping: true, commit: 'pointerup' }),
  reflect: active('transform', 'click-drag', { kind: 'axis', realtime: true, anchors: 'pivot', guides: true }, { snapping: true, commit: 'pointerup' }),
  scale: active('transform', 'click-drag', { kind: 'transform', realtime: true, handles: 'corners', dimensions: true, guides: true }, { snapping: true, commit: 'pointerup' }),
  shear: active('transform', 'click-drag', { kind: 'transform', realtime: true, handles: 'edges', dimensions: true, guides: true }, { snapping: true, commit: 'pointerup' }),
  reshape: active('transform', 'click-drag', { kind: 'path-edit', realtime: true, anchors: 'selected', handles: 'bezier' }, { snapping: true, commit: 'pointerup' }),
  warp: active('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  twirl: active('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  pucker: active('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  bloat: active('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  scallop: active('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  crystallize: active('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  envelopeMesh: active('deform', 'click-drag', { kind: 'deform', realtime: true, handles: 'anchors' }, { commit: 'pointerup' }),
  puppet: active('deform', 'click-drag', { kind: 'deform', realtime: true, handles: 'anchors' }, { commit: 'pointerup' }),
  wrinkle: active('deform', 'drag', { kind: 'deform', realtime: true, brushCursor: true }, { commit: 'pointerup' }),

  // Document-space and specialized tools.
  type: active('type', 'click', { kind: 'text-caret', realtime: true }, { commit: 'typing' }),
  areaType: active('type', 'click', { kind: 'text-frame', realtime: true, anchors: 'frame' }, { commit: 'typing' }),
  typeOnPath: active('type', 'click', { kind: 'path-target' }, { commit: 'typing' }),
  verticalType: active('type', 'click', { kind: 'text-caret', realtime: true }, { commit: 'typing' }),
  touchType: active('type', 'click-drag', { kind: 'glyph-transform', realtime: true, handles: 'glyph' }, { commit: 'pointerup' }),
  artboard: active('document', 'click-drag', { kind: 'artboard', realtime: true, handles: 'corners-edges', dimensions: true, guides: true }, { snapping: true, commit: 'pointerup' }),
  slice: active('document', 'drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  sliceSelection: active('document', 'click-drag', { kind: 'transform', realtime: true, handles: 'corners-edges' }, { commit: 'pointerup' }),
  measure: active('utility', 'click-drag', { kind: 'measurement', realtime: true, dimensions: true, guides: true }, { snapping: true, commit: 'pointerup' }),
  perspectiveGrid: active('perspective', 'click-drag', { kind: 'perspective-grid', realtime: true, anchors: 'vanishing-points', guides: true }, { snapping: true, commit: 'pointerup' }),
  perspectiveSelection: active('perspective', 'click-drag', { kind: 'perspective-transform', realtime: true, handles: 'perspective' }, { snapping: true, commit: 'pointerup' }),
  symbolSprayer: active('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolShifter: active('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolScruncher: active('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolSizer: active('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolSpinner: active('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolStainer: active('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolScreener: active('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  symbolStyler: active('symbol', 'drag', { kind: 'brush', realtime: true, brushCursor: true }, { commit: 'pointerup' }),
  columnGraph: active('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  stackedColumnGraph: active('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  barGraph: active('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  stackedBarGraph: active('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  lineGraph: active('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  areaGraph: active('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  scatterGraph: active('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  pieGraph: active('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
  radarGraph: active('graph', 'click-drag', { kind: 'geometry', realtime: true, dimensions: true }, { commit: 'pointerup' }),
});

export function getToolProfile(toolId) {
  return TOOL_PROFILES[toolId] || profile('unknown', 'none', { kind: 'none' });
}

export function listToolProfiles({ availability } = {}) {
  return Object.entries(TOOL_PROFILES)
    .filter(([, item]) => !availability || item.availability === availability)
    .map(([id, item]) => ({ id, ...item }));
}
