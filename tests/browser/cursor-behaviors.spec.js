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

test('hover lights up the object under the pointer and clears when leaving', async ({ page }) => {
  await open(page);
  await add(page, "model.createRect(200,150,200,120,{fill:'#e0a070',stroke:'#222',strokeWidth:2})");
  await useTool(page, 'select');
  const [x, y] = await at(page, 300, 210);
  await page.mouse.move(x - 5, y - 5); await page.mouse.move(x, y);
  await expect(page.locator('.hover-path')).toHaveCount(1);
  expect(await page.locator('#editor-canvas').evaluate((el) => el.style.cursor)).toContain('svg');
  const [ox, oy] = await at(page, 700, 600);
  await page.mouse.move(ox, oy);
  await expect(page.locator('.hover-path')).toHaveCount(0);
});

test('Direct Selection labels anchors and paths; Pen shows add/delete cursors', async ({ page }) => {
  await open(page);
  const id = await add(page, "model.createRect(200,150,200,120,{fill:'#e0a070',stroke:'#222',strokeWidth:2})");
  await select(page, [id]);
  await useTool(page, 'directSelect');
  const [ax, ay] = await at(page, 200, 150);
  await page.mouse.move(ax + 30, ay + 30); await page.mouse.move(ax, ay);
  await expect(page.locator('.interaction-label')).toHaveText('anchor');
  const [sx, sy] = await at(page, 300, 150);
  await page.mouse.move(sx, sy);
  await expect(page.locator('.interaction-label')).toHaveText('path');
  await useTool(page, 'pen');
  await page.mouse.move(sx, sy + 20); await page.mouse.move(sx, sy);
  const cursor = () => page.locator('#editor-canvas').evaluate((el) => decodeURIComponent(el.style.cursor));
  expect(await cursor()).toContain("M20 19H26M23 16V22");
  await page.mouse.move(ax, ay + 20); await page.mouse.move(ax, ay);
  expect(await cursor()).toContain("M20 19H26'");
});

test('Space while drawing a rectangle moves it instead of resizing', async ({ page }) => {
  await open(page);
  await useTool(page, 'rect');
  const [x1, y1] = await at(page, 300, 200), [x2, y2] = await at(page, 400, 260), [x3, y3] = await at(page, 500, 360);
  await page.mouse.move(x1, y1); await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 3 });
  await page.keyboard.down('Space');
  await page.mouse.move(x3, y3, { steps: 3 });
  await page.keyboard.up('Space');
  await page.mouse.up();
  const box = await editor(page, 'const s = store.getSelectedShapes()[0]; return model.shapeBounds ? model.shapeBounds(s) : s.geometry;');
  expect(Math.round(box.width)).toBe(100);
  expect(Math.round(box.height)).toBe(60);
  expect(Math.round(box.x)).toBe(400);
});

test('wheel scrolls, Ctrl+wheel zooms', async ({ page }) => {
  await open(page);
  const vp = () => editor(page, 'const v = store.viewport.peek(); return { x: v.x ?? v.offsetX, y: v.y ?? v.offsetY, scale: v.scale };');
  const before = await vp();
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 120);
  const panned = await vp();
  expect(panned.scale).toBe(before.scale);
  expect(panned.x !== before.x || panned.y !== before.y).toBe(true);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -120);
  await page.keyboard.up('Control');
  expect((await vp()).scale).toBeGreaterThan(before.scale);
});

test('Alt+click on a path in Direct Selection picks all its anchors', async ({ page }) => {
  await open(page);
  const id = await add(page, "model.createRect(200,150,200,120,{fill:'#e0a070',stroke:'#222',strokeWidth:2})");
  await select(page, [id]);
  await useTool(page, 'directSelect');
  const [sx, sy] = await at(page, 300, 150);
  await page.keyboard.down('Alt');
  await page.mouse.click(sx, sy);
  await page.keyboard.up('Alt');
  expect(await editor(page, 'return store.selectedAnchors.peek().indices.length;')).toBe(4);
});

test('Eyedropper: click samples, Alt+click applies to another object', async ({ page }) => {
  await open(page);
  const a = await add(page, "model.createRect(100,100,100,80,{fill:'#ff0000',stroke:'#00ff00',strokeWidth:6})");
  const b = await add(page, "model.createRect(400,100,100,80,{fill:'#0000ff',stroke:null,strokeWidth:0})");
  await editor(page, 'store.clearSelection();');
  await useTool(page, 'eyedropper');
  const [ax, ay] = await at(page, 150, 140), [bx, by] = await at(page, 450, 140);
  await page.mouse.click(ax, ay);
  await editor(page, 'store.clearSelection();');
  await page.keyboard.down('Alt'); await page.mouse.click(bx, by); await page.keyboard.up('Alt');
  const fill = await editor(page, 'return model.findShape(store.doc.peek(), arg).shape.style.fill;', b);
  expect(fill.toLowerCase()).toBe('#ff0000');
});
