import { test, expect } from '@playwright/test';
import { open, add, at, click, drag, editor, shapes, useTool } from '../helpers.js';

const RECT = 'model.createRect(200, 200, 100, 60)';
const boxes = (page) => editor(page, 'return model.allShapes(store.doc.peek()).map((s) => model.shapeBounds(s));');
const close = (value, wanted) => expect(Math.abs(value - wanted)).toBeLessThan(3);

test.beforeEach(async ({ page }) => { await open(page); });

test('rotate turns the selection about its centre', async ({ page }) => {
  await add(page, RECT, { select: true });
  await useTool(page, 'rotate');
  await drag(page, [350, 230], [250, 330]);
  const [box] = await boxes(page);
  close(box.width, 60); close(box.height, 100); close(box.x, 220);
});

test('reflect mirrors across a dragged axis and Alt copies', async ({ page }) => {
  await add(page, 'model.createPath([{x:200,y:200},{x:300,y:200},{x:200,y:300}], {closed:true})', { select: true });
  await useTool(page, 'reflect');
  await click(page, 320, 200);
  await page.keyboard.down('Alt');
  await drag(page, [320, 260], [320, 330]);
  await page.keyboard.up('Alt');
  const all = await boxes(page);
  expect(all).toHaveLength(2);
  close(all[1].x, 340);
});

test('scale drags from the pivot', async ({ page }) => {
  await add(page, RECT, { select: true });
  await useTool(page, 'scale');
  await drag(page, [300, 260], [350, 290]);
  const [box] = await boxes(page);
  close(box.width, 200); close(box.height, 120); close(box.x, 150);
});

test('shear slants the selection', async ({ page }) => {
  await add(page, RECT, { select: true });
  await useTool(page, 'shear');
  await drag(page, [250, 260], [280, 260]);
  const [box] = await boxes(page);
  close(box.width, 160); close(box.height, 60);
});

test('freeTransform resizes by a handle and distorts with Ctrl', async ({ page }) => {
  await add(page, RECT, { select: true });
  await useTool(page, 'freeTransform');
  await drag(page, [300, 260], [400, 320]);
  let [box] = await boxes(page);
  close(box.width, 200); close(box.height, 120);
  await page.keyboard.down('Control');
  await drag(page, [400, 200], [360, 160]);
  await page.keyboard.up('Control');
  [box] = await boxes(page);
  close(box.y, 160); close(box.width, 200);
  expect((await shapes(page))[0].kind).toBe('path');
});

test('reshape pulls part of a path', async ({ page }) => {
  await add(page, 'model.createLine({x:100,y:200},{x:400,y:200})');
  await useTool(page, 'reshape');
  await drag(page, [250, 200], [250, 150]);
  const [path] = await shapes(page);
  expect(path.geometry.points).toHaveLength(3);
  close(path.geometry.points[1].y, 150); close(path.geometry.points[0].y, 200);
});

test('scissors opens a closed path and splits an open one', async ({ page }) => {
  await add(page, RECT);
  await useTool(page, 'scissors');
  await click(page, 250, 200);
  let all = await shapes(page);
  expect(all).toHaveLength(1);
  expect(all[0].geometry.closed).toBe(false);
  await click(page, 300, 230);
  all = await shapes(page);
  expect(all).toHaveLength(2);
});

test('knife splits a shape in two', async ({ page }) => {
  await add(page, RECT);
  await useTool(page, 'knife');
  await drag(page, [250, 160], [250, 300]);
  const all = await boxes(page);
  expect(all).toHaveLength(2);
  close(all[0].width + all[1].width, 100);
});

test('width makes a variable stroke and double-click resets it', async ({ page }) => {
  await add(page, 'model.createLine({x:100,y:200},{x:400,y:200})');
  await useTool(page, 'width');
  await drag(page, [250, 200], [250, 180]);
  let [path] = await shapes(page);
  close(path.geometry.widths[0].width, 40);
  await expect(page.locator('#editor-canvas g.scene g[data-id] path')).toHaveCount(2);
  expect(await editor(page, "const { exportSvg } = await import('/src/core/svgExport.js'); return exportSvg(store.doc.peek());")).toContain('<g opacity');
  await page.mouse.dblclick(...await at(page, 250, 200));
  [path] = await shapes(page);
  expect(path.geometry.widths).toBeUndefined();
});

for (const tool of ['warp', 'twirl', 'pucker', 'bloat', 'scallop', 'crystallize', 'wrinkle']) {
  test(`${tool} brush deforms the outline it touches, as one undo step`, async ({ page }) => {
    await add(page, RECT);
    await useTool(page, tool);
    const before = await shapes(page);
    await drag(page, [250, 195], [270, 180]);
    const [after] = await shapes(page);
    expect(after.kind).toBe('path');
    expect(after.geometry.points.length).toBeGreaterThan(4);
    expect(after.geometry.points.some((p) => 'done' in p)).toBe(false);
    // Some point must have left the original rectangle outline.
    const off = after.geometry.points.map((p) => Math.min(Math.abs(p.x - 200), Math.abs(p.x - 300), Math.abs(p.y - 200), Math.abs(p.y - 260)));
    expect(Math.max(...off)).toBeGreaterThan(0.5);
    await editor(page, 'store.undo();');
    expect(await shapes(page)).toEqual(before);
  });
}
