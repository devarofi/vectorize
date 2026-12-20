import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContextMenu, summarizeSelection } from '../../src/core/contextMenus.js';

const labels = (items) => items.filter((i) => !i.separator && !i.header).map((i) => i.label);
const find = (items, label) => items.find((i) => i.label === label);
const rect = { kind: 'rect', id: 'a' };
const group = { kind: 'group', id: 'g', children: [] };
const openPath = { kind: 'path', id: 'p', geometry: { closed: false, points: [] } };

const clean = (items) => {
  assert.ok(items.length, 'menu is not empty');
  assert.ok(!items[0].separator && !items.at(-1).separator, 'no leading or trailing separator');
  items.forEach((item, i) => { if (item.separator) assert.ok(!items[i - 1].separator, 'no double separators'); if (item.items) clean(item.items); });
};

test('canvas menu: history, paste, view toggles reflect flags', () => {
  const menu = buildContextMenu({ target: 'canvas', canPaste: false, flags: { rulers: true, grid: false, guides: true } });
  clean(menu);
  assert.equal(find(menu, 'Paste').disabled, true);
  assert.equal(find(menu, 'Rulers').checked, true);
  assert.equal(find(menu, 'Show Grid').checked, false);
  assert.ok(!labels(menu).includes('Unlock All'));
  assert.ok(labels(buildContextMenu({ target: 'canvas', hasLocked: true, hasHidden: true })).includes('Unlock All'));
  assert.equal(labels(buildContextMenu({ target: 'canvas', isolated: true }))[0], 'Exit Isolation Mode');
});

test('object menu specialises by selection', () => {
  const single = buildContextMenu({ target: 'object', selection: summarizeSelection([rect]) });
  clean(single);
  assert.ok(!labels(single).includes('Group'));
  assert.ok(!find(single, 'Pathfinder'));
  const two = buildContextMenu({ target: 'object', selection: summarizeSelection([rect, { ...rect, id: 'b' }]) });
  for (const label of ['Group', 'Make Clipping Mask', 'Make Compound Path', 'Pathfinder', 'Align']) assert.ok(labels(two).includes(label), label);
  const grp = buildContextMenu({ target: 'object', selection: summarizeSelection([group]) });
  assert.ok(labels(grp).includes('Isolate Selected Group'));
  assert.ok(labels(grp).includes('Ungroup'));
  const clip = buildContextMenu({ target: 'object', selection: summarizeSelection([{ ...group, clip: true }]) });
  assert.ok(labels(clip).includes('Release Clipping Mask'));
  const path = buildContextMenu({ target: 'object', selection: summarizeSelection([openPath]) });
  assert.equal(find(find(path, 'Path').items, 'Join').disabled, false);
  assert.equal(find(find(buildContextMenu({ target: 'object', selection: summarizeSelection([rect]) }), 'Path').items, 'Join').disabled, true);
  const img = buildContextMenu({ target: 'object', selection: summarizeSelection([{ kind: 'image', id: 'i' }]) });
  assert.ok(find(img, 'Image'));
});

test('anchor menu shows a count header and anchor operations', () => {
  const menu = buildContextMenu({ target: 'anchors', anchors: 3, selection: summarizeSelection([openPath]) });
  clean(menu);
  assert.equal(menu[0].header, '3 anchors selected');
  assert.equal(find(menu, 'Join').disabled, false);
  const one = buildContextMenu({ target: 'anchors', anchors: 1, selection: summarizeSelection([openPath]) });
  assert.equal(one[0].header, '1 anchor selected');
  assert.equal(find(one, 'Join').disabled, true);
  assert.ok(labels(one).includes('Delete Anchor Points'));
});

test('layer menu disables deleting the last layer', () => {
  const layer = { id: 'l1', name: 'Layer 1', visible: true };
  const menu = buildContextMenu({ target: 'layer', layer, layerCount: 1 });
  clean(menu);
  assert.equal(find(menu, 'Delete "Layer 1"').disabled, true);
  assert.equal(find(menu, 'Hide Layer').command, 'layer:toggle-visible');
  assert.equal(find(buildContextMenu({ target: 'layer', layer, layerCount: 2 }), 'Delete "Layer 1"').disabled, false);
});

test('an object menu without a selection falls back to the canvas menu', () => {
  assert.ok(labels(buildContextMenu({ target: 'object' })).includes('Select All'));
});

test('blend groups offer Release Blend; paths offer Make Envelope presets; Move… is under Transform', () => {
  const blend = { kind: 'group', id: 'b', name: 'Blend', children: [{ kind: 'path', name: 'Blend step 1' }] };
  const menu = buildContextMenu({ target: 'object', selection: summarizeSelection([blend]) });
  assert.ok(labels(menu).includes('Release Blend'));
  const path = buildContextMenu({ target: 'object', selection: summarizeSelection([rect]) });
  assert.equal(find(path, 'Make Envelope').items.length, 7);
  assert.equal(find(find(path, 'Transform').items, 'Move…').command, 'move-by');
  const clip = buildContextMenu({ target: 'object', selection: summarizeSelection([{ ...group, clip: true }]) });
  assert.ok(labels(clip).includes('Edit Contents (Isolate)'));
});
