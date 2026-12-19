import { test, expect } from '@playwright/test';
import { add, at, editor, open } from './helpers.js';

test('rotate view: commands rotate the scene and clicking still hits the right object', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const id = await add(page, "model.createRect(300,200,120,80,{fill:'#c33'})");
  for (let i = 0; i < 3; i += 1) await page.evaluate(() => window.vectorizeEditor.runCommand('rotate-view-cw'));
  await page.mouse.move(700, 500);
  await expect(page.locator('#editor-canvas g.scene')).toHaveAttribute('transform', /rotate\(45 /);
  await expect(page.locator('#zoom-label')).toContainText('∠45°');
  const [sx, sy] = await at(page, 360, 240);
  await page.mouse.click(sx, sy);
  expect(await editor(page, 'return store.selection.peek();')).toEqual([id]);
  await page.screenshot({ path: '/tmp/rotate-view.png' });
  await page.evaluate(() => window.vectorizeEditor.runCommand('rotate-view-reset'));
  await expect(page.locator('#editor-canvas g.scene')).not.toHaveAttribute('transform', /rotate/);
  expect(errors).toEqual([]);
});
