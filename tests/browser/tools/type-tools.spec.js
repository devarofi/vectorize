import { test, expect } from '@playwright/test';
import { open, add, at, click, drag, editor, shapes, useTool } from '../helpers.js';

const box = (page, i = 0) => editor(page, 'return model.shapeBounds(model.allShapes(store.doc.peek())[arg]);', i);
const exported = (page) => editor(page, "const { exportSvg } = await import('/src/core/svgExport.js'); return exportSvg(store.doc.peek());");
const reload = (page) => editor(page, 'return Boolean(model.validateDocument(JSON.parse(JSON.stringify(store.doc.peek()))));');
async function write(page, text) {
  const input = page.getByLabel('Text on canvas');
  await expect(input).toBeFocused();
  await input.fill(text);
  await input.press('Enter');
  await expect(input).toHaveCount(0);
}
const spans = (page) => page.locator('#editor-canvas g.scene text tspan');

test.beforeEach(async ({ page }) => { await open(page); });

test('areaType wraps words inside the dragged frame', async ({ page }) => {
  await useTool(page, 'areaType');
  await drag(page, [100, 100], [300, 250]);
  await write(page, 'The quick brown fox jumps over the lazy dog and keeps running');
  const [text] = await shapes(page);
  expect(text.geometry.flow.type).toBe('area');
  const rows = await spans(page).evaluateAll((nodes) => new Set(nodes.map((n) => n.getAttribute('y'))).size);
  expect(rows).toBeGreaterThan(1);
  expect((await box(page)).width).toBeCloseTo(200, 0);
  expect(await exported(page)).toContain('<tspan');
  expect(await reload(page)).toBe(true);
});

test('typeOnPath flows glyphs along the clicked outline', async ({ page }) => {
  await add(page, 'model.createEllipse({x:100,y:100,width:200,height:200})');
  await useTool(page, 'typeOnPath');
  await click(page, 100, 200);
  await write(page, 'Around the circle');
  const all = await shapes(page);
  expect(all).toHaveLength(1);
  expect(all[0].geometry.flow.type).toBe('path');
  const turns = await spans(page).evaluateAll((nodes) => new Set(nodes.map((n) => n.getAttribute('rotate'))).size);
  expect(turns).toBeGreaterThan(5);
  expect(await reload(page)).toBe(true);
});

test('verticalType stacks the glyphs', async ({ page }) => {
  await useTool(page, 'verticalType');
  await click(page, 200, 100);
  await write(page, 'DOWN');
  const bounds = await box(page);
  expect(bounds.height).toBeGreaterThan(bounds.width * 3);
});

test('touchType moves, rotates and scales one glyph', async ({ page }) => {
  await add(page, "model.createText({x:100,y:200}, {content:'HHH', fontSize:80})");
  await useTool(page, 'touchType');
  await drag(page, [125, 180], [125, 120]);
  let [text] = await shapes(page);
  expect(Object.keys(text.geometry.glyphs)).toEqual(['0']);
  expect(text.geometry.glyphs[0].dy).toBeLessThan(-40);
  const handle = page.locator('.tool-overlay circle.warm');
  const from = await handle.boundingBox();
  await page.mouse.move(from.x + 5, from.y + 5);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y - 40, { steps: 6 });
  await page.mouse.up();
  [text] = await shapes(page);
  expect(text.geometry.glyphs[0].scale).toBeGreaterThan(1.2);
  expect(await reload(page)).toBe(true);
});

test('transform tools act on live text', async ({ page }) => {
  await add(page, "model.createText({x:100,y:200}, {content:'Turn', fontSize:60})", { select: true });
  const before = await box(page);
  page.on('dialog', (dialog) => dialog.accept('45'));
  await useTool(page, 'rotate');
  await page.keyboard.down('Alt');
  await page.mouse.click(...await at(page, 100, 200));
  await page.keyboard.up('Alt');
  await expect.poll(async () => (await box(page)).height).toBeGreaterThan(before.height);
  const [text] = await shapes(page);
  expect(text.geometry.matrix).toHaveLength(6);
  await expect(page.locator('#editor-canvas g.scene text')).toHaveAttribute('transform', /matrix/);
  expect(await exported(page)).toContain('transform="matrix(');
});
