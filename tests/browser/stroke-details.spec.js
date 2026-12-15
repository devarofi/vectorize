import { test, expect } from '@playwright/test';
import { add, click, editor, open } from './helpers.js';

const style = (page) => editor(page, 'return JSON.parse(JSON.stringify(model.allShapes(store.doc.peek())[0].style))');
const set = async (page, selector, value) => { const l = page.locator(selector); await l.fill(String(value)); await l.dispatchEvent('change'); };
const exported = (page) => editor(page, 'const m = await import("/src/core/svgExport.js"); return m.exportSvg(store.doc.peek());');

test('dash and gap fields build the dash pattern', async ({ page }) => {
  await open(page);
  await add(page, 'model.createRect(100, 100, 120, 80)');
  await click(page, 160, 140);
  await set(page, '#prop-dash-1', 8);
  expect((await style(page)).strokeDasharray).toBe('8 8'); // an empty gap repeats the dash
  await set(page, '#prop-gap-1', 3);
  await set(page, '#prop-dash-2', 1);
  expect((await style(page)).strokeDasharray).toBe('8 3 1 1');
  await expect(page.locator('#prop-gap-2')).toHaveValue('1');
  await set(page, '#prop-dash-1', '');
  expect((await style(page)).strokeDasharray ?? null).toBeNull();
});

test('arrowheads draw on open lines, follow scale, and export', async ({ page }) => {
  await open(page);
  await add(page, "model.createLine({ x: 100, y: 200 }, { x: 300, y: 200 }, { stroke: '#d9232e', strokeWidth: 4 })");
  await click(page, 200, 200);
  await page.selectOption('#prop-arrow-end', 'triangle');
  await page.selectOption('#prop-arrow-start', 'circle');
  await set(page, '#prop-arrow-scale', 150);
  const s = await style(page);
  expect([s.strokeArrowStart, s.strokeArrowEnd, s.strokeArrowScale]).toEqual(['circle', 'triangle', 150]);
  const node = page.locator('#editor-canvas g.scene [data-id]').first();
  await expect(node).toHaveAttribute('marker-end', /url\(#vectorize-arrow-/);
  await expect(node).toHaveAttribute('marker-start', /url\(#vectorize-arrow-/);
  await expect(page.locator('#editor-canvas defs marker')).toHaveCount(2);
  const svg = await exported(page);
  expect(svg).toContain('<marker id="vectorize-arrow-');
  expect(svg).toContain('marker-end="url(#vectorize-arrow-');
  await page.selectOption('#prop-arrow-end', 'none');
  await page.selectOption('#prop-arrow-start', 'none');
  await expect(page.locator('#editor-canvas defs marker')).toHaveCount(0);
});

test('closed shapes ignore arrowheads', async ({ page }) => {
  await open(page);
  await add(page, 'model.createRect(100, 100, 120, 80)');
  await click(page, 160, 140);
  await page.selectOption('#prop-arrow-end', 'triangle');
  await expect(page.locator('#editor-canvas defs marker')).toHaveCount(0);
});
