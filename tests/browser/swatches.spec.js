import { test, expect } from '@playwright/test';
import { add, open, editor } from './helpers.js';

test('global swatches stay linked, libraries and groups render', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await page.evaluate(() => window.vectorizeEditor.runCommand('panel-assets'));
  await page.locator('#swatch-library').selectOption('Pastel');
  await page.locator('#swatch-library-add').click();
  await expect(page.locator('.swatch-group-title', { hasText: 'Pastel' })).toHaveCount(1);

  const a = await add(page, "model.createRect(10,10,50,50,{fill:'#000000'})");
  const b = await add(page, "model.createRect(100,10,50,50,{fill:'#000000'})");
  await page.locator('#custom-swatch-global').check();
  await page.locator('#custom-swatch-name').fill('Brand');
  await page.locator('#custom-swatch-color').fill('#ff0000');
  await page.locator('#add-custom-swatch').click();
  for (const id of [a, b]) {
    await editor(page, 'store.select([arg]);', id);
    await page.locator('[data-custom-swatch-use]', { hasText: 'Brand' }).click();
  }
  expect(await editor(page, 'return store.doc.peek().layers[0].shapes.slice(-2).map((s) => s.style.fill);')).toEqual(['#ff0000', '#ff0000']);
  await page.locator('[data-global-edit]').first().fill('#0000ff');
  expect(await editor(page, 'return store.doc.peek().layers[0].shapes.slice(-2).map((s) => s.style.fill);')).toEqual(['#0000ff', '#0000ff']);
  expect(errors).toEqual([]);
});
