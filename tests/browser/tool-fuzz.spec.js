import { test, expect } from '@playwright/test';
import { add, open, at, editor, select } from './helpers.js';

const TOOLS = await (async () => {
  const { toolFamilies } = await import('../../src/engine/toolCatalog.js');
  return toolFamilies.flatMap((f) => f.tools.map((t) => t.id));
})();

const bad = (doc) => JSON.stringify(doc, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? '__BAD__' : v)).includes('__BAD__');

for (const tool of TOOLS) {
  test(`tool "${tool}" survives drag/click/modifier gestures without errors or invalid geometry`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page);
    const a = await add(page, "model.createRect(200,150,160,110,{fill:'#c9a27e',stroke:'#333',strokeWidth:3})");
    const b = await add(page, "model.createEllipse({x:380,y:170,width:140,height:100},{fill:'#7ea2c9',stroke:null,strokeWidth:0})");
    const c = await add(page, "model.createPath([{x:240,y:330},{x:320,y:300},{x:400,y:360},{x:300,y:420}],{closed:true},{fill:'#9ec97e',stroke:'#222',strokeWidth:2})");
    await select(page, [a, b, c]);
    await editor(page, 'store.setActiveTool(arg);', tool);
    const [x1, y1] = await at(page, 260, 200), [x2, y2] = await at(page, 420, 320), [x3, y3] = await at(page, 330, 380);
    for (const mods of [[], ['Shift'], ['Alt'], ['Control']]) {
      for (const m of mods) await page.keyboard.down(m);
      await page.mouse.move(x1, y1); await page.mouse.down();
      await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 3 }); await page.mouse.move(x2, y2, { steps: 3 });
      await page.mouse.up();
      await page.mouse.click(x3, y3);
      await page.mouse.dblclick(x3, y3);
      for (const m of mods) await page.keyboard.up(m);
    }
    await page.keyboard.press('Escape');
    await page.keyboard.press('Enter');
    await page.mouse.move(x1, y1);
    const doc = await editor(page, 'return store.doc.peek();');
    expect(errors, errors.join('\n')).toEqual([]);
    expect(bad(doc), 'document contains NaN/Infinity').toBe(false);
    // Undo everything must also be safe.
    for (let i = 0; i < 12; i += 1) await page.keyboard.press('Control+z');
    expect(errors, errors.join('\n')).toEqual([]);
  });
}
