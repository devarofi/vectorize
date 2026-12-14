import { test, expect } from '@playwright/test';
import { open, add, click, drag, at, editor, shapes, useTool } from '../helpers.js';

const data = (page, key) => editor(page, 'return store.doc.peek()[arg];', key);
const reload = (page) => editor(page, 'return Boolean(model.validateDocument(JSON.parse(JSON.stringify(store.doc.peek()))));');
const bounds = (page) => editor(page, 'return model.shapeBounds(model.allShapes(store.doc.peek())[0]);');

test.beforeEach(async ({ page }) => { await open(page); });

test('artboard adds, moves, exports and deletes artboards', async ({ page }) => {
  await useTool(page, 'artboard');
  await drag(page, [1300, 100], [1420, 260]);
  let boards = await data(page, 'artboards');
  expect(boards).toHaveLength(2);
  await expect(page.locator('#editor-canvas .extra-artboards rect')).toHaveCount(1);
  await drag(page, [1350, 150], [1350, 200]);
  boards = await data(page, 'artboards');
  expect(Math.abs(boards[1].y - 150)).toBeLessThan(3);
  const download = page.waitForEvent('download');
  await page.mouse.dblclick(...await at(page, 1350, 200));
  expect((await download).suggestedFilename()).toBe('Artboard 2.svg');
  expect(await reload(page)).toBe(true);
  await page.keyboard.press('Delete');
  expect(await data(page, 'artboards')).toHaveLength(1);
});

test('slice draws a slice', async ({ page }) => {
  await useTool(page, 'slice');
  await drag(page, [100, 100], [300, 200]);
  const [slice] = await data(page, 'slices');
  expect(Math.abs(slice.width - 200)).toBeLessThan(3);
  await expect(page.locator('.tool-overlay rect')).toHaveCount(1);
  expect(await reload(page)).toBe(true);
});

test('sliceSelection resizes, exports and deletes a slice', async ({ page }) => {
  await useTool(page, 'slice');
  await drag(page, [100, 100], [300, 200]);
  await useTool(page, 'sliceSelection');
  await drag(page, [200, 150], [220, 150]);
  let [slice] = await data(page, 'slices');
  expect(Math.abs(slice.x - 120)).toBeLessThan(3);
  await drag(page, [320, 200], [360, 260]);
  [slice] = await data(page, 'slices');
  expect(Math.abs(slice.width - 240)).toBeLessThan(3);
  const download = page.waitForEvent('download');
  await page.mouse.dblclick(...await at(page, 200, 150));
  expect((await download).suggestedFilename()).toBe('Slice 1.svg');
  await page.keyboard.press('Delete');
  expect(await data(page, 'slices')).toHaveLength(0);
});

test('measure reports distance and angle without changing the document', async ({ page }) => {
  const before = await data(page, 'layers');
  await useTool(page, 'measure');
  await drag(page, [100, 300], [400, 300]);
  await expect(page.locator('.tool-overlay text')).toContainText(/D 30\d|D 29\d/);
  expect(await data(page, 'layers')).toEqual(before);
});

test('perspectiveGrid adds a grid, moves a vanishing point and removes it', async ({ page }) => {
  await useTool(page, 'perspectiveGrid');
  await click(page, 400, 400);
  let grid = await data(page, 'perspective');
  await drag(page, [grid.left.x, grid.left.y], [grid.left.x + 40, grid.left.y + 30]);
  grid = await data(page, 'perspective');
  expect(Math.abs(grid.left.y - grid.right.y)).toBeLessThan(0.01);
  expect(Math.abs(grid.left.y - 350)).toBeLessThan(3);
  expect(await reload(page)).toBe(true);
  await page.keyboard.press('Delete');
  expect(await data(page, 'perspective')).toBeUndefined();
});

test('perspectiveSelection puts an object on a wall and keeps it there', async ({ page }) => {
  await add(page, 'model.createRect(720, 450, 120, 120)');
  await useTool(page, 'perspectiveSelection');
  await drag(page, [780, 510], [900, 500]);
  let [shape] = await shapes(page);
  expect(shape.kind).toBe('path');
  const ys = shape.geometry.points.map((p) => p.y);
  const xs = shape.geometry.points.map((p) => p.x);
  const heightAt = (x) => { const near = shape.geometry.points.filter((p) => Math.abs(p.x - x) < 1).map((p) => p.y); return Math.max(...near) - Math.min(...near); };
  // The edge nearer the vanishing point is shorter.
  expect(heightAt(Math.max(...xs))).toBeLessThan(heightAt(Math.min(...xs)) - 2);
  expect(ys.length).toBeGreaterThan(3);
  const far = (await bounds(page)).width;
  const centre = await bounds(page);
  await drag(page, [centre.x + centre.width / 2, centre.y + centre.height / 2], [centre.x + centre.width / 2 + 200, centre.y + centre.height / 2]);
  [shape] = await shapes(page);
  expect((await bounds(page)).width).toBeLessThan(far);
  expect(shape.perspective.side).toBe(1);
  expect(await reload(page)).toBe(true);
});
