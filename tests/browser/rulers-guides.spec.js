import { test, expect } from '@playwright/test';
import { add, open, at, editor, select, useTool } from './helpers.js';

const guides = (page) => editor(page, 'return store.documentGuides();');

test('rulers show, drag out guides, snap moves to them and delete them', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await page.keyboard.press('Control+r');
  await expect(page.locator('.ruler-h')).toBeVisible();
  await expect(page.locator('.ruler-v')).toBeVisible();

  // Drag a horizontal guide out of the top ruler to world y = 300.
  const box = await page.locator('#editor-canvas').boundingBox();
  const [, gy] = await at(page, 0, 300);
  await page.mouse.move(box.x + 300, box.y + 8); await page.mouse.down();
  await page.mouse.move(box.x + 300, gy - 20, { steps: 4 }); await page.mouse.move(box.x + 300, gy, { steps: 2 });
  await page.mouse.up();
  let g = await guides(page);
  expect(g).toHaveLength(1);
  expect(g[0].axis).toBe('y');
  expect(Math.abs(g[0].position - 300)).toBeLessThan(1.5);
  await expect(page.locator('.ruler-guide')).toHaveCount(1);

  // A moved object snaps its bottom edge onto the guide.
  const id = await add(page, "model.createRect(200,150,160,110,{fill:'#c9a27e',stroke:null,strokeWidth:0})");
  await select(page, [id]);
  await useTool(page, 'select');
  const [x1, y1] = await at(page, 280, 200), [x2, y2] = await at(page, 280, 242);
  await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 4 }); await page.mouse.up();
  const rect = await editor(page, 'return model.findShape(store.doc.peek(), arg).shape.geometry;', id);
  expect(Math.abs(rect.y + rect.height - g[0].position)).toBeLessThan(0.6);

  // Drag the guide back onto the ruler: removed. Undo restores it.
  await page.mouse.move(box.x + 700, gy); await page.mouse.down();
  await page.mouse.move(box.x + 700, box.y + 6, { steps: 6 }); await page.mouse.up();
  expect(await guides(page)).toHaveLength(0);
  await page.keyboard.press('Control+z');
  expect(await guides(page)).toHaveLength(1);

  // Locked guides cannot be grabbed.
  await editor(page, 'store.toggleLockGuides();');
  await page.mouse.move(box.x + 700, gy); await page.mouse.down();
  await page.mouse.move(box.x + 700, box.y + 6, { steps: 4 }); await page.mouse.up();
  expect(await guides(page)).toHaveLength(1);
  await editor(page, 'store.clearGuides();');
  expect(await guides(page)).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('guides from selection, hide/show and save round trip', async ({ page }) => {
  await open(page);
  const id = await add(page, "model.createRect(200,150,160,110,{fill:'#c9a27e',stroke:null,strokeWidth:0})");
  await editor(page, 'store.select([arg]); store.guidesFromSelection();', id);
  expect(await guides(page)).toHaveLength(4);
  await page.keyboard.press('Control+;');
  await expect(page.locator('.ruler-guide')).toHaveCount(0);
  await page.keyboard.press('Control+;');
  await expect(page.locator('.ruler-guide')).toHaveCount(4);
  const copy = await editor(page, 'return JSON.parse(JSON.stringify(store.doc.peek())).guides.length;');
  expect(copy).toBe(4);
});
