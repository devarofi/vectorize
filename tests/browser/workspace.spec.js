import { test, expect } from '@playwright/test';
import { add, open, editor } from './helpers.js';

test('layer search, info panel, navigator and tabs', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const id = await add(page, "model.createRect(100,100,200,100,{fill:'#9c9'})");
  await editor(page, "store.renameShape(arg, 'Needle'); store.select([arg]);", id);
  await add(page, "model.createRect(400,100,50,50,{fill:'#c99'})");
  await page.mouse.move(700, 500);
  await page.evaluate(() => window.vectorizeEditor.runCommand('panel-layers'));
  await page.locator('#layer-search').fill('needle');
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(1);
  await page.locator('#layer-search').fill('');
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(2);

  await editor(page, 'store.select([arg]);', id);
  await page.evaluate(() => window.vectorizeEditor.runCommand('panel-assets'));
  await page.mouse.move(700, 500);
  await expect(page.locator('#info-x')).not.toHaveText('–');
  await expect(page.locator('#info-w')).toHaveText('200');

  await expect(page.locator('#navigator #nav-view')).toHaveCount(1);

  await page.locator('#open-doc-new').click();
  await expect(page.locator('#open-docs .open-doc')).toHaveCount(2);
  expect(await editor(page, 'return model.allShapes(store.doc.peek()).length;')).toBe(0);
  await page.locator('[data-tab-select="0"]').click();
  expect(await editor(page, 'return model.allShapes(store.doc.peek()).length;')).toBe(2);
  expect(errors).toEqual([]);
});

test('autosave writes the document and Restore brings it back', async ({ page }) => {
  await open(page);
  await add(page, "model.createRect(10,10,40,40,{fill:'#123456'})");
  await page.waitForFunction(() => !!localStorage.getItem('vectorize.autosave'), null, { timeout: 8000 });
  await editor(page, 'store.newDocument();');
  expect(await editor(page, 'return model.allShapes(store.doc.peek()).length;')).toBe(0);
  await page.evaluate(() => window.vectorizeEditor.runCommand('restore-autosave'));
  expect(await editor(page, 'return model.allShapes(store.doc.peek()).length;')).toBe(1);
});

test('custom shortcut editor assigns, triggers, rejects reserved keys and persists', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await page.evaluate(() => window.vectorizeEditor.runCommand('panel-assets'));
  await page.locator('#shortcut-command').selectOption('view-outline');
  await page.locator('#shortcut-record').click();
  await page.keyboard.press('Alt+Shift+O');
  await expect(page.locator('#shortcut-combo')).toHaveText('Alt+Shift+O');
  await page.locator('#shortcut-add').click();
  await expect(page.locator('#shortcut-list kbd')).toHaveText('Alt+Shift+O');
  await page.mouse.move(700, 500);
  await page.keyboard.press('Alt+Shift+O');
  await expect(page.locator('#editor-canvas')).toHaveClass(/view-outline/);
  expect(await page.evaluate(() => localStorage.getItem('vectorize.shortcuts'))).toContain('Alt+Shift+O');

  await page.locator('#shortcut-record').click();
  await page.keyboard.press('Control+Z');
  await page.locator('#shortcut-add').click();
  await expect(page.locator('#shortcut-error')).toContainText('reserved');
  await page.locator('[data-shortcut-remove]').click();
  await expect(page.locator('#shortcut-list kbd')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('tool keys can be rebound, workspaces switch, artboard navigator steps', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await page.evaluate(() => window.vectorizeEditor.runCommand('panel-assets'));
  await page.locator('#toolkey-tool').selectOption('ellipse');
  await page.locator('#toolkey-record').click();
  await page.keyboard.press('G');
  await page.locator('#toolkey-add').click();
  await page.mouse.move(700, 500);
  await page.keyboard.press('g');
  expect(await editor(page, 'return store.activeTool.peek();')).toBe('ellipse');
  await page.keyboard.press('v');
  await page.keyboard.press('l'); // old default for Ellipse is now unbound
  expect(await editor(page, 'return store.activeTool.peek();')).toBe('select');
  await page.locator('#toolkey-reset').click();
  await page.keyboard.press('l');
  expect(await editor(page, 'return store.activeTool.peek();')).toBe('ellipse');

  await page.locator('#workspace-select').selectOption('p:Wireframe');
  await page.locator('#workspace-apply').click();
  await expect(page.locator('#editor-canvas')).toHaveClass(/view-outline/);
  await page.evaluate(() => window.vectorizeEditor.runCommand('panel-assets'));
  await page.locator('#workspace-select').selectOption('p:Essentials');
  await page.locator('#workspace-apply').click();
  await expect(page.locator('#editor-canvas')).not.toHaveClass(/view-outline/);
  await page.evaluate(() => window.vectorizeEditor.runCommand('panel-assets'));
  await page.locator('#workspace-name').fill('Mine');
  await page.locator('#workspace-save').click();
  await expect(page.locator('#workspace-select option', { hasText: 'Mine' })).toHaveCount(1);

  await editor(page, 'const d = store.doc.peek(); store.replaceDocument({ ...d, artboards: [{ id: "a1", name: "A", x: 0, y: 0, width: 400, height: 300 }, { id: "a2", name: "B", x: 600, y: 0, width: 500, height: 300 }] });');
  await page.locator('#artboard-next').click();
  await expect(page.locator('#artboard-size')).toContainText('2/2');
  await page.locator('#artboard-prev').click();
  await expect(page.locator('#artboard-size')).toContainText('1/2');
  expect(errors).toEqual([]);
});
