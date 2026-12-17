import { test, expect } from '@playwright/test';
import { add, open, at, editor, select, useTool } from './helpers.js';

const points = (page, id) => editor(page, 'return store.pathOf(arg).points;', id);

test('Direct Selection: dragging a segment bends the curve', async ({ page }) => {
  await open(page);
  const id = await add(page, "model.createRect(200,150,200,120,{fill:'#e0a070',stroke:'#222',strokeWidth:2})");
  await select(page, [id]);
  await useTool(page, 'directSelect');
  const [x1, y1] = await at(page, 300, 150), [x2, y2] = await at(page, 300, 100);
  await page.mouse.move(x1, y1); await page.mouse.down();
  await page.mouse.move(x2, (y1 + y2) / 2, { steps: 3 }); await page.mouse.move(x2, y2, { steps: 3 });
  await page.mouse.up();
  const pts = await points(page, id);
  expect(pts.filter((p) => p.outHandle || p.inHandle).length).toBeGreaterThanOrEqual(2);
  // corners unchanged
  expect(pts.some((p) => Math.abs(p.x - 200) < 0.5 && Math.abs(p.y - 150) < 0.5)).toBe(true);
  const top = pts.find((p) => Math.abs(p.x - 200) < 0.5 && Math.abs(p.y - 150) < 0.5);
  expect(top.outHandle.y).toBeLessThan(140);
  await page.keyboard.press('Control+z');
  expect((await points(page, id)).some((p) => p.outHandle)).toBe(false);
});
