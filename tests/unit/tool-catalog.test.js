import test from 'node:test';
import assert from 'node:assert/strict';

import { toolFamilies, findTool, toolFamilyOf, currentToolOfFamily } from '../../src/engine/toolCatalog.js';

test('tool catalog keeps stable unique ids and complete definitions', () => {
  const ids = toolFamilies.flatMap((family) => family.tools.map((tool) => tool.id));
  assert.equal(new Set(ids).size, ids.length, 'tool ids must be unique');
  for (const family of toolFamilies) {
    assert.ok(family.id && family.label, 'every family needs an id and a label');
    assert.ok(family.tools.length >= 1, `family ${family.id} needs tools`);
    for (const tool of family.tools) {
      assert.ok(tool.label && tool.glyph, `tool ${tool.id} needs a label and glyph`);
      assert.ok(['ready', 'planned'].includes(tool.status), `tool ${tool.id} has an invalid status`);
    }
  }
});

test('findTool and toolFamilyOf resolve every catalog entry', () => {
  for (const family of toolFamilies) {
    for (const tool of family.tools) {
      assert.equal(findTool(tool.id), tool);
      assert.equal(toolFamilyOf(tool.id), family);
    }
  }
  assert.equal(findTool('does-not-exist'), null);
  assert.equal(toolFamilyOf('does-not-exist'), null);
});

test('currentToolOfFamily prefers the active tool, then memory, then the primary', () => {
  const shape = toolFamilies.find((family) => family.id === 'shape');
  const rect = shape.tools.find((tool) => tool.id === 'rect');
  const planned = toolFamilies.find((family) => family.id === 'type');

  // Active tool wins when it belongs to the family.
  assert.equal(currentToolOfFamily(shape, 'ellipse'), 'ellipse');
  // Remembered subtool wins when the active tool belongs to another family.
  assert.equal(currentToolOfFamily(shape, 'select', 'ellipse'), 'ellipse');
  assert.equal(currentToolOfFamily(shape, 'select', 'blur'), rect.id);
  // Unknown/empty state falls back to the first ready tool.
  assert.equal(currentToolOfFamily(shape, '', ''), rect.id);
  assert.equal(currentToolOfFamily(shape, 'eraser', ''), rect.id);
  // A planned-only family falls back to its first entry.
  assert.equal(currentToolOfFamily(planned, 'select', ''), 'type');
});
test('toolbar slots follow Illustrator order and keep Basic a subset of Advanced', async () => {
  const { toolFamilies: families, ADVANCED_ONLY, SECTION_STARTS } = await import('../../src/engine/toolCatalog.js');
  const order = families.map((family) => family.id);
  assert.deepEqual(order.slice(0, 5), ['selection', 'directSelection', 'magicWand', 'lasso', 'pen']);
  assert.equal(order.at(-2), 'hand');
  assert.equal(order.at(-1), 'zoom');
  for (const id of [...ADVANCED_ONLY, ...SECTION_STARTS]) assert.ok(order.includes(id), `${id} must be a toolbar slot`);
  assert.equal(families.find((family) => family.id === 'width').tools.length, 8);
});
