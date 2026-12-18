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
