import { test, expect } from '@playwright/test';
import { add, at, click, open, useTool } from './helpers.js';

const line = '#editor-canvas .selection-path';
const anchors = '#editor-canvas .selection-anchor';
const rect = "model.createRect(100, 100, 120, 80)";

test('each selected object is traced along its own path', async ({ page }) => {
  await open(page);
  await add(page, rect);
  await add(page, "model.createEllipse({ x: 340, y: 160, width: 120, height: 80 })");
  await expect(page.locator(line)).toHaveCount(0);
  await click(page, 160, 140);
  await expect(page.locator(anchors)).toHaveCount(4);
  expect(await page.locator(line).getAttribute('d')).not.toContain('C');
  await click(page, 400, 200, ['Shift']);
  await expect(page.locator(anchors)).toHaveCount(8);
  expect(await page.locator(line).getAttribute('d')).toContain('C');
});

test('the trace stays on the shape while dragging and after release', async ({ page }) => {
  await open(page);
  await add(page, rect);
  await click(page, 160, 140);
  // The outline is rebuilt on every redraw, so a read can land between two builds: report NaN and let the poll retry.
  const x = async (selector) => (await page.locator(selector).boundingBox({ timeout: 1000 }).catch(() => null))?.x ?? Number.NaN;
  const shape = '#editor-canvas g.scene [data-id]';
  await expect.poll(() => x(line)).not.toBeNaN();
  const before = await x(line);
  await page.mouse.move(...await at(page, 160, 140));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 260, 140), { steps: 5 });
  // The last pointer position (+100 world units at 0.55 scale) is drawn at once.
  await expect.poll(async () => (await x(shape)) - before, { timeout: 1500 }).toBeGreaterThan(50);
  await expect.poll(async () => Math.abs((await x(line)) - (await x(shape)))).toBeLessThan(2);
  await page.mouse.up();
  await expect.poll(async () => (await x(line)) - before).toBeGreaterThan(50);
  await expect.poll(async () => Math.abs((await x(line)) - (await x(shape)))).toBeLessThan(2);
});

test('path tools keep the line and use their own anchors', async ({ page }) => {
  await open(page);
  await add(page, rect);
  await click(page, 160, 140);
  await useTool(page, 'directSelect');
  await click(page, 160, 140);
  await expect(page.locator(line)).toHaveCount(1);
  await expect(page.locator(anchors)).toHaveCount(0);
});
