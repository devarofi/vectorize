import { test, expect } from '@playwright/test';
import { add, open, select, editor } from './helpers.js';

test('blur and shadow fields change what is drawn and exported', async ({ page }) => {
  await open(page);
  const id = await add(page, "model.createEllipse({x:200,y:150,width:200,height:200},{fill:'#e0a070'})");
  await select(page, [id]);
  await page.mouse.move(700, 500);
  await expect(page.locator('#prop-blur')).toBeEnabled();
  await page.locator('#prop-blur').fill('12'); await page.locator('#prop-blur').dispatchEvent('change');
  const node = page.locator(`#editor-canvas [data-id="${id}"]`);
  await expect.poll(() => node.getAttribute('style')).toContain('blur(12px)');
  await page.locator('#prop-shadow-y').fill('10'); await page.locator('#prop-shadow-y').dispatchEvent('change');
  await page.locator('#prop-shadow-blur').fill('6'); await page.locator('#prop-shadow-blur').dispatchEvent('change');
  await expect.poll(() => node.getAttribute('style')).toContain('drop-shadow(0px 10px 6px');
  const svg = await editor(page, 'const { exportSvg } = await import("/src/core/svgExport.js"); return exportSvg(store.doc.peek());');
  expect(svg).toContain('blur(12px)');
  for (let i = 0; i < 3; i += 1) { await page.locator('#undo').click(); await page.waitForTimeout(150); }
  await expect.poll(() => node.getAttribute('style')).not.toContain('blur');
});
