import { test, expect } from '@playwright/test';
import { add, open, editor } from './helpers.js';

test('opacity mask: gradient mask fades artwork in canvas and export; invert and release work', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const art = await add(page, "model.createRect(100,100,300,200,{fill:'#d33',stroke:null,strokeWidth:0})");
  const maskShape = await add(page, "model.createRect(100,100,300,200,{fill:'#fff',stroke:null,strokeWidth:0,fillGradient:{type:'linear',angle:0,stops:[{offset:0,color:'#ffffff',opacity:1},{offset:1,color:'#000000',opacity:1}]}})");
  await editor(page, 'store.select([arg[0], arg[1]]); store.makeOpacityMask(); window.dispatchEvent(new Event("resize"));', [art, maskShape]);
  await page.mouse.move(700, 500);
  await page.waitForTimeout(300);
  const g = await editor(page, 'return store.doc.peek().layers[0].shapes.find((s) => s.maskMode);');
  expect(g).toMatchObject({ kind: 'group', clip: true, maskMode: 'luminance' });
  await expect(page.locator('#editor-canvas mask')).toHaveCount(1);
  await expect(page.locator('#editor-canvas g[mask]')).toHaveCount(1);
  await expect(page.locator('#editor-canvas mask linearGradient, #editor-canvas defs linearGradient')).not.toHaveCount(0);
  let svg = await editor(page, "const { exportSvg } = await import('/src/core/svgExport.js'); return exportSvg(store.doc.peek());");
  expect(svg).toMatch(/<mask id="vectorize-clip-[^"]+"[^>]*mask-type:luminance/);
  await editor(page, 'store.invertOpacityMask();');
  svg = await editor(page, "const { exportSvg } = await import('/src/core/svgExport.js'); return exportSvg(store.doc.peek());");
  expect(svg).toContain('fill="#000000"');
  await editor(page, 'store.releaseClippingMask();');
  expect(await editor(page, 'return store.doc.peek().layers[0].shapes.length;')).toBe(2);
  expect(errors).toEqual([]);
});

test('pattern fill renders, exports, validates and can be removed', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const id = await add(page, "model.createRect(100,100,200,200,{fill:'#fff'})");
  await editor(page, "store.select(arg); store.setPatternFill({type:'stripes',size:10,color:'#ff0000',angle:45,background:'#ffffff'}); window.dispatchEvent(new Event('resize'));", [id]);
  await page.mouse.move(700, 500);
  await page.waitForTimeout(300);
  await expect(page.locator('#editor-canvas defs pattern[id^="vectorize-pattern-"]')).toHaveCount(1);
  await expect(page.locator(`#editor-canvas [data-id="${id}"]`)).toHaveAttribute('fill', /vectorize-pattern-/);
  const svg = await editor(page, "const { exportSvg } = await import('/src/core/svgExport.js'); return exportSvg(store.doc.peek());");
  expect(svg).toMatch(/<pattern id="vectorize-pattern-[^"]+"[^>]*rotate\(45\)/);
  const removed = await editor(page, 'store.select(arg); return store.setPatternFill(null);', [id]); expect(removed).toBe(true); await editor(page, 'window.dispatchEvent(new Event("resize"));');
  await page.mouse.move(720, 520);
  await page.waitForTimeout(300);
  await expect(page.locator('#editor-canvas defs pattern[id^="vectorize-pattern-"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('brush preset, scatter along path and blend along a spine', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const path = await add(page, "model.createPath([{x:100,y:300},{x:300,y:200},{x:500,y:300}],{closed:false},{fill:null,stroke:'#336',strokeWidth:2})");
  await editor(page, "store.select(arg); store.applyBrush('marker');", [path]);
  expect(await editor(page, 'return store.doc.peek().layers[0].shapes[0].style.strokeWidth;')).toBe(14);
  expect(await editor(page, 'return store.scatterAlongPath({spacing:40,size:10});')).toBe(true);
  const n = await editor(page, 'const g = store.doc.peek().layers[0].shapes.find((s) => s.name === "Scatter"); return g.children.length;');
  expect(n).toBeGreaterThan(5);

  const a = await add(page, "model.createEllipse({x:100,y:500,width:40,height:40},{fill:'#f00'})");
  const b = await add(page, "model.createRect(200,500,80,80,{fill:'#00f'})");
  const spine = await add(page, "model.createPath([{x:100,y:100},{x:300,y:50},{x:600,y:120}],{closed:false},{fill:null,stroke:'#000',strokeWidth:1})");
  expect(await editor(page, 'store.select(arg); return store.makeBlend(3);', [a, b, spine])).toBe(true);
  const count = await editor(page, "return store.doc.peek().layers[0].shapes.find((s) => s.name === 'Blend (spine)').children.length;");
  expect(count).toBe(5);
  expect(errors).toEqual([]);
});

test('freeform gradient builds a clipped blob group', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const id = await add(page, "model.createRect(100,100,240,160,{fill:'#ccc',stroke:null,strokeWidth:0})");
  const ok = await editor(page, "store.select(arg); return store.freeformGradientSelected([{x:.2,y:.2,color:'#ff0000'},{x:.8,y:.8,color:'#0000ff'}]);", [id]);
  expect(ok).toBe(true);
  expect(await editor(page, "const g = store.doc.peek().layers[0].shapes[0]; return [g.clip, g.children.length];")).toEqual([true, 4]);
  expect(errors).toEqual([]);
});

test('envelope distort and Shaper', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const r = await add(page, "model.createRect(100,100,200,100,{fill:'#9c9'})");
  expect(await editor(page, "store.select(arg); return store.envelopeDistortSelected('wave', 0.6);", [r])).toBe(true);
  expect(await editor(page, "const s = store.doc.peek().layers[0].shapes[0]; return [s.kind, s.geometry.points.length > 20];")).toEqual(['path', true]);
  // live envelope: change type, release back to the original rectangle
  const pts0 = await editor(page, 'return store.doc.peek().layers[0].shapes[0].geometry.points.length;');
  expect(await editor(page, "store.select(arg); return store.envelopeDistortSelected('arc', 0.8);", [r])).toBe(true);
  expect(await editor(page, 'return !!store.doc.peek().layers[0].shapes[0].envelope;')).toBe(true);
  expect(await editor(page, "return store.releaseEnvelopeSelected();")).toBe(true);
  expect(await editor(page, 'const s = store.doc.peek().layers[0].shapes[0]; return [!!s.envelope, s.geometry.points.length];')).toEqual([false, 4]);
  expect(pts0).toBeGreaterThan(20);
  await editor(page, "store.select(arg); store.envelopeDistortSelected('wave', 0.6);", [r]);
  const rough = await add(page, "model.createPath(Array.from({length:40},(_, i)=>({x:400+60*Math.cos(i/40*6.2832)+(i%3),y:200+58*Math.sin(i/40*6.2832)})).concat([{x:460,y:200}]),{closed:false},{fill:null,stroke:'#000',strokeWidth:2})");
  expect(await editor(page, "store.select(arg); return store.shaperConvertSelected();", [rough])).toBe(true);
  expect(await editor(page, "return store.doc.peek().layers[0].shapes.at(-1).kind;")).toBe('ellipse');
  expect(errors).toEqual([]);
});

test('art brush and pattern brush bend artwork along a path', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const art = await add(page, "model.createRect(50,400,120,20,{fill:'#c60'})");
  const spine = await add(page, "model.createPath([{x:100,y:100},{x:300,y:50},{x:500,y:200}],{closed:false},{fill:null,stroke:'#000',strokeWidth:1})");
  expect(await editor(page, 'store.select(arg); return store.brushAlongPath({mode:"stretch"});', [art, spine])).toBe(true);
  expect(await editor(page, 'return store.doc.peek().layers[0].shapes.some((s) => s.name === "Art brush");')).toBe(true);
  const spine2 = await add(page, "model.createPath([{x:100,y:300},{x:500,y:300}],{closed:false},{fill:null,stroke:'#000',strokeWidth:1})");
  expect(await editor(page, 'store.select(arg); return store.brushAlongPath({mode:"tile", tileLength:80});', [art, spine2])).toBe(true);
  expect(await editor(page, 'return store.doc.peek().layers[0].shapes.find((s) => s.name === "Pattern brush").children.length;')).toBe(5);
  expect(errors).toEqual([]);
});

test('bristle brush replaces a path with fine strokes', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const id = await add(page, "model.createPath([{x:100,y:300},{x:300,y:250},{x:500,y:320}],{closed:false},{fill:null,stroke:'#553311',strokeWidth:6})");
  expect(await editor(page, 'store.select(arg); return store.bristleBrushSelected({bristles:16,width:30,dryness:0.2,seed:5});', [id])).toBe(true);
  const n = await editor(page, 'return store.doc.peek().layers[0].shapes.find((s) => s.name === "Bristle brush").children.length;');
  expect(n).toBeGreaterThanOrEqual(16);
  expect(errors).toEqual([]);
});
