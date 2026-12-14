/**
 * Declarative inventory of every Illustrator-style toolbar tool.
 *
 * The compact rail renders one "current tool" button per family plus an
 * accessible flyout that lists the remaining tools. Planned tools (document
 * model not ready) are exposed as disabled flyout entries with an explanation
 * so they stay discoverable without cluttering the rail.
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

export const toolFamilies = [
  {
    id: 'selection',
    label: 'Selection',
    tools: [
      tool('select', 'Selection Tool', '↖', 'V'),
      tool('directSelect', 'Direct Selection Tool', '⌖', 'A'),
      tool('groupSelect', 'Group Selection Tool', '▱', '', 'planned'),
      tool('magicWand', 'Magic Wand Tool', '✳', 'Y'),
      tool('lasso', 'Lasso Tool', '⌁', 'Q'),
    ],
  },
  {
    id: 'path',
    label: 'Path',
    tools: [
      tool('pen', 'Pen Tool', '✒', 'P'),
      tool('curvature', 'Curvature Tool', '⌁', 'Shift+~', 'ready'),
      tool('pencil', 'Pencil Tool', '✎', 'N'),
      tool('smooth', 'Smooth Tool', '〰'),
      tool('pathEraser', 'Path Eraser Tool', '⌫', '', 'planned'),
      tool('join', 'Join Tool', '⊣', '', 'planned'),
      tool('anchor', 'Anchor Point Tool', '⌃', 'Shift+C'),
      tool('addAnchor', 'Add Anchor Point Tool', '+', '='),
      tool('deleteAnchor', 'Delete Anchor Point Tool', '−', '-'),
      tool('convertAnchor', 'Convert Anchor Point Tool', '⌜', '', 'planned'),
    ],
  },
  {
    id: 'type',
    label: 'Type',
    tools: [
      tool('type', 'Type Tool', 'T', 'T'),
      tool('areaType', 'Area Type Tool', '▤', '', 'planned'),
      tool('typeOnPath', 'Type on a Path Tool', 'T↝', '', 'planned'),
      tool('verticalType', 'Vertical Type Tool', 'T↕', '', 'planned'),
      tool('touchType', 'Touch Type Tool', 'T✥', '', 'planned'),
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
      tool('flare', 'Flare Tool', '☼', '', 'planned'),
    ],
  },
  {
    id: 'paint',
    label: 'Paint',
    tools: [
      tool('brush', 'Paintbrush Tool', '🖉', 'B'),
      tool('blobBrush', 'Blob Brush Tool', '◩', 'Shift+B', 'planned'),
      tool('mesh', 'Mesh Tool', '▨', 'U', 'planned'),
      tool('gradient', 'Gradient Tool', '◒', 'G', 'planned'),
      tool('eyedropper', 'Eyedropper Tool', '⌾', 'I'),
      tool('livePaintBucket', 'Live Paint Bucket Tool', '▣', 'K', 'planned'),
      tool('livePaintSelection', 'Live Paint Selection Tool', '▧', 'Shift+L', 'planned'),
    ],
  },
  {
    id: 'transform',
    label: 'Transform',
    tools: [
      tool('eraser', 'Eraser Tool', '⌧', 'Shift+E'),
      tool('scissors', 'Scissors Tool', '✂', 'C', 'planned'),
      tool('knife', 'Knife Tool', '◢', '', 'planned'),
      tool('width', 'Width Tool', '↔', 'Shift+W', 'planned'),
      tool('shapeBuilder', 'Shape Builder Tool', '⬡', 'Shift+M'),
      tool('freeTransform', 'Free Transform Tool', '⤢', 'E', 'planned'),
      tool('rotate', 'Rotate Tool', '⟳', 'R', 'planned'),
      tool('reflect', 'Reflect Tool', '⇱', '', 'planned'),
      tool('scale', 'Scale Tool', '⤡', '', 'planned'),
      tool('shear', 'Shear Tool', '⤧', '', 'planned'),
      tool('reshape', 'Reshape Tool', '⌁', '', 'planned'),
      tool('warp', 'Warp Tool', '〰', '', 'planned'),
      tool('twirl', 'Twirl Tool', '↝', '', 'planned'),
      tool('pucker', 'Pucker Tool', '⊙', '', 'planned'),
      tool('bloat', 'Bloat Tool', '⊚', '', 'planned'),
      tool('scallop', 'Scallop Tool', '✺', '', 'planned'),
      tool('crystallize', 'Crystallize Tool', '✣', '', 'planned'),
      tool('wrinkle', 'Wrinkle Tool', '≋', '', 'planned'),
    ],
  },
  {
    id: 'symbolGraph',
    label: 'Symbol and graph',
    tools: [
      tool('symbolSprayer', 'Symbol Sprayer Tool', '✺', '', 'planned'),
      tool('symbolShifter', 'Symbol Shifter Tool', '⇢', '', 'planned'),
      tool('symbolScruncher', 'Symbol Scruncher Tool', '≋', '', 'planned'),
      tool('symbolSizer', 'Symbol Sizer Tool', '⊕', '', 'planned'),
      tool('symbolSpinner', 'Symbol Spinner Tool', '⟳', '', 'planned'),
      tool('symbolStainer', 'Symbol Stainer Tool', '◒', '', 'planned'),
      tool('symbolScreener', 'Symbol Screener Tool', '◐', '', 'planned'),
      tool('symbolStyler', 'Symbol Styler Tool', '✧', '', 'planned'),
      tool('columnGraph', 'Column Graph Tool', '▥', '', 'planned'),
      tool('stackedColumnGraph', 'Stacked Column Graph Tool', '▤', '', 'planned'),
      tool('barGraph', 'Bar Graph Tool', '▤', '', 'planned'),
      tool('stackedBarGraph', 'Stacked Bar Graph Tool', '▥', '', 'planned'),
      tool('lineGraph', 'Line Graph Tool', '⌁', '', 'planned'),
      tool('areaGraph', 'Area Graph Tool', '▧', '', 'planned'),
      tool('scatterGraph', 'Scatter Graph Tool', '⁙', '', 'planned'),
      tool('pieGraph', 'Pie Graph Tool', '◔', '', 'planned'),
      tool('radarGraph', 'Radar Graph Tool', '◎', '', 'planned'),
      tool('artboard', 'Artboard Tool', '⌖', '', 'planned'),
    ],
  },
  {
    id: 'navigation',
    label: 'Navigation',
    tools: [
      tool('hand', 'Hand Tool', '✋', 'H'),
      tool('zoom', 'Zoom Tool', '⌕', 'Z'),
      tool('slice', 'Slice Tool', '▤', '', 'planned'),
      tool('sliceSelection', 'Slice Selection Tool', '▥', '', 'planned'),
      tool('measure', 'Measure Tool', '⊹', '', 'planned'),
      tool('perspectiveGrid', 'Perspective Grid Tool', '▦', '', 'planned'),
      tool('perspectiveSelection', 'Perspective Selection Tool', '⌖', '', 'planned'),
    ],
  },
];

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
