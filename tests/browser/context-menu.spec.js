import { test, expect } from '@playwright/test';
import { open, add, editor, at, useTool, select } from './helpers.js';

const rect = (x, y) => `model.createRect(${x},${y},80,60,{fill:'#4f8ef7'})`;
const menu = (page) => page.locator('.context-menu').first();
const item = (page, label) => page.locator('.context-menu-item', { hasText: label }).first();

test('right-click on empty canvas opens the canvas menu and suppresses the native menu', async ({ page }) => {
  await open(page);
  const [x, y] = await at(page, 900, 700);
  await page.mouse.click(x, y, { button: 'right' });
  await expect(menu(page)).toBeVisible();
  await expect(item(page, 'Select All')).toBeVisible();
  await expect(item(page, 'Rulers')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
});

test('right-click selects an unselected object, keeps an existing multi-selection, and runs commands', async ({ page }) => {
  await open(page);
  const a = await add(page, rect(100, 100));
  const b = await add(page, rect(300, 100));
  await useTool(page, 'select');
  const [ax, ay] = await at(page, 140, 130);
  await page.mouse.click(ax, ay, { button: 'right' });
  expect(await editor(page, 'return store.selection.peek()')).toEqual([a]);
  await expect(item(page, 'Cut')).toBeVisible();
  await expect(item(page, 'Pathfinder')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await select(page, [a, b]);
  const [bx, by] = await at(page, 340, 130);
  await page.mouse.click(bx, by, { button: 'right' });
  expect((await editor(page, 'return store.selection.peek()')).length).toBe(2);
  await expect(item(page, 'Pathfinder')).toBeVisible();
  await item(page, 'Group').click();
  await expect(menu(page)).toHaveCount(0);
  expect(await editor(page, 'return store.doc.peek().layers[0].shapes.filter((s) => s.kind === "group").length')).toBe(1);
});

test('submenus open on hover and with the keyboard; items run and the menu closes', async ({ page }) => {
  await open(page);
  await add(page, rect(100, 100));
  await useTool(page, 'select');
  const [x, y] = await at(page, 140, 130);
  await page.mouse.click(x, y, { button: 'right' });
  await item(page, 'Arrange').hover();
  await expect(item(page, 'Send to Back')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.mouse.click(x, y, { button: 'right' });
  await page.keyboard.press('ArrowDown');
  const first = await page.locator('.context-menu-item.active').first().innerText();
  expect(first.length).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
});

test('menu stays inside the viewport near the bottom-right edge', async ({ page }) => {
  await open(page);
  const size = page.viewportSize();
  await page.mouse.click(size.width - 400, size.height - 60, { button: 'right' });
  await expect(menu(page)).toBeVisible();
  const box = await menu(page).boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
});

test('layer row menu offers layer actions', async ({ page }) => {
  await open(page);
  await editor(page, 'window.vectorizeEditor.runCommand("panel-layers"); return 1');
  await page.locator('.layer-list-row').first().click({ button: 'right' });
  await expect(item(page, 'New Layer')).toBeVisible();
  await item(page, 'New Layer').click();
  expect(await editor(page, 'return store.doc.peek().layers.length')).toBe(2);
});

test('anchor menu appears for picked anchors with Direct Selection', async ({ page }) => {
  await open(page);
  const id = await add(page, "model.createPath([{x:100,y:100},{x:200,y:100},{x:200,y:180}],{closed:true},{fill:'#8ab'})");
  await useTool(page, 'directSelect');
  await editor(page, 'store.select([arg]); store.selectAnchors(arg, [0, 1]); return 1', id);
  const [x, y] = await at(page, 100, 100);
  await page.mouse.click(x, y, { button: 'right' });
  await expect(page.locator('.context-menu-header').first()).toContainText('anchors selected');
  await item(page, 'Delete Anchor Points').click();
  expect(await editor(page, 'return store.anchorCount()')).toBe(0);
});
