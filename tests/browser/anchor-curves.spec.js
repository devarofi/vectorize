import { test, expect } from '@playwright/test';
import { add, open, at, editor, select, useTool } from './helpers.js';

async function drag(page, from, to, key) {
  const [x1, y1] = await at(page, ...from), [x2, y2] = await at(page, ...to);
  if (key) await page.keyboard.down(key);
  await page.mouse.move(x1, y1); await page.mouse.down();
  await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 3 }); await page.mouse.move(x2, y2, { steps: 3 });
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
}
const points = (page, id) => editor(page, 'return store.pathOf(arg).points;', id);

async function setup(page) {
  await open(page);
  const id = await add(page, "model.createRect(200,150,200,120,{fill:'#e0a070',stroke:'#222',strokeWidth:2})");
  await select(page, [id]);
  await useTool(page, 'directSelect');
  await page.mouse.move(900, 500); await page.waitForTimeout(200);
  return id;
}

test.describe('anchor points and Bézier handles', () => {
  test('dragging a corner of a rectangle reshapes it (it becomes a path)', async ({ page }) => {
    const id = await setup(page);
    await drag(page, [400, 150], [460, 120]);
    const pts = await points(page, id);
    expect(pts.some((p) => Math.abs(p.x - 460) < 1 && Math.abs(p.y - 120) < 1)).toBe(true);
    expect(await editor(page, 'return model.findShape(store.doc.peek(), arg).shape.kind;', id)).toBe('path');
  });

  test('clicking an anchor selects it and Smooth gives it handles that stay in a line', async ({ page }) => {
    const id = await setup(page);
    await drag(page, [400, 150], [400, 150]); // click
    await expect(page.locator('#anchor-options')).toBeVisible();
    await page.locator('[data-anchor-mode="smooth"]').click();
    const pts = await points(page, id);
    const a = pts.find((p) => Math.abs(p.x - 400) < 1 && Math.abs(p.y - 150) < 1);
    expect(a.inHandle && a.outHandle).toBeTruthy();
    const cross = (a.inHandle.x - a.x) * (a.outHandle.y - a.y) - (a.inHandle.y - a.y) * (a.outHandle.x - a.x);
    expect(Math.abs(cross)).toBeLessThan(1e-3);
  });

  test('dragging a handle of a smooth point bends the curve and swings the other handle', async ({ page }) => {
    const id = await setup(page);
    await drag(page, [400, 150], [400, 150]);
    await page.locator('[data-anchor-mode="smooth"]').click();
    await page.mouse.move(900, 500); await page.waitForTimeout(200);
    let a = (await points(page, id)).find((p) => Math.abs(p.x - 400) < 1 && Math.abs(p.y - 150) < 1);
    const outBefore = { ...a.outHandle }, inLen = Math.hypot(a.inHandle.x - a.x, a.inHandle.y - a.y);
    await drag(page, [a.outHandle.x, a.outHandle.y], [a.x + 10, a.y + 70]);
    a = (await points(page, id)).find((p) => Math.abs(p.x - 400) < 1 && Math.abs(p.y - 150) < 1);
    expect(a.outHandle.y).toBeGreaterThan(outBefore.y + 20);
    expect(Math.hypot(a.inHandle.x - a.x, a.inHandle.y - a.y)).toBeCloseTo(inLen, 1);
  });

  test('Alt-dragging a handle breaks symmetry so only one side curves', async ({ page }) => {
    const id = await setup(page);
    await drag(page, [400, 150], [400, 150]);
    await page.locator('[data-anchor-mode="symmetric"]').click();
    await page.mouse.move(900, 500); await page.waitForTimeout(200);
    let a = (await points(page, id)).find((p) => Math.abs(p.x - 400) < 1 && Math.abs(p.y - 150) < 1);
    const inBefore = { ...a.inHandle };
    await drag(page, [a.outHandle.x, a.outHandle.y], [a.x + 60, a.y + 60], 'Alt');
    a = (await points(page, id)).find((p) => Math.abs(p.x - 400) < 1 && Math.abs(p.y - 150) < 1);
    expect(a.inHandle).toEqual(inBefore);
    expect(a.mode).toBe('cusp');
  });

  test('Corner removes the handles again, and each change is one undo step', async ({ page }) => {
    const id = await setup(page);
    await drag(page, [400, 150], [400, 150]);
    await page.locator('[data-anchor-mode="smooth"]').click();
    await page.locator('[data-anchor-mode="corner"]').click();
    let a = (await points(page, id)).find((p) => Math.abs(p.x - 400) < 1 && Math.abs(p.y - 150) < 1);
    expect(a.inHandle).toBeUndefined();
    await page.locator('#undo').click();
    a = (await points(page, id)).find((p) => Math.abs(p.x - 400) < 1 && Math.abs(p.y - 150) < 1);
    expect(a.inHandle).toBeTruthy();
  });

  test('Shift-click picks several anchors and one drag moves them together', async ({ page }) => {
    const id = await setup(page);
    await drag(page, [400, 150], [400, 150]);
    await drag(page, [400, 270], [400, 270], 'Shift');
    await drag(page, [400, 270], [440, 270]);
    const pts = await points(page, id);
    expect(pts.filter((p) => Math.abs(p.x - 440) < 1).length).toBe(2);
  });

  test('dragging a box on empty canvas picks the anchors inside it', async ({ page }) => {
    const id = await setup(page);
    await drag(page, [150, 100], [450, 210]); // covers the two top corners, not the bottom ones
    const picked = await editor(page, 'return store.selectedAnchors.peek();');
    expect(picked.shapeId).toBe(id);
    expect(picked.indices.length).toBe(2);
    await drag(page, [460, 120], [480, 140]); // still empty: a new box replaces the pick
    expect((await editor(page, 'return store.selectedAnchors.peek().indices.length;'))).toBe(0);
  });

  test('handles are shown only for the picked anchor and its neighbours', async ({ page }) => {
    const id = await setup(page);
    await editor(page, 'const s = store.pathOf(arg); const pts = s.points.map((p, i) => ({ ...p, inHandle: { x: p.x - 10, y: p.y }, outHandle: { x: p.x + 10, y: p.y } })); store.commitPathEdit(arg, pts, "handles");', id);
    await page.mouse.move(900, 500); await page.waitForTimeout(200);
    const total = await page.locator('#editor-canvas .path-handle').count();
    expect(total).toBe(8);
    await drag(page, [400, 150], [400, 150]);
    await page.mouse.move(900, 500); await page.waitForTimeout(200);
    expect(await page.locator('#editor-canvas .path-handle').count()).toBe(6); // 3 anchors x 2
  });
});
