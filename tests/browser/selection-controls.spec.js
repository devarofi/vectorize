import { test, expect } from '@playwright/test';
import { add, at, click, editor, nodes, open, shapes } from './helpers.js';

const style = (page, i = 0) => editor(page, `return JSON.parse(JSON.stringify(model.allShapes(store.doc.peek())[${i}].style))`);
const geometry = (page, i = 0) => editor(page, `return JSON.parse(JSON.stringify(model.allShapes(store.doc.peek())[${i}].geometry))`);
const set = async (page, selector, value) => { const l = page.locator(selector); await l.fill(String(value)); await l.dispatchEvent('change'); };
const order = (page) => editor(page, 'return store.doc.peek().layers[0].shapes.map((s) => s.name)');

async function pick(page) { await open(page); await add(page, 'model.createRect(100, 100, 120, 80)'); await click(page, 160, 140); }

test('constrain proportions links width and height', async ({ page }) => {
  await pick(page);
  await page.locator('#constrain-proportions').click();
  await set(page, '#prop-width', 240);
  const g = await geometry(page);
  expect([g.width, g.height]).toEqual([240, 160]);
  await page.locator('#constrain-proportions').click();
  await set(page, '#prop-width', 100);
  expect((await geometry(page)).height).toBe(160);
});

test('miter limit and stroke alignment are editable and drawn', async ({ page }) => {
  await pick(page);
  await set(page, '#prop-stroke-width', 10);
  await set(page, '#prop-miter', 4);
  await page.selectOption('#prop-stroke-align', 'inside');
  const s = await style(page);
  expect([s.strokeMiterLimit, s.strokeAlign]).toEqual([4, 'inside']);
  const node = page.locator('#editor-canvas g.scene [data-id]').first();
  await expect(node).toHaveAttribute('stroke-miterlimit', '4');
  await expect(node).toHaveAttribute('stroke-width', '20');
  await expect(node).toHaveAttribute('clip-path', /url\(#vectorize-align-/);
  await page.selectOption('#prop-stroke-align', 'outside');
  // Outside is a fill plus a masked stroke, so the fill is never masked away.
  await expect(node.locator('> path, > rect').nth(0)).toHaveAttribute('stroke', 'none');
  await expect(node.locator('> *').nth(1)).toHaveAttribute('mask', /url\(#vectorize-align-/);
  await expect(node.locator('> *').nth(1)).toHaveAttribute('stroke-width', '20');
  await page.selectOption('#prop-stroke-align', 'center');
  await expect(node).toHaveAttribute('stroke-width', '10');
  await expect(page.locator('#editor-canvas defs [id^="vectorize-align-"]')).toHaveCount(0);
});

test('inside and outside strokes survive SVG export', async ({ page }) => {
  await pick(page);
  await page.selectOption('#prop-stroke-align', 'outside');
  const svg = await editor(page, 'const m = await import("/src/core/svgExport.js"); return (m.exportSvg || m.toSvg || Object.values(m)[0])(store.doc.peek());');
  expect(svg).toContain('<mask id="vectorize-align-');
  expect(svg).toContain('stroke-miterlimit="10"');
});

test('hide, show all, deselect', async ({ page }) => {
  await pick(page);
  await page.keyboard.press('Control+3');
  expect((await nodes(page))[0].visible).toBe(false);
  expect(await editor(page, 'return store.selection.peek().length')).toBe(0);
  await page.keyboard.press('Control+Alt+3');
  expect((await nodes(page))[0].visible).toBe(true);
  expect(await editor(page, 'return store.selection.peek().length')).toBe(1);
  await page.keyboard.press('Control+Shift+a');
  expect(await editor(page, 'return store.selection.peek().length')).toBe(0);
});

test('forward and backward move one step', async ({ page }) => {
  await open(page);
  for (const n of ['A', 'B', 'C']) await add(page, `Object.assign(model.createRect(100, 100, 50, 50), { name: '${n}' })`);
  await editor(page, 'store.select([store.doc.peek().layers[0].shapes[0].id])');
  await page.keyboard.press('Control+]');
  expect(await order(page)).toEqual(['B', 'A', 'C']);
  await page.keyboard.press('Control+]');
  await page.keyboard.press('Control+]');
  expect(await order(page)).toEqual(['B', 'C', 'A']);
  await page.keyboard.press('Control+[');
  expect(await order(page)).toEqual(['B', 'A', 'C']);
});

test('paste in front, in back and in place', async ({ page }) => {
  await open(page);
  for (const n of ['A', 'B']) await add(page, `Object.assign(model.createRect(100, 100, 50, 50), { name: '${n}' })`);
  await editor(page, 'store.select([store.doc.peek().layers[0].shapes[0].id]); store.copySelected();');
  await page.keyboard.press('Control+Shift+v');
  let list = await shapes(page);
  expect(list.at(-1).geometry.x).toBe(100);
  await editor(page, 'store.select([store.doc.peek().layers[0].shapes[0].id])');
  await page.keyboard.press('Control+b');
  expect((await order(page))[0]).toMatch(/copy$/);
  await editor(page, 'store.select([store.doc.peek().layers[0].shapes[1].id])');
  await page.keyboard.press('Control+f');
  expect((await order(page))[2]).toMatch(/copy$/);
});
