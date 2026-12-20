/**
 * Pure context-menu builder (see docs/architecture/08-CONTEXT-MENU-PLAN.md).
 *
 * `buildContextMenu(ctx)` returns a list of items:
 *   { label, command?, arg?, shortcut?, disabled?, checked?, items? }  or  { separator: true }  or  { header: 'text' }
 * Separators are collapsed so a menu never starts/ends with one or repeats one.
 */

const sep = { separator: true };

/** Summarise a selection (array of shapes) into the flags the builder needs. */
export function summarizeSelection(shapes = []) {
  const leaves = [];
  const walk = (shape) => { leaves.push(shape); };
  shapes.forEach(walk);
  const isPathLike = (s) => ['path', 'rect', 'ellipse', 'polygon', 'star', 'line', 'compound'].includes(s.kind);
  return {
    count: shapes.length,
    single: shapes.length === 1 ? shapes[0] : null,
    hasGroup: shapes.some((s) => s.kind === 'group' && !s.clip && !s.maskMode),
    hasClip: shapes.some((s) => s.kind === 'group' && s.clip),
    hasOpacityMask: shapes.some((s) => s.kind === 'group' && s.maskMode),
    hasCompound: shapes.some((s) => s.kind === 'compound'),
    hasText: shapes.some((s) => s.kind === 'text' || s.kind === 'areaText'),
    hasImage: shapes.some((s) => s.kind === 'image'),
    hasPath: shapes.some(isPathLike),
    hasOpenPath: shapes.some((s) => s.kind === 'path' && !s.geometry?.closed),
    hasEnvelope: shapes.some((s) => Boolean(s.envelope)),
    hasBlend: shapes.some((s) => s.kind === 'group' && /^Blend/.test(s.name || '') && (s.children || []).some((c) => /^Blend step /.test(c.name || ''))),
    pathCount: shapes.filter(isPathLike).length,
    isGroupSingle: shapes.length === 1 && shapes[0].kind === 'group',
  };
}

function tidy(items) {
  const out = [];
  for (const item of items) {
    if (!item) continue;
    if (item.separator) {
      if (!out.length || out[out.length - 1].separator) continue;
      out.push(item);
    } else if (item.items) {
      const children = tidy(item.items);
      if (children.some((child) => !child.separator && !child.header)) out.push({ ...item, items: children });
    } else out.push(item);
  }
  while (out.length && out[out.length - 1].separator) out.pop();
  return out;
}

const cmd = (label, command, extra = {}) => ({ label, command, ...extra });
const when = (condition, ...items) => (condition ? items : []);

function historyItems(ctx) {
  return [cmd('Undo', 'undo', { shortcut: 'Ctrl+Z', disabled: !ctx.canUndo }), cmd('Redo', 'redo', { shortcut: 'Ctrl+Shift+Z', disabled: !ctx.canRedo })];
}

function pasteItems(ctx) {
  return [
    cmd('Paste', 'paste', { shortcut: 'Ctrl+V', disabled: !ctx.canPaste }),
    cmd('Paste in Front', 'paste-front', { shortcut: 'Ctrl+F', disabled: !ctx.canPaste }),
    cmd('Paste in Back', 'paste-back', { shortcut: 'Ctrl+B', disabled: !ctx.canPaste }),
    cmd('Paste in Place', 'paste-place', { shortcut: 'Ctrl+Shift+V', disabled: !ctx.canPaste }),
  ];
}

function selectSubmenu(ctx, withSame) {
  return {
    label: 'Select',
    items: [
      ...when(withSame, cmd('Same Fill Color', 'select-same-fill'), cmd('Same Stroke Color', 'select-same-stroke'), cmd('Same Opacity', 'select-same-opacity'), sep),
      cmd('Next Object Above', 'select-next-object', { shortcut: 'Ctrl+Alt+]' }),
      cmd('Next Object Below', 'select-previous-object', { shortcut: 'Ctrl+Alt+[' }),
      cmd('Inverse', 'select-inverse'),
    ],
  };
}

function canvasMenu(ctx) {
  const f = ctx.flags || {};
  return [
    ...when(ctx.isolated, cmd('Exit Isolation Mode', 'exit-isolation'), sep),
    ...historyItems(ctx), sep,
    ...pasteItems(ctx), sep,
    cmd('Select All', 'select-all', { shortcut: 'Ctrl+A' }),
    cmd('Deselect', 'deselect', { shortcut: 'Ctrl+Shift+A', disabled: !ctx.selection.count }),
    selectSubmenu(ctx, false), sep,
    {
      label: 'View',
      items: [
        cmd('Outline', 'view-outline', { checked: Boolean(f.outline), shortcut: 'Ctrl+Y' }),
        cmd('Pixel Preview', 'pixel-preview', { checked: Boolean(f.pixel) }),
        cmd('CMYK Soft Proof', 'soft-proof', { checked: Boolean(f.proof) }), sep,
        cmd('Zoom In', 'zoom-in', { shortcut: 'Ctrl++' }),
        cmd('Zoom Out', 'zoom-out', { shortcut: 'Ctrl+-' }),
        cmd('Fit Artboard in Window', 'fit', { shortcut: 'Ctrl+0' }), sep,
        { label: 'Rotate View', items: [cmd('15° Clockwise', 'rotate-view-cw'), cmd('15° Counter-clockwise', 'rotate-view-ccw'), cmd('Reset', 'rotate-view-reset')] },
      ],
    },
    cmd('Rulers', 'toggle-rulers', { checked: Boolean(f.rulers), shortcut: 'Ctrl+R' }),
    cmd('Show Grid', 'show-grid', { checked: Boolean(f.grid), shortcut: 'Ctrl+\'' }),
    cmd('Snap to Grid', 'snap-grid', { checked: Boolean(f.snapGrid) }),
    cmd('Snap to Objects', 'snap-objects', { checked: Boolean(f.snapObjects) }),
    {
      label: 'Guides',
      items: [
        cmd('Show Guides', 'toggle-guides', { checked: Boolean(f.guides), shortcut: 'Ctrl+;' }),
        cmd('Lock Guides', 'lock-guides', { checked: Boolean(f.guidesLocked) }),
        cmd('Make Guides', 'make-guides', { disabled: !ctx.selection.count }),
        cmd('Clear Guides', 'clear-guides'), sep,
        cmd('Reset Ruler Origin', 'reset-ruler-origin'),
      ],
    },
    ...when(ctx.hasLocked || ctx.hasHidden, sep),
    ...when(ctx.hasLocked, cmd('Unlock All', 'unlock-all', { shortcut: 'Ctrl+Alt+2' })),
    ...when(ctx.hasHidden, cmd('Show All', 'show-all', { shortcut: 'Ctrl+Alt+3' })),
  ];
}

function objectItems(ctx) {
  const s = ctx.selection;
  const many = s.count > 1;
  const paths = s.pathCount > 0;
  return [
    ...when(ctx.isolated, cmd('Exit Isolation Mode', 'exit-isolation'), sep),
    ...historyItems(ctx), sep,
    ...when(s.isGroupSingle && !s.hasClip, cmd('Isolate Selected Group', 'isolate')),
    ...when(s.isGroupSingle && s.hasClip, cmd('Edit Contents (Isolate)', 'isolate')),
    ...when(many, cmd('Group', 'group', { shortcut: 'Ctrl+G' })),
    ...when(s.hasGroup || s.hasClip || s.hasOpacityMask, cmd('Ungroup', 'ungroup', { shortcut: 'Ctrl+Shift+G' })),
    ...when(many && s.pathCount >= 2, cmd('Make Compound Path', 'make-compound', { shortcut: 'Ctrl+8' })),
    ...when(s.hasCompound, cmd('Release Compound Path', 'release-compound', { shortcut: 'Ctrl+Alt+8' })),
    ...when(many, cmd('Make Clipping Mask', 'make-clipping', { shortcut: 'Ctrl+7' }), cmd('Make Opacity Mask', 'make-opacity-mask')),
    ...when(s.hasClip, cmd('Release Clipping Mask', 'release-clipping', { shortcut: 'Ctrl+Alt+7' })),
    ...when(s.hasOpacityMask, cmd('Invert Opacity Mask', 'invert-opacity-mask')),
    ...when(many && paths, cmd('Make Blend', 'make-blend', { shortcut: 'Ctrl+Alt+B' })),
    ...when(s.hasBlend, cmd('Release Blend', 'release-blend')),
    ...when(paths && !s.hasEnvelope, {
      label: 'Make Envelope',
      items: ['Arc', 'Arch', 'Bulge', 'Wave', 'Flag', 'Twist', 'Squeeze'].map((name) => cmd(name, `envelope-${name.toLowerCase()}`)),
    }),
    ...when(s.hasEnvelope, cmd('Release Envelope', 'release-envelope'), cmd('Expand Envelope', 'expand-envelope')),
    sep,
    {
      label: 'Transform',
      items: [
        cmd('Move…', 'move-by', { shortcut: 'Ctrl+Shift+M' }),
        cmd('Rotate 90°', 'rotate-90'),
        cmd('Flip Horizontal', 'flip-horizontal'),
        cmd('Flip Vertical', 'flip-vertical'), sep,
        cmd('Transform Each', 'transform-each', { shortcut: 'Ctrl+Alt+Shift+D', disabled: !many }),
        cmd('Transform Again', 'transform-again', { shortcut: 'Ctrl+D' }),
      ],
    },
    {
      label: 'Arrange',
      items: [
        cmd('Bring to Front', 'front', { shortcut: 'Ctrl+Shift+]' }),
        cmd('Bring Forward', 'forward', { shortcut: 'Ctrl+]' }),
        cmd('Send Backward', 'backward', { shortcut: 'Ctrl+[' }),
        cmd('Send to Back', 'back', { shortcut: 'Ctrl+Shift+[' }),
      ],
    },
    selectSubmenu(ctx, true),
    ...when(paths, {
      label: 'Path',
      items: [
        cmd('Join', 'join', { shortcut: 'Ctrl+J', disabled: !s.hasOpenPath }),
        { label: 'Average', items: [cmd('Both Axes', 'average-both'), cmd('Horizontal', 'average-horizontal'), cmd('Vertical', 'average-vertical')] },
        cmd('Outline Stroke', 'outline-stroke'),
        cmd('Offset Path…', 'offset-path'),
        cmd('Smooth', 'smooth'),
      ],
    }),
    ...when(many && paths, {
      label: 'Pathfinder',
      items: [
        cmd('Unite', 'pf-unite'), cmd('Minus Front', 'pf-minus'), cmd('Intersect', 'pf-intersect'), cmd('Exclude', 'pf-exclude'), sep,
        cmd('Divide', 'pf-divide'), cmd('Trim', 'pf-trim'), cmd('Merge', 'pf-merge'), cmd('Crop', 'pf-crop'), cmd('Outline', 'pf-outline'),
      ],
    }),
    ...when(many, {
      label: 'Align',
      items: [
        cmd('Align Left', 'align-left'), cmd('Align Horizontal Centers', 'align-center-x'), cmd('Align Right', 'align-right'), sep,
        cmd('Align Top', 'align-top'), cmd('Align Vertical Centers', 'align-center-y'), cmd('Align Bottom', 'align-bottom'), sep,
        cmd('Distribute Horizontally', 'distribute-x', { disabled: s.count < 3 }),
        cmd('Distribute Vertically', 'distribute-y', { disabled: s.count < 3 }),
      ],
    }),
    ...when(s.hasImage, {
      label: 'Image',
      items: [cmd('Fit: Cover', 'image-fit-cover'), cmd('Fit: Contain', 'image-fit-contain'), cmd('Fit: Stretch', 'image-fit-stretch'), sep, cmd('Place Image Into…', 'place-image-into')],
    }),
    ...when(s.hasText, cmd('Create Outlines', 'unsupported-type', { disabled: true })),
    {
      label: 'Effect',
      items: [
        cmd('Expand Appearance', 'expand-appearance'),
        cmd('Make Pattern', 'make-pattern'),
        cmd('Recolor Artwork…', 'panel-assets'), sep,
        cmd('Add Shading', 'shade'), cmd('Add Fur', 'add-fur'), cmd('Roughen', 'roughen'),
        ...when(paths, cmd('Scatter along Path', 'scatter-path')),
      ],
    },
    sep,
    cmd('Cut', 'cut', { shortcut: 'Ctrl+X' }),
    cmd('Copy', 'copy', { shortcut: 'Ctrl+C' }),
    { label: 'Paste', items: pasteItems(ctx) },
    cmd('Duplicate', 'duplicate', { shortcut: 'Ctrl+Alt+Drag' }),
    sep,
    cmd('Hide', 'hide', { shortcut: 'Ctrl+3' }),
    cmd('Lock', 'lock', { shortcut: 'Ctrl+2' }),
    cmd('Delete', 'delete', { shortcut: 'Del' }),
  ];
}

function anchorMenu(ctx) {
  const n = ctx.anchors;
  return [
    { header: `${n} anchor${n === 1 ? '' : 's'} selected` },
    cmd('Join', 'join', { shortcut: 'Ctrl+J', disabled: n < 2 }),
    { label: 'Average', items: [cmd('Both Axes', 'average-both'), cmd('Horizontal', 'average-horizontal'), cmd('Vertical', 'average-vertical')], disabled: n < 2 },
    sep,
    cmd('Convert to Corner', 'anchor-corner'),
    cmd('Convert to Smooth', 'anchor-smooth'),
    cmd('Convert to Symmetric', 'anchor-symmetric'),
    cmd('Break Handles', 'anchor-cusp'),
    sep,
    cmd('Add Anchor Points', 'anchor-add-midpoints', { disabled: n < 2 }),
    cmd('Delete Anchor Points', 'anchor-delete', { shortcut: 'Del' }),
    sep,
    { label: 'Select', items: [cmd('All Anchors of Path', 'anchors-all'), cmd('Inverse Anchors', 'anchors-inverse'), cmd('Deselect Anchors', 'anchors-none')] },
    sep,
    ...objectItems({ ...ctx, isolated: ctx.isolated }),
  ];
}

function layerMenu(ctx) {
  const l = ctx.layer;
  return [
    cmd('New Layer', 'layer:new'),
    cmd(`Duplicate "${l.name}"`, 'layer:duplicate', { arg: l.id }),
    cmd(`Delete "${l.name}"`, 'layer:delete', { arg: l.id, disabled: ctx.layerCount <= 1 }), sep,
    cmd(l.visible ? 'Hide Layer' : 'Show Layer', 'layer:toggle-visible', { arg: l.id }),
    cmd('Template', 'layer:toggle-template', { arg: l.id, checked: Boolean(l.template) }),
    cmd('Layer Colour…', 'layer:colour', { arg: l.id }), sep,
    cmd('Select Objects on Layer', 'layer:select-objects', { arg: l.id }),
    cmd('Rename…', 'layer:rename', { arg: l.id }),
  ];
}

/** @param {object} ctx see docs/architecture/08-CONTEXT-MENU-PLAN.md */
export function buildContextMenu(ctx) {
  const base = { selection: summarizeSelection([]), canUndo: true, canRedo: true, canPaste: false, anchors: 0, flags: {}, ...ctx };
  let items;
  if (base.target === 'layer' && base.layer) items = layerMenu(base);
  else if (base.target === 'anchors' && base.anchors > 0) items = anchorMenu(base);
  else if (base.target === 'object' && base.selection.count > 0) items = objectItems(base);
  else items = canvasMenu(base);
  return tidy(items);
}
