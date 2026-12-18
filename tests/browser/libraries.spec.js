import { test, expect } from '@playwright/test';
import { add, open, editor, select } from './helpers.js';

test('graphic styles: save from an object, apply to another, persist across reload', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const a = await add(page, "model.createRect(100,100,100,80,{fill:'#ff0000',stroke:'#00ff00',strokeWidth:6,opacity:0.5})");
  const b = await add(page, "model.createRect(300,100,100,80,{fill:'#0000ff',stroke:null,strokeWidth:0})");
  await editor(page, "window.vectorizeEditor.runCommand('panel-assets');");
  await select(page, [a]);
  await page.locator('#gstyle-name').fill('Neon');
  await page.locator('#gstyle-add').click();
  await expect(page.locator('#gstyle-list .library-name')).toHaveText('Neon');
  await select(page, [b]);
  await page.locator('#gstyle-list [data-apply]').click();
  const s = await editor(page, 'return model.findShape(store.doc.peek(), arg).shape.style;', b);
  expect(s).toMatchObject({ fill: '#ff0000', stroke: '#00ff00', strokeWidth: 6, opacity: 0.5 });
  await page.keyboard.press('Control+z');
  expect((await editor(page, 'return model.findShape(store.doc.peek(), arg).shape.style.fill;', b))).toBe('#0000ff');
  await page.reload();
  await editor(page, "window.vectorizeEditor.runCommand('panel-assets');");
  await expect(page.locator('#gstyle-list .library-name')).toHaveText('Neon');
  expect(errors).toEqual([]);
});

test('symbols: define, place instances, redefine updates all instances, break link', async ({ page }) => {
  await open(page);
  const a = await add(page, "model.createEllipse({x:100,y:100,width:60,height:60},{fill:'#ff0000',stroke:null,strokeWidth:0})");
  await editor(page, 'store.select([arg]); store.makeSymbol("Dot");', a);
  const id = await editor(page, 'return store.symbols.peek()[0].id;');
  await editor(page, 'store.placeSymbol(arg, {x: 400, y: 300}); store.placeSymbol(arg, {x: 600, y: 300});', id);
  const count = () => editor(page, 'const all = []; const v = (ns) => ns.forEach((n) => { if (n.symbolId) all.push(n); if (n.children) v(n.children); }); store.doc.peek().layers.forEach((l) => v(l.shapes)); return all.length;');
  expect(await count()).toBe(2);
  const b = await add(page, "model.createRect(10,10,40,40,{fill:'#00ff00',stroke:null,strokeWidth:0})");
  await editor(page, 'store.select([arg]); store.redefineSymbol(window.__symId);'.replace('window.__symId', JSON.stringify(id)), b);
  const kinds = await editor(page, 'const out = []; const v = (ns) => ns.forEach((n) => { if (n.symbolId) out.push(n.children[0].kind + ":" + n.children[0].style.fill); if (n.children) v(n.children); }); store.doc.peek().layers.forEach((l) => v(l.shapes)); return out;');
  expect(kinds).toEqual(['rect:#00ff00', 'rect:#00ff00']);
  await editor(page, 'const g = []; const v = (ns) => ns.forEach((n) => { if (n.symbolId) g.push(n.id); }); store.doc.peek().layers.forEach((l) => v(l.shapes)); store.select([g[0]]); store.breakSymbolLink();');
  expect(await count()).toBe(1);
});

test('recolor artwork replaces colours, shifts hue, and Color Guide fills a selection', async ({ page }) => {
  await open(page);
  const a = await add(page, "model.createRect(100,100,100,80,{fill:'#ff0000',stroke:'#0000ff',strokeWidth:3})");
  const b = await add(page, "model.createRect(300,100,100,80,{fill:'#ff0000',stroke:null,strokeWidth:0})");
  await editor(page, 'store.clearSelection();');
  expect((await editor(page, 'return store.artworkColors();')).sort()).toEqual(['#0000ff', '#ff0000']);
  await editor(page, "store.recolorArtwork({ map: { '#ff0000': '#00ff00' } });");
  const fills = await editor(page, 'return store.doc.peek().layers[0].shapes.map((s) => s.style.fill);');
  expect(fills).toEqual(['#00ff00', '#00ff00']);
  await editor(page, 'store.select([arg]); store.recolorArtwork({ hue: 120 });', a);
  const one = await editor(page, 'return model.findShape(store.doc.peek(), arg).shape.style;', a);
  expect(one.fill).toBe('#0000ff'); // green -> +120 = blue
  expect((await editor(page, 'return model.findShape(store.doc.peek(), arg).shape.style.fill;', b))).toBe('#00ff00');
  expect(await editor(page, "return store.colorGuide('#ff0000', 'complementary');")).toEqual(['#ff0000', '#00ffff']);
  await page.keyboard.press('Control+z');
  expect((await editor(page, 'return model.findShape(store.doc.peek(), arg).shape.style.fill;', a))).toBe('#00ff00');
});
