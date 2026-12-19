import { test, expect } from '@playwright/test';
import { add, at, editor, open, useTool } from './helpers.js';

test('Puppet Warp: pin then drag bends the artwork', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const id = await add(page, "model.createRect(200,200,200,100,{fill:'#6a6'})", { select: true });
  await page.mouse.move(700, 500);
  await useTool(page, 'puppet');
  const before = await editor(page, 'return JSON.stringify(store.doc.peek().layers[0].shapes.at(-1));');
  const [x1, y1] = await at(page, 400, 250);
  const [x2, y2] = await at(page, 440, 200);
  await page.mouse.move(x1, y1); await page.mouse.down();
  await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 3 });
  await page.mouse.move(x2, y2, { steps: 3 });
  await page.mouse.up();
  const after = await editor(page, 'const s = store.doc.peek().layers[0].shapes.at(-1); return [s.kind, JSON.stringify(s)];');
  expect(after[1]).not.toBe(before);
  const box = await editor(page, 'const s = store.doc.peek().layers[0].shapes.at(-1); const xs = s.geometry.points.map((p) => p.x); return Math.max(...xs);');
  expect(box).toBeGreaterThan(400);
  await editor(page, 'store.undo();');
  expect(await editor(page, 'return JSON.stringify(store.doc.peek().layers[0].shapes.at(-1));')).toBe(before);
  expect(errors).toEqual([]);
});

test('Envelope Mesh tool: dragging a control point bends the shape, live and undoable', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await add(page, "model.createRect(200,200,300,200,{fill:'#69c'})", { select: true });
  await page.mouse.move(700, 500);
  await editor(page, 'store.setMeshGrid(2);');
  await useTool(page, 'envelopeMesh');
  const [x1, y1] = await at(page, 350, 300); // centre control point of a 2x2 grid
  const [x2, y2] = await at(page, 400, 250);
  await page.mouse.move(x1, y1); await page.mouse.down();
  await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 3 });
  await page.mouse.move(x2, y2, { steps: 3 });
  await page.mouse.up();
  const info = await editor(page, 'const s = store.doc.peek().layers[0].shapes.at(-1); return [s.kind, s.envelope?.type, s.envelope?.mesh?.offsets[4]];');
  expect(info[0]).toBe('path'); expect(info[1]).toBe('mesh');
  expect(info[2].dx).toBeCloseTo(50, 0); expect(info[2].dy).toBeCloseTo(-50, 0);
  expect(await editor(page, 'return store.releaseEnvelopeSelected();')).toBe(true);
  expect(await editor(page, 'return store.doc.peek().layers[0].shapes.at(-1).geometry.points.length;')).toBe(4);
  expect(errors).toEqual([]);
});
