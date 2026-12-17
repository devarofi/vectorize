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

test('soft shading and highlights are feathered multiply/screen shapes', async ({ page }) => {
  await open(page);
  const id = await add(page, "model.createRect(200,150,240,180,{fill:'#c9a27e',stroke:null,strokeWidth:0})");
  await editor(page, 'store.select([arg]); store.shadeSelected({ feather: 10, amount: .3 }); store.select([arg]); store.shadeSelected({ mode: "highlight", feather: 8, amount: .2 });', id);
  const shapes = await editor(page, 'return store.doc.peek().layers.flatMap((l) => l.shapes).map((s) => ({ n: s.name, b: s.style.blur, m: s.style.blendMode, f: s.style.fill }));');
  const shade = shapes.find((s) => /shade/.test(s.n)), light = shapes.find((s) => /highlight/.test(s.n));
  expect(shade).toMatchObject({ b: 10, m: 'multiply' });
  expect(light).toMatchObject({ b: 8, m: 'screen' });
  expect(light.f > shade.f).toBe(true);
});

test('Roughen turns a rectangle into a many-point fuzzy path, one undo step', async ({ page }) => {
  await open(page);
  const id = await add(page, "model.createRect(200,150,240,180,{fill:'#c9a27e',stroke:null,strokeWidth:0})");
  await select(page, [id]);
  await page.mouse.move(700, 500);
  await page.locator('#rough-apply').click();
  const info = await editor(page, 'const s = model.findShape(store.doc.peek(), arg).shape; return { kind: s.kind, n: s.geometry.points.length };', id);
  expect(info.kind).toBe('path');
  expect(info.n).toBeGreaterThan(40);
  await page.keyboard.press('Control+z');
  expect(await editor(page, 'return model.findShape(store.doc.peek(), arg).shape.kind;', id)).toBe('rect');
});
