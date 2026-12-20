import { test, expect } from '@playwright/test';
import { add, open, editor } from './helpers.js';

const xs = (page) => editor(page, 'return store.doc.peek().layers[0].shapes.map((s) => Math.round(s.geometry.x));');

test('distribute by edges, centres and exact spacing', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const ids = [];
  for (const [x, w] of [[0, 20], [30, 60], [400, 40]]) ids.push(await add(page, `model.createRect(${x},100,${w},30,{fill:'#c33'})`));
  await editor(page, 'store.select(arg); return store.distributeSelected("x", "start");', ids);
  expect(await xs(page)).toEqual([0, 200, 400]);
  await editor(page, 'store.select(arg); return store.distributeSelected("x", "gap", 10);', ids);
  expect(await xs(page)).toEqual([0, 30, 100]);
  await editor(page, 'store.select(arg); return store.distributeSelected("x", "center");', ids);
  const centres = await editor(page, 'return store.doc.peek().layers[0].shapes.map((s) => s.geometry.x + s.geometry.width / 2);');
  expect(centres[1] - centres[0]).toBeCloseTo(centres[2] - centres[1], 3);
  expect(errors).toEqual([]);
});

test('effects: glow, colour adjust and grain apply, export and clear', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const a = await add(page, "model.createRect(100,100,160,120,{fill:'#d33',stroke:null,strokeWidth:0})");
  const b = await add(page, "model.createEllipse({x:320,y:100,width:140,height:120},{fill:'#38c',stroke:null,strokeWidth:0})");
  const c = await add(page, "model.createRect(100,300,160,120,{fill:'#7a3',stroke:null,strokeWidth:0})");
  await editor(page, 'store.select([arg]); store.setEffect("glow", {radius: 14, color: "#ffd24a", opacity: 0.9});', a);
  await editor(page, 'store.select([arg]); store.setEffect("adjust", {sepia: 1, contrast: 1.2});', b);
  await editor(page, 'store.select([arg]); store.setEffect("grain", {amount: 0.6, size: 1});', c);
  await editor(page, 'store.select([]);');
  await page.mouse.move(900, 600);
  await page.waitForTimeout(400);
  await page.locator('#editor-canvas').screenshot({ path: '/tmp/effects.png' });
  const svg = await editor(page, "const { exportSvg } = await import('/src/core/svgExport.js'); return exportSvg(store.doc.peek());");
  expect(svg).toContain('sepia(1)');
  expect(svg).toContain('drop-shadow(0px 0px 14px');
  expect(svg).toContain('feTurbulence');
  await editor(page, 'store.select([arg]); store.setEffect("glow", null);', a);
  expect(await editor(page, 'return store.doc.peek().layers[0].shapes[0].style.glow ?? null;')).toBe(null);
  expect(errors).toEqual([]);
});

test('Split into Grid and Expand Appearance', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const a = await add(page, "model.createRect(100,100,300,200,{fill:'#4a90d9',stroke:null,strokeWidth:0})");
  expect(await editor(page, 'store.select([arg]); return store.splitIntoGrid({rows:2, cols:3, rowGutter:10, colGutter:10});', a)).toBe(true);
  const grid = await editor(page, 'const g = store.doc.peek().layers[0].shapes[0]; return [g.kind, g.children.length, g.children[0].geometry.width];');
  expect(grid[0]).toBe('group'); expect(grid[1]).toBe(6);
  expect(grid[2]).toBeCloseTo((300 - 20) / 3, 1);

  const b = await add(page, "model.createRect(500,100,100,80,{fill:'#c33',stroke:'#000',strokeWidth:6,shadow:{dx:6,dy:6,blur:8,color:'#000000',opacity:0.5}})");
  expect(await editor(page, 'store.select([arg]); return store.expandAppearanceSelected();', b)).toBe(true);
  const out = await editor(page, `const g = store.doc.peek().layers[0].shapes.at(-1);
    return [g.kind, g.children.length, g.children.map((c) => !!c.style.shadow), g.children.map((c) => c.style.blur ?? 0)];`);
  expect(out[0]).toBe('group');
  expect(out[1]).toBe(3); // shadow copy, fill, outlined stroke
  expect(out[2].every((v) => v === false)).toBe(true);
  expect(out[3][0]).toBeGreaterThan(0);
  expect(await editor(page, 'return store.expandAppearanceSelected();')).toBe(false);
  expect(errors).toEqual([]);
});

test('Make Pattern turns artwork into a tiled fill and exports it', async ({ page }) => {
  await open(page);
  const id = await add(page, 'model.createEllipse({ x: 100, y: 100, width: 20, height: 20 }, { fill: "#ef4444" })');
  await editor(page, 'store.select([arg]); return store.makePatternFromSelection({ padding: 5 });', id);
  const info = await editor(page, `
    const shape = store.doc.peek().layers[0].shapes.find((s) => s.style?.fillPattern?.type === 'tile');
    return { tile: shape.style.fillPattern, svg: (await import("/src/core/svgExport.js")).exportSvg(store.doc.peek()) };`);
  expect(info.tile.width).toBe(30);
  expect(info.svg).toContain('<pattern');
  expect(info.svg).toContain('#ef4444');
});

test('layer colour and template layers', async ({ page }) => {
  await open(page);
  await editor(page, 'window.vectorizeEditor.runCommand("panel-layers")');
  const base = await editor(page, 'return store.doc.peek().layers[0].id');
  await add(page, "model.createRect(10,10,50,50,{fill:'#c33'})");
  await editor(page, 'store.addLayer("Trace"); return 1');
  const trace = await editor(page, 'return store.activeLayerId.peek()');
  await add(page, "model.createRect(100,100,50,50,{fill:'#33c'})");
  expect(await editor(page, 'return store.toggleLayerTemplate(arg)', trace)).toBe(true);
  expect(await editor(page, 'return store.activeLayerId.peek() !== arg', trace)).toBe(true);
  const svg = await editor(page, "const { exportSvg } = await import('/src/core/svgExport.js'); return exportSvg(store.doc.peek());");
  expect(svg).toContain('#c33'); expect(svg).not.toContain('#33c');
  expect(await editor(page, 'return store.toggleLayerTemplate(arg)', base)).toBe(false);
  expect(await editor(page, 'return store.setLayerColor(arg, "#00aa00")', trace)).toBe(true);
  expect(await editor(page, 'return JSON.stringify(store.doc.peek().layers.find((l) => l.id === arg))', trace)).toContain('"template":true');
  await expect(page.locator('[data-layer-template]').first()).toBeVisible();
});

test('ruler origin can be moved and made artboard-relative', async ({ page }) => {
  await open(page);
  expect(await editor(page, 'return JSON.stringify(store.getRulerOrigin())')).toBe('{"x":0,"y":0}');
  await editor(page, 'store.setRulerOrigin(120, 40); return 1');
  expect(await editor(page, 'return JSON.stringify(store.getRulerOrigin())')).toBe('{"x":120,"y":40}');
  await editor(page, 'store.resetRulerOrigin(); return 1');
  expect(await editor(page, 'return store.toggleArtboardRulers()')).toBe(true);
  const board = await editor(page, 'return store.getRulerOrigin()');
  expect(typeof board.x).toBe('number');
});

test('CMYK document mode warns about out-of-gamut fills', async ({ page }) => {
  await open(page);
  const id = await add(page, "model.createRect(10,10,50,50,{fill:'#ff0000'})");
  await editor(page, 'store.select([arg]); return 1', id);
  await editor(page, 'window.vectorizeEditor.runCommand("color-mode-cmyk"); return 1');
  await page.mouse.move(700, 500); await page.waitForTimeout(300);
  await expect(page.locator('#fill-value')).toContainText('out of CMYK gamut');
  await editor(page, 'window.vectorizeEditor.runCommand("color-mode-cmyk"); return 1');
  await page.mouse.move(710, 510); await page.waitForTimeout(300);
  await expect(page.locator('#fill-value')).not.toContainText('gamut');
});

test('pixel preview toggles aliased rendering', async ({ page }) => {
  await open(page);
  await editor(page, 'window.vectorizeEditor.runCommand("pixel-preview"); return 1');
  await expect(page.locator('#editor-canvas')).toHaveClass(/view-pixel/);
  await editor(page, 'window.vectorizeEditor.runCommand("pixel-preview"); return 1');
  await expect(page.locator('#editor-canvas')).not.toHaveClass(/view-pixel/);
});

test('text styles save and apply character and paragraph formatting', async ({ page }) => {
  await open(page);
  const a = await add(page, "model.createText({x:10,y:50},{content:'One',fontSize:30,fontWeight:700,letterSpacing:2,anchor:'middle',style:{fill:'#aa0000'}})");
  const b = await add(page, "model.createText({x:10,y:150},{content:'Two',fontSize:12})");
  const id = await editor(page, 'store.select([arg]); return store.addTextStyleFromSelection("Heading")', a);
  expect(id).toBeTruthy();
  await editor(page, 'store.select([arg]); return store.applyTextStyle(' + JSON.stringify(id) + ')', b);
  const g = await editor(page, 'const s = store.doc.peek().layers[0].shapes.find((x) => x.id === arg); return { ...s.geometry, fill: s.style.fill }', b);
  expect(g).toMatchObject({ fontSize: 30, fontWeight: 700, letterSpacing: 2, anchor: 'middle', fill: '#aa0000', text: 'Two' });
});

test('each document tab keeps its own undo history', async ({ page }) => {
  await open(page);
  await add(page, "model.createRect(10,10,40,40,{fill:'#c33'})");
  expect(await editor(page, 'return store.canUndo.peek()')).toBe(true);
  await page.locator('#open-doc-new').click();
  expect(await editor(page, 'return store.canUndo.peek()')).toBe(false);
  await page.locator('#open-docs .open-doc-name').first().click();
  expect(await editor(page, 'return store.canUndo.peek()')).toBe(true);
});
