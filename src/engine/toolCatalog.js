/**
 * Declarative inventory of every Illustrator-style toolbar tool.
 *
 * The compact rail renders one "current tool" button per family plus an
 * accessible flyout that lists the remaining tools. A tool marked 'planned'
 * would appear there as a disabled entry; every tool is currently ready.
 */

/**
 * @typedef {Object} ToolDefinition
 * @property {string} id          Stable tool id (matches data-tool / store.activeTool).
 * @property {string} label       Accessible name (matches aria-label).
 * @property {string} glyph       Rail/menu glyph.
 * @property {string} shortcut    Display shortcut (may be '').
 * @property {'ready'|'planned'} status
 */

/** @type {ToolDefinition[]} */
const tool = (id, label, glyph, shortcut = '', status = 'ready') => ({ id, label, glyph, shortcut, status });

const legacyFamilies = [
  {
    id: 'selection',
    label: 'Selection',
    tools: [
      tool('select', 'Selection Tool', '↖', 'V'),
      tool('directSelect', 'Direct Selection Tool', '⌖', 'A'),
      tool('groupSelect', 'Group Selection Tool', '▱', ''),
      tool('magicWand', 'Magic Wand Tool', '✳', 'Y'),
      tool('lasso', 'Lasso Tool', '⌁', 'Q'),
    ],
  },
  {
    id: 'path',
    label: 'Path',
    tools: [
      tool('pen', 'Pen Tool', '✒', 'P'),
      tool('curvature', 'Curvature Tool', '⌁', 'Shift+~'),
      tool('pencil', 'Pencil Tool', '✎', 'N'),
      tool('smooth', 'Smooth Tool', '〰'),
      tool('pathEraser', 'Path Eraser Tool', '⌫', ''),
      tool('join', 'Join Tool', '⊣', ''),
      tool('anchor', 'Anchor Point Tool', '⌃', 'Shift+C'),
      tool('addAnchor', 'Add Anchor Point Tool', '+', '='),
      tool('deleteAnchor', 'Delete Anchor Point Tool', '−', '-'),
      tool('convertAnchor', 'Convert Anchor Point Tool', '⌜', ''),
    ],
  },
  {
    id: 'type',
    label: 'Type',
    tools: [
      tool('type', 'Type Tool', 'T', 'T'),
      tool('areaType', 'Area Type Tool', '▤', ''),
      tool('typeOnPath', 'Type on a Path Tool', 'T↝', ''),
      tool('verticalType', 'Vertical Type Tool', 'T↕', ''),
      tool('touchType', 'Touch Type Tool', 'T✥', 'Shift+T'),
    ],
  },
  {
    id: 'shape',
    label: 'Shape',
    tools: [
      tool('rect', 'Rectangle Tool', '▭', 'M'),
      tool('roundRect', 'Rounded Rectangle Tool', '▢'),
      tool('ellipse', 'Ellipse Tool', '◯', 'L'),
      tool('polygon', 'Polygon Tool', '⬡'),
      tool('star', 'Star Tool', '☆'),
      tool('line', 'Line Segment Tool', '／', '\\'),
      tool('arc', 'Arc Tool', '⌒'),
      tool('spiral', 'Spiral Tool', '◎'),
      tool('rectGrid', 'Rectangular Grid Tool', '▦'),
      tool('polarGrid', 'Polar Grid Tool', '▧'),
      tool('flare', 'Flare Tool', '☼', ''),
    ],
  },
  {
    id: 'paint',
    label: 'Paint',
    tools: [
      tool('brush', 'Paintbrush Tool', '🖉', 'B'),
      tool('blobBrush', 'Blob Brush Tool', '◩', 'Shift+B'),
      tool('mesh', 'Mesh Tool', '▨', 'U'),
      tool('gradient', 'Gradient Tool', '◒', 'G'),
      tool('eyedropper', 'Eyedropper Tool', '⌾', 'I'),
      tool('livePaintBucket', 'Live Paint Bucket Tool', '▣', 'K'),
      tool('livePaintSelection', 'Live Paint Selection Tool', '▧', 'Shift+L'),
    ],
  },
  {
    id: 'transform',
    label: 'Transform',
    tools: [
      tool('eraser', 'Eraser Tool', '⌧', 'Shift+E'),
      tool('scissors', 'Scissors Tool', '✂', 'C'),
      tool('knife', 'Knife Tool', '◢', ''),
      tool('width', 'Width Tool', '↔', 'Shift+W'),
      tool('shapeBuilder', 'Shape Builder Tool', '⬡', 'Shift+M'),
      tool('freeTransform', 'Free Transform Tool', '⤢', 'E'),
      tool('rotate', 'Rotate Tool', '⟳', 'R'),
      tool('reflect', 'Reflect Tool', '⇱', 'O'),
      tool('scale', 'Scale Tool', '⤡', 'S'),
      tool('shear', 'Shear Tool', '⤧', ''),
      tool('reshape', 'Reshape Tool', '⌁', ''),
      tool('warp', 'Warp Tool', '〰', 'Shift+R'),
      tool('twirl', 'Twirl Tool', '↝', ''),
      tool('pucker', 'Pucker Tool', '⊙', ''),
      tool('bloat', 'Bloat Tool', '⊚', ''),
      tool('scallop', 'Scallop Tool', '✺', ''),
      tool('crystallize', 'Crystallize Tool', '✣', ''),
      tool('wrinkle', 'Wrinkle Tool', '≋', ''),
      tool('puppet', 'Puppet Warp Tool', '⚲', ''),
      tool('envelopeMesh', 'Envelope Mesh Tool', '▦', ''),
    ],
  },
  {
    id: 'symbolGraph',
    label: 'Symbol and graph',
    tools: [
      tool('symbolSprayer', 'Symbol Sprayer Tool', '✺', 'Shift+S'),
      tool('symbolShifter', 'Symbol Shifter Tool', '⇢', ''),
      tool('symbolScruncher', 'Symbol Scruncher Tool', '≋', ''),
      tool('symbolSizer', 'Symbol Sizer Tool', '⊕', ''),
      tool('symbolSpinner', 'Symbol Spinner Tool', '⟳', ''),
      tool('symbolStainer', 'Symbol Stainer Tool', '◒', ''),
      tool('symbolScreener', 'Symbol Screener Tool', '◐', ''),
      tool('symbolStyler', 'Symbol Styler Tool', '✧', ''),
      tool('columnGraph', 'Column Graph Tool', '▥', 'J'),
      tool('stackedColumnGraph', 'Stacked Column Graph Tool', '▤', ''),
      tool('barGraph', 'Bar Graph Tool', '▤', ''),
      tool('stackedBarGraph', 'Stacked Bar Graph Tool', '▥', ''),
      tool('lineGraph', 'Line Graph Tool', '⌁', ''),
      tool('areaGraph', 'Area Graph Tool', '▧', ''),
      tool('scatterGraph', 'Scatter Graph Tool', '⁙', ''),
      tool('pieGraph', 'Pie Graph Tool', '◔', ''),
      tool('radarGraph', 'Radar Graph Tool', '◎', ''),
      tool('artboard', 'Artboard Tool', '⌖', 'Shift+O'),
    ],
  },
  {
    id: 'navigation',
    label: 'Navigation',
    tools: [
      tool('hand', 'Hand Tool', '✋\uFE0E', 'H'),
      tool('zoom', 'Zoom Tool', '⌕', 'Z'),
      tool('slice', 'Slice Tool', '▤', 'Shift+K'),
      tool('sliceSelection', 'Slice Selection Tool', '▥', ''),
      tool('measure', 'Measure Tool', '⊹', ''),
      tool('perspectiveGrid', 'Perspective Grid Tool', '▦', 'Shift+P'),
      tool('perspectiveSelection', 'Perspective Selection Tool', '⌖', 'Shift+V'),
    ],
  },
];

const flatTools = new Map(legacyFamilies.flatMap((family) => family.tools.map((entry) => [entry.id, entry])));

/**
 * Toolbar slots in the same top-to-bottom order as Illustrator's Advanced toolbar.
 * Each slot is one rail button; the other tools of the slot live in its flyout.
 * [slotId, label, toolIds]
 */
const LAYOUT = [
  ['selection', 'Selection', ['select']],
  ['directSelection', 'Direct Selection', ['directSelect', 'groupSelect']],
  ['magicWand', 'Magic Wand', ['magicWand']],
  ['lasso', 'Lasso', ['lasso']],
  ['pen', 'Pen', ['pen', 'addAnchor', 'deleteAnchor', 'anchor', 'convertAnchor']],
  ['curvature', 'Curvature', ['curvature']],
  ['type', 'Type', ['type', 'areaType', 'typeOnPath', 'verticalType', 'touchType']],
  ['line', 'Line Segment', ['line', 'arc', 'spiral', 'rectGrid', 'polarGrid']],
  ['shape', 'Shape', ['rect', 'roundRect', 'ellipse', 'polygon', 'star', 'flare']],
  ['paintbrush', 'Paintbrush', ['brush', 'blobBrush']],
  ['pencil', 'Pencil', ['pencil', 'smooth', 'pathEraser', 'join']],
  ['eraser', 'Eraser', ['eraser', 'scissors', 'knife']],
  ['rotate', 'Rotate', ['rotate', 'reflect']],
  ['scale', 'Scale', ['scale', 'shear', 'reshape']],
  ['width', 'Width', ['width', 'warp', 'twirl', 'pucker', 'bloat', 'scallop', 'crystallize', 'wrinkle']],
  ['freeTransform', 'Free Transform', ['freeTransform', 'puppet', 'envelopeMesh']],
  ['shapeBuilder', 'Shape Builder', ['shapeBuilder', 'livePaintBucket', 'livePaintSelection']],
  ['perspective', 'Perspective Grid', ['perspectiveGrid', 'perspectiveSelection']],
  ['mesh', 'Mesh', ['mesh']],
  ['gradient', 'Gradient', ['gradient']],
  ['eyedropper', 'Eyedropper', ['eyedropper', 'measure']],
  ['symbols', 'Symbol Sprayer', ['symbolSprayer', 'symbolShifter', 'symbolScruncher', 'symbolSizer', 'symbolSpinner', 'symbolStainer', 'symbolScreener', 'symbolStyler']],
  ['graph', 'Graph', ['columnGraph', 'stackedColumnGraph', 'barGraph', 'stackedBarGraph', 'lineGraph', 'areaGraph', 'scatterGraph', 'pieGraph', 'radarGraph']],
  ['artboard', 'Artboard', ['artboard']],
  ['slice', 'Slice', ['slice', 'sliceSelection']],
  ['hand', 'Hand', ['hand']],
  ['zoom', 'Zoom', ['zoom']],
];

export const toolFamilies = LAYOUT.map(([id, label, ids]) => ({ id, label, tools: ids.map((toolId) => flatTools.get(toolId)).filter(Boolean) }));

/** Thin separators between logical blocks of the rail (family ids that start a new block). */
export const SECTION_STARTS = new Set(['pen', 'eraser', 'mesh', 'hand']);

/** Illustrator's reduced "Basic" toolbar: everything except these slots. */
export const ADVANCED_ONLY = new Set(['perspective', 'mesh', 'symbols', 'graph', 'slice']);

const toolIndex = new Map(toolFamilies.flatMap((family) => family.tools.map((entry) => [entry.id, { entry, family }])));

/** Resolve a tool definition by id, or null when unknown. */
export function findTool(toolId) {
  return toolIndex.get(toolId)?.entry || null;
}

/** Resolve the family that owns a tool id, or null when unknown. */
export function toolFamilyOf(toolId) {
  return toolIndex.get(toolId)?.family || null;
}

/**
 * The tool a family's rail button currently represents:
 * the active tool when it belongs to the family, otherwise the remembered
 * last-used tool, otherwise the family's first ready tool (or first entry).
 */
export function currentToolOfFamily(family, activeTool = '', rememberedId = '') {
  const owns = (id) => Boolean(id) && family.tools.some((entry) => entry.id === id);
  if (owns(activeTool)) return activeTool;
  if (owns(rememberedId)) return rememberedId;
  const ready = family.tools.find((entry) => entry.status === 'ready');
  return (ready || family.tools[0]).id;
}
