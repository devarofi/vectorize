/**
 * Original toolbar pictograms for Vectorize (24×24 grid, 1.6px round strokes).
 * Drawn from simple geometric primitives for this project; they are not copies
 * of any other application's icon artwork.
 */

const nib = '<path d="M12 3l5 8-3 3h-4l-3-3z"/><path d="M12 14v2.5"/><circle cx="12" cy="18.5" r="1.5"/>';
const spiral = '<path d="M12 12a1.5 1.5 0 1 1 3 0a4.5 4.5 0 1 1-9 0a7.5 7.5 0 1 1 15 0"/>';
const arrow = '<path d="M6 3l11 8.5-5 1.2L9.5 18z"/>';
const pointer = '<path d="M6 3l11 8.5-5 1.2L9.5 18z" fill="currentColor" stroke="none"/>';
const typeA = '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>';
const axes = '<path d="M4 4v16h16"/>';

export const TOOL_ICONS = {
  select: pointer,
  directSelect: arrow,
  groupSelect: `${arrow}<path d="M18 3v5M15.500 5.500h5"/>`,
  magicWand: '<path d="M4.500 19.500L15 9"/><path d="M15 3v4M13 5h4M19.500 9v3M18 10.500h3"/>',
  lasso: '<path d="M12 5c-5 0-8 2-8 4.500S7 14 12 14s8-2 8-4.500S17 5 12 5z"/><path d="M9.500 14c-1 2 0 4 2 5"/>',
  pen: nib,
  addAnchor: `${nib.replace('M12 3l5 8-3 3h-4l-3-3z', 'M11 3l4.500 7-2.500 3h-4L6 10z')}<path d="M18 15.500v5M15.500 18h5"/>`,
  deleteAnchor: `${nib.replace('M12 3l5 8-3 3h-4l-3-3z', 'M11 3l4.500 7-2.500 3h-4L6 10z')}<path d="M15.500 18h5"/>`,
  anchor: '<path d="M5 18l7-12 7 12"/><rect x="10.500" y="3.500" width="3" height="3" fill="currentColor"/>',
  convertAnchor: '<path d="M5 18l7-12 7 12"/><path d="M12 6v-3"/>',
  curvature: '<path d="M3.500 18c4-12 13-12 17 0"/><circle cx="12" cy="9" r="1.700" fill="currentColor"/>',
  pencil: '<path d="M5 19l1-4L16 5l3 3L9 18z"/><path d="M14 7l3 3"/>',
  smooth: '<path d="M3 15c3-5 5 5 8 0s5 5 8 0"/><path d="M15 5l3 3-6 6"/>',
  pathEraser: '<path d="M3 15c3-5 5-4 7-1M14 14c2 3 5 1 7-4"/><path d="M11 8l2 10"/>',
  join: '<path d="M4 19l6-7M20 5l-6 7"/><circle cx="12" cy="12" r="1.700" fill="currentColor"/>',
  type: typeA,
  areaType: '<rect x="3" y="3" width="18" height="18" rx="1" stroke-dasharray="2 2"/><path d="M8 9V7.500h8V9M12 7.500V17M10 17h4"/>',
  typeOnPath: '<path d="M3 20c5-1 8-6 18-13"/><path d="M9 12V9.500h6V12M12 9.500v6"/>',
  verticalType: '<path d="M5 5h8M9 5v14M18 5v12M16 15l2 3 2-3"/>',
  touchType: `<path d="M5 6V4h12v2M11 4v12M8 16h6"/><rect x="15" y="13" width="6" height="6" stroke-dasharray="1.500 1.500"/>`,
  line: '<path d="M5 19L19 5"/>',
  arc: '<path d="M5 19c0-8 6-14 14-14"/>',
  spiral,
  rectGrid: '<rect x="4" y="4" width="16" height="16"/><path d="M4 9.300h16M4 14.700h16M9.300 4v16M14.700 4v16"/>',
  polarGrid: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 4v16M4 12h16"/>',
  rect: '<rect x="4" y="6" width="16" height="12"/>',
  roundRect: '<rect x="4" y="6" width="16" height="12" rx="4"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8" ry="6"/>',
  polygon: '<path d="M12 4l7 5-3 9H8L5 9z"/>',
  star: '<path d="M12 3.500l2.600 5.500 6 .8-4.400 4.200 1.100 6L12 17l-5.300 3 1.100-6L3.400 9.800l6-.8z"/>',
  flare: '<circle cx="12" cy="12" r="2.500"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.500 2.500M15.500 15.500L18 18M18 6l-2.500 2.500M8.500 15.500L6 18"/>',
  brush: '<path d="M19 4c1 3-3 8-7 11"/><path d="M12 15c-1 1.500 0 3.500-2.500 4.500S4 19 4 19s1-1.500 1-3.500C5 14 8 13 9 12z"/>',
  blobBrush: '<path d="M6 15c-2 1-2.500 4 0 5s4-1 5-3c1-2 3-3 6-6l-3-3c-3 3-6 5-8 7z"/><path d="M15 6l3 3"/>',
  eraser: '<path d="M4 15l8-9 8 8-5 5H9z"/><path d="M9 11l6 6M9 20h11"/>',
  scissors: '<circle cx="7" cy="17" r="2.500"/><circle cx="17" cy="17" r="2.500"/><path d="M8.500 15l9-11M15.500 15L6.500 4"/>',
  knife: '<path d="M5 19l10-14 4 3-9 12z"/><path d="M5 19l-1 2"/>',
  rotate: '<path d="M18 8a7 7 0 1 0 1 6"/><path d="M18 3v5h-5"/>',
  reflect: '<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M9 7L4 17h5zM15 7l5 10h-5z"/>',
  scale: '<rect x="4" y="12" width="8" height="8"/><path d="M14 4h6v6M20 4l-8 8"/>',
  shear: '<path d="M8 6h12l-4 12H4z"/>',
  reshape: '<path d="M4 16c3-8 13-8 16 0"/><rect x="2.500" y="14.500" width="3" height="3" fill="currentColor"/><rect x="18.500" y="14.500" width="3" height="3" fill="currentColor"/><rect x="10.500" y="7" width="3" height="3" fill="currentColor"/>',
  width: '<path d="M3 12c4-6 14-6 18 0-4 6-14 6-18 0z"/><path d="M12 3v18" stroke-dasharray="2 2"/>',
  warp: '<path d="M4 8c4-4 5 4 8 0s5 4 8 0M4 16c4-4 5 4 8 0s5 4 8 0"/>',
  twirl: `${spiral}<path d="M19 4l1 3-3 1"/>`,
  pucker: '<path d="M3 12c5 0 7-4 9-9 2 5 4 9 9 9-5 0-7 4-9 9-2-5-4-9-9-9z"/>',
  bloat: '<circle cx="12" cy="12" r="4"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.500 5.500l2 2M16.500 16.500l2 2M18.500 5.500l-2 2M7.500 16.500l-2 2"/>',
  scallop: '<path d="M4 17a3 3 0 0 1 3-5 3 3 0 0 1 5-3 3 3 0 0 1 5 3 3 3 0 0 1 3 5z"/>',
  crystallize: '<path d="M12 3l4 6-4 12-4-12zM8 9h8"/>',
  wrinkle: '<path d="M4 8l3 2 3-3 3 4 3-3 4 2M4 16l3 2 3-3 3 4 3-3 4 2"/>',
  freeTransform: '<rect x="7" y="7" width="10" height="10" stroke-dasharray="2 2"/><rect x="3.500" y="3.500" width="4" height="4" fill="currentColor"/><rect x="16.500" y="16.500" width="4" height="4" fill="currentColor"/>',
  puppet: '<circle cx="12" cy="8" r="3.500"/><path d="M12 11.500V21M8 21h8"/>',
  envelopeMesh: '<path d="M4 7c5-3 11 3 16 0v10c-5 3-11-3-16 0z"/><path d="M4 12c5-3 11 3 16 0M12 5.500v12"/>',
  shapeBuilder: '<circle cx="9.500" cy="12" r="5.500"/><circle cx="14.500" cy="12" r="5.500"/>',
  livePaintBucket: '<path d="M5 12l7-7 7 7-6 6z"/><path d="M20 15c1 2 1 4 0 4s-1-2 0-4z"/>',
  livePaintSelection: `${arrow}<rect x="14" y="15" width="6" height="5"/>`,
  perspectiveGrid: '<path d="M4 20L10 5h4l6 15zM7 14h10M5.500 17h13M12 5v15"/>',
  perspectiveSelection: `<path d="M3 20l5-10h8l5 10z" stroke-dasharray="2 2"/>${arrow.replace('M6 3', 'M9 3')}`,
  mesh: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 12c5-3 11 3 16 0M12 4c-3 5 3 11 0 16"/>',
  gradient: '<rect x="4" y="6" width="16" height="12"/><path d="M7 6v12M10 6v12M13 6v12M16 6v12" opacity=".6"/>',
  eyedropper: '<path d="M16 4l4 4-3 3-4-4zM13 7l-8 8v4h4l8-8"/>',
  measure: '<path d="M4 18L18 4l2 2L6 20z"/><path d="M8 14l2 2M11 11l2 2M14 8l2 2"/>',
  symbolSprayer: '<rect x="8" y="9" width="8" height="12" rx="1"/><path d="M10 9V6h4v3M18 5l2-1M18 8h3M18 11l2 1"/>',
  symbolShifter: '<circle cx="8" cy="12" r="3"/><path d="M13 12h7M17 8l4 4-4 4"/>',
  symbolScruncher: '<circle cx="5.500" cy="12" r="2"/><circle cx="18.500" cy="12" r="2"/><path d="M9 12h2M13 12h2"/><path d="M12 6v3M12 15v3"/>',
  symbolSizer: '<circle cx="9" cy="14" r="3"/><circle cx="16" cy="9" r="5"/>',
  symbolSpinner: '<circle cx="12" cy="12" r="3"/><path d="M19 8a8 8 0 0 0-14 0M5 16a8 8 0 0 0 14 0"/>',
  symbolStainer: '<circle cx="12" cy="12" r="7"/><path d="M12 5a7 7 0 0 1 0 14z" fill="currentColor"/>',
  symbolScreener: '<circle cx="12" cy="12" r="7" stroke-dasharray="2 2"/>',
  symbolStyler: '<circle cx="12" cy="12" r="5"/><path d="M12 2v3M19 12h3M12 19v3M2 12h3"/>',
  columnGraph: `${axes}<rect x="7" y="11" width="3" height="9"/><rect x="12" y="7" width="3" height="13"/><rect x="17" y="14" width="2" height="6"/>`,
  stackedColumnGraph: `${axes}<rect x="7" y="9" width="4" height="11"/><path d="M7 14h4"/><rect x="13" y="5" width="4" height="15"/><path d="M13 12h4"/>`,
  barGraph: `${axes}<rect x="5" y="6" width="9" height="3"/><rect x="5" y="11" width="13" height="3"/><rect x="5" y="16" width="6" height="3"/>`,
  stackedBarGraph: `${axes}<rect x="5" y="6" width="12" height="4"/><path d="M11 6v4"/><rect x="5" y="13" width="9" height="4"/><path d="M9 13v4"/>`,
  lineGraph: `${axes}<path d="M7 15l4-5 3 3 5-7"/>`,
  areaGraph: `${axes}<path d="M7 16l4-6 3 3 5-6v10z"/>`,
  scatterGraph: `${axes}<circle cx="8" cy="15" r="1" fill="currentColor"/><circle cx="12" cy="10" r="1" fill="currentColor"/><circle cx="15" cy="14" r="1" fill="currentColor"/><circle cx="18" cy="7" r="1" fill="currentColor"/>`,
  pieGraph: '<circle cx="12" cy="12" r="8"/><path d="M12 12V4M12 12l6 6"/>',
  radarGraph: '<path d="M12 4l7 5-3 9H8L5 9z"/><path d="M12 12V4M12 12l7-3M12 12l-4 6M12 12l4 6M12 12L5 9"/>',
  artboard: '<rect x="6" y="6" width="12" height="12"/><path d="M6 3v3M3 6h3M18 21v-3M21 18h-3"/>',
  slice: '<rect x="4" y="4" width="16" height="16"/><path d="M4 12h16M12 4v16"/><path d="M2 20l5-5" />',
  sliceSelection: `<rect x="4" y="4" width="14" height="14" stroke-dasharray="2 2"/>${arrow.replace('M6 3', 'M9 7')}`,
  hand: '<path d="M8 12V6.500a1.500 1.500 0 0 1 3 0V11V5a1.500 1.500 0 0 1 3 0v6V6.500a1.500 1.500 0 0 1 3 0V15c0 4-2 6-5 6s-4-1-6-4l-2-3a1.500 1.500 0 0 1 2.500-1.500z"/>',
  zoom: '<circle cx="10" cy="10" r="6"/><path d="M15 15l5 5M10 7v6M7 10h6"/>',
};

/** Inline SVG for a tool, or an empty string when the tool has no pictogram. */
export function toolIconHtml(toolId, size = 20) {
  const body = TOOL_ICONS[toolId];
  if (!body) return '';
  return `<svg class="tool-icon" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}
