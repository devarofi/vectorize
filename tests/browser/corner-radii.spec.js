import { test, expect } from '@playwright/test';
import { add, click, editor, open } from './helpers.js';

const geometry = (page) => editor(page, 'return JSON.parse(JSON.stringify(model.allShapes(store.doc.peek())[0].geometry))');
const set = async (page, selector, value) => { const l = page.locator(selector); await l.fill(String(value)); await l.dispatchEvent('change'); };

test('each corner takes its own radius and draws as such', async ({ page }) => {
  await open(page);
  await add(page, 'model.createRect(100, 100, 120, 80)');
  await click(page, 160, 140);
  await set(page, '#prop-corner-0', 30);
  await set(page, '#prop-corner-2', 10);
  expect((await geometry(page)).radii).toEqual([30, 0, 10, 0]);
  await expect(page.locator('#prop-corner-radius')).toHaveValue('');
  const node = page.locator('#editor-canvas g.scene [data-id]').first();
  expect(await node.evaluate((n) => n.tagName)).toBe('path');
  const svg = await editor(page, 'const m = await import("/src/core/svgExport.js"); return m.exportSvg(store.doc.peek());');
  expect(svg).toContain('<path d="M 100 130');
});

test('the single radius field resets all corners, and resizing keeps the shape of the corners', async ({ page }) => {
  await open(page);
  await add(page, 'model.createRect(100, 100, 120, 80)');
  await click(page, 160, 140);
  await set(page, '#prop-corner-1', 20);
  await set(page, '#prop-width', 240);
  expect((await geometry(page)).radii[1]).toBeCloseTo(20, 5); // height unchanged: smaller scale wins
  await set(page, '#prop-corner-radius', 8);
  const g = await geometry(page);
  expect(g.radii).toBeUndefined();
  expect(g.rx).toBe(8);
  for (let i = 0; i < 4; i += 1) await expect(page.locator(`#prop-corner-${i}`)).toHaveValue('8');
});

test('radii larger than the sides shrink together', async ({ page }) => {
  await open(page);
  await add(page, 'model.createRect(100, 100, 100, 40)');
  await click(page, 150, 120);
  await set(page, '#prop-corner-0', 20);
  await set(page, '#prop-corner-3', 20);
  const points = await editor(page, 'const f = await import("/src/core/freeform.js"); return f.cornerRadii(model.allShapes(store.doc.peek())[0].geometry)');
  expect(points[0] + points[3]).toBeLessThanOrEqual(40);
});
