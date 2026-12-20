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
