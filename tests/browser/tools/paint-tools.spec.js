import { test, expect } from '@playwright/test';
import { open, add, at, click, drag, editor, shapes, nodes, useTool } from '../helpers.js';

const exported = (page) => editor(page, "const { exportSvg } = await import('/src/core/svgExport.js'); return exportSvg(store.doc.peek());");
const reload = (page) => editor(page, 'return Boolean(model.validateDocument(JSON.parse(JSON.stringify(store.doc.peek()))));');

test.beforeEach(async ({ page }) => { await open(page); });

test('flare draws one grouped flare', async ({ page }) => {
  await useTool(page, 'flare');
  await drag(page, [200, 200], [260, 240]);
  const [flare, ...rest] = await nodes(page);
  expect(rest).toHaveLength(0);
  expect(flare.kind).toBe('group');
  expect(flare.children.length).toBeGreaterThan(15);
  expect(await reload(page)).toBe(true);
});

test('blobBrush paints a filled shape and merges overlapping strokes', async ({ page }) => {
  await useTool(page, 'blobBrush');
  await drag(page, [100, 200], [200, 210], [300, 200]);
  await drag(page, [200, 150], [200, 260]);
  const all = await shapes(page);
  expect(all).toHaveLength(1);
  expect(all[0].style.stroke).toBeNull();
  expect(all[0].blob).toBe(true);
});

test('gradient drag sets direction, Alt makes it radial and a click adds a stop', async ({ page }) => {
  await add(page, 'model.createRect(100, 100, 200, 100)');
  await useTool(page, 'gradient');
  await drag(page, [100, 150], [300, 150]);
  let [rect] = await shapes(page);
  expect(rect.style.fillGradient.type).toBe('linear');
  expect(rect.style.fillGradient.from.x).toBeCloseTo(0, 1);
  expect(rect.style.fillGradient.to.x).toBeCloseTo(1, 1);
  await click(page, 200, 150);
  [rect] = await shapes(page);
  expect(rect.style.fillGradient.stops).toHaveLength(3);
  await page.keyboard.down('Alt');
  await drag(page, [200, 150], [280, 150]);
  await page.keyboard.up('Alt');
  [rect] = await shapes(page);
  expect(rect.style.fillGradient.type).toBe('radial');
  expect(await exported(page)).toContain('<radialGradient');
  expect(await reload(page)).toBe(true);
});

test('mesh adds coloured points and moves them', async ({ page }) => {
  await add(page, 'model.createEllipse({x:100,y:100,width:200,height:160})');
  await useTool(page, 'mesh');
  await click(page, 200, 180);
  let [mesh] = await shapes(page);
  expect(mesh.kind).toBe('mesh');
  expect(mesh.geometry.points).toHaveLength(9);
  expect(mesh.geometry.colors[4]).toBe('#ffffff');
  await drag(page, [200, 180], [230, 190]);
  [mesh] = await shapes(page);
  expect(Math.round(mesh.geometry.points[4].x)).toBe(230);
  await click(page, 160, 140);
  [mesh] = await shapes(page);
  expect(mesh.geometry.points).toHaveLength(16);
  await expect(page.locator('#editor-canvas g.scene g[data-id] clipPath')).toHaveCount(1);
  expect(await exported(page)).toContain('clip-path="url(#vectorize-mesh-');
  expect(await reload(page)).toBe(true);
});

test('livePaintBucket fills an enclosed region, including ones closed by lines', async ({ page }) => {
  await add(page, "model.createRect(100, 100, 200, 100, {fill: null, stroke: '#000000'})");
  await add(page, 'model.createLine({x:200,y:60},{x:200,y:240})');
  await useTool(page, 'livePaintBucket');
  await editor(page, "store.setCurrentStyle({ fill: '#ff0000' });");
  await click(page, 140, 150);
  let all = await shapes(page);
  expect(all).toHaveLength(3);
  expect(await editor(page, 'return model.shapeBounds(model.allShapes(store.doc.peek())[2]).width;')).toBeCloseTo(100, 0);
  await editor(page, "store.setCurrentStyle({ fill: '#00ff00' });");
  await click(page, 140, 150);
  all = await shapes(page);
  expect(all).toHaveLength(3);
  expect(all[2].style.fill).toBe('#00ff00');
});

test('livePaintSelection selects a region so the fill can change it', async ({ page }) => {
  await add(page, 'model.createRect(100, 100, 120, 120)');
  await add(page, 'model.createRect(160, 160, 120, 120)');
  await useTool(page, 'livePaintSelection');
  await page.mouse.move(...await at(page, 190, 190));
  await click(page, 190, 190);
  const all = await shapes(page);
  expect(all).toHaveLength(3);
  expect(await editor(page, 'return store.selection.peek();')).toEqual([all[2].id]);
});
