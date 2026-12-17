import { test, expect } from '@playwright/test';
import { add, open, editor, select } from './helpers.js';

test('Add fur covers a shape with clipped, tapered hairs in one undo step', async ({ page }) => {
  await open(page);
  const id = await add(page, "model.createRect(200,150,240,180,{fill:'#c9a27e',stroke:null,strokeWidth:0})");
  await select(page, [id]);
  await page.mouse.move(700, 500);
  await expect(page.locator('#fur-apply')).toBeVisible();
  await page.locator('#fur-count').fill('150'); await page.locator('#fur-count').dispatchEvent('change');
  await page.locator('#fur-apply').click();
  const info = await editor(page, 'const g = store.getSelectedShapes()[0]; return { kind: g.kind, clip: g.clip, n: g.children.length, widths: !!g.children[0].geometry.widths };');
  expect(info).toMatchObject({ kind: 'group', clip: true, n: 151, widths: true });
  await expect(page.locator('#canvas, svg').first()).toBeVisible();
  await page.keyboard.press('Control+z');
  expect(await editor(page, 'return store.doc.peek().layers.flatMap((l) => l.shapes).length;')).toBe(1);
});
