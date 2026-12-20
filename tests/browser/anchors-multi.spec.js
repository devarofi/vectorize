import { test, expect } from '@playwright/test';
import { open, add, editor, useTool, drag } from './helpers.js';

const rect = (x) => `model.createPath([{x:${x},y:100},{x:${x + 60},y:100},{x:${x + 60},y:160},{x:${x},y:160}],{closed:true},{fill:'#8ab',stroke:'#123',strokeWidth:2})`;
const points = (page, id) => editor(page, 'const s = store.doc.peek().layers[0].shapes.find((x) => x.id === arg); return s.geometry.points.map((p) => [p.x, p.y]);', id);

test('arrow keys move only the picked anchors, across several paths', async ({ page }) => {
  await open(page);
  const a = await add(page, rect(100));
  const b = await add(page, rect(300));
  await editor(page, 'store.select(arg); store.selectAnchors(arg[0], [0, 1], { [arg[1]]: [2] }); store.setActiveTool("directSelect"); return 1', [a, b]);
  await page.mouse.move(700, 500);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  expect(await points(page, a)).toEqual([[101, 110], [161, 110], [160, 160], [100, 160]]);
  expect(await points(page, b)).toEqual([[300, 100], [360, 100], [361, 170], [300, 160]]);
  await page.keyboard.press('Control+z');
  expect((await points(page, b))[2]).toEqual([361, 160]);
});

test('Direct Selection marquee picks anchors of several paths and Delete opens the paths', async ({ page }) => {
  await open(page);
  const a = await add(page, rect(100));
  const b = await add(page, rect(200));
  const result = await editor(page, `
    store.setActiveTool('directSelect');
    store.select(arg);
    store.selectAnchors(arg[0], [1, 2], { [arg[1]]: [0, 3] });
    return JSON.stringify(store.anchorSets());`, [a, b]);
  expect(JSON.parse(result)).toEqual({ [a]: [1, 2], [b]: [0, 3] });
  await editor(page, 'return store.deleteSelectedAnchors()');
  const left = await editor(page, 'return store.doc.peek().layers[0].shapes.map((s) => [s.geometry.closed, s.geometry.points.length])');
  // Each square keeps two adjacent anchors as an open two-point path.
  expect(left).toEqual([[false, 2], [false, 2]]);
});

test('marquee then drag moves anchors of two paths together', async ({ page }) => {
  await open(page);
  const a = await add(page, rect(100));
  const b = await add(page, rect(200));
  await useTool(page, 'directSelect');
  await drag(page, [150, 80], [215, 175]);
  const sets = JSON.parse(await editor(page, 'return JSON.stringify(store.anchorSets())'));
  expect(sets).toEqual({ [a]: [1, 2], [b]: [0, 3] });
  await drag(page, [160, 100], [175, 120]);
  const r = (pt) => pt.map((v) => Math.round(v));
  expect(r((await points(page, a))[1])).toEqual([175, 120]);
  expect(r((await points(page, b))[0])).toEqual([215, 120]);
  expect((await points(page, a))[0]).toEqual([100, 100]);
});
