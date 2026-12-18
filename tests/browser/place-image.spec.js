import { test, expect } from '@playwright/test';
import { add, open, editor, select } from './helpers.js';

// 4x2 red/blue PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAFUlEQVR4nGP4z8Dwn4EBTPxnQOYAAGeyB/nadYY6AAAAAElFTkSuQmCC', 'base64');

test('Place image adds an embedded image rectangle that renders and exports', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await page.locator('#place-image-input').setInputFiles({ name: 'tiny.png', mimeType: 'image/png', buffer: PNG });
  await expect.poll(() => editor(page, 'return store.doc.peek().layers.flatMap((l) => l.shapes).length;')).toBe(1);
  const s = await editor(page, 'return store.doc.peek().layers[0].shapes[0];');
  expect(s.name).toBe('tiny');
  expect(s.style.fillImage.href.startsWith('data:image/png;base64,')).toBe(true);
  expect(s.style.fillImage.width).toBe(4);
  await expect(page.locator('#editor-canvas pattern image')).toHaveCount(1);
  const svg = await editor(page, "const { exportSvg } = await import('/src/core/svgExport.js'); return exportSvg(store.doc.peek());");
  expect(svg).toContain('<image href="data:image/png');
  expect(svg).toContain('url(#vectorize-image-');
  // fit + undo
  await editor(page, 'store.setImageFit("contain");');
  expect(await editor(page, 'return store.doc.peek().layers[0].shapes[0].style.fillImage.fit;')).toBe('contain');
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  expect(await editor(page, 'return store.doc.peek().layers.flatMap((l) => l.shapes).length;')).toBe(0);
  expect(errors).toEqual([]);
});

test('Place image into selection fills an ellipse, which acts as the crop', async ({ page }) => {
  await open(page);
  const id = await add(page, "model.createEllipse({x:200,y:150,width:200,height:200},{fill:'#ccc',stroke:'#000',strokeWidth:2})");
  await select(page, [id]);
  await editor(page, "store.placeImage({ href: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', width: 1, height: 1, name: 'px' }, { intoSelection: true });");
  const s = await editor(page, 'return model.findShape(store.doc.peek(), arg).shape;', id);
  expect(s.kind).toBe('ellipse');
  expect(s.style.fillImage.fit).toBe('cover');
});

test('invalid image fills are rejected by validation', async ({ page }) => {
  await open(page);
  const result = await editor(page, "try { store.doc.peek(); const d = structuredClone(store.doc.peek()); d.layers[0].shapes.push({ id: 'x1', kind: 'rect', name: 'bad', visible: true, locked: false, geometry: { x: 0, y: 0, width: 10, height: 10 }, style: { fill: '#fff', stroke: null, strokeWidth: 0, opacity: 1, fillImage: { href: 'javascript:alert(1)', width: 1, height: 1 } } }); const m2 = await import('/src/core/document.js'); m2.validateDocument(d); return 'accepted'; } catch (e) { return e.message; }");
  expect(result).toMatch(/Invalid image fill/);
});
