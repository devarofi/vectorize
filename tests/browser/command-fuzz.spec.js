import { test, expect } from '@playwright/test';
import { add, open, editor, select } from './helpers.js';

const MENUS = ['File', 'Edit', 'Object', 'Type', 'Select', 'Effect', 'View', 'Window', 'Help'];
const bad = (doc) => JSON.stringify(doc, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? '__BAD__' : v)).includes('__BAD__');
const SKIP = /^(open-json|import-svg|new)$/;

async function seed(page) {
  const a = await add(page, "model.createRect(200,150,160,110,{fill:'#c9a27e',stroke:'#333',strokeWidth:3})");
  const b = await add(page, "model.createEllipse({x:300,y:170,width:140,height:100},{fill:'#7ea2c9',stroke:null,strokeWidth:0})");
  const c = await add(page, "model.createPath([{x:240,y:330},{x:320,y:300},{x:400,y:360},{x:300,y:420}],{closed:true},{fill:'#9ec97e',stroke:'#222',strokeWidth:2})");
  return [a, b, c];
}

for (const menu of MENUS) {
  test(`every enabled "${menu}" menu command runs without errors (1, 2 and 3 objects selected)`, async ({ page }) => {
    test.setTimeout(240000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    page.on('filechooser', () => {});
    await open(page);
    await page.goto(page.url()); // fresh
    await open(page);
    await page.locator(`[data-menu="${menu}"]`).click();
    const commands = await page.locator('#menu-popover [data-command]:not([disabled])').evaluateAll((els) => els.map((el) => el.dataset.command));
    await page.keyboard.press('Escape');
    for (const command of commands) {
      if (SKIP.test(command)) continue;
      for (const count of [1, 2, 3]) {
        await open(page);
        const ids = await seed(page);
        await select(page, ids.slice(0, count));
        await page.locator(`[data-menu="${menu}"]`).click();
        const item = page.locator(`#menu-popover [data-command="${command}"]`);
        if (!(await item.count()) || (await item.isDisabled())) { await page.keyboard.press('Escape'); continue; }
        await item.click();
        await page.waitForTimeout(40);
        const doc = await editor(page, 'return store.doc.peek();');
        expect(errors, `${menu}/${command} x${count}: ${errors.join(' | ')}`).toEqual([]);
        expect(bad(doc), `${menu}/${command} x${count} produced NaN`).toBe(false);
        await page.keyboard.press('Control+z'); await page.keyboard.press('Control+y'); await page.keyboard.press('Control+z');
        expect(errors, `${menu}/${command} undo/redo: ${errors.join(' | ')}`).toEqual([]);
      }
    }
  });
}
