import { test, expect } from '@playwright/test';
import { open, add, click, drag, editor, nodes, shapes, useTool, select } from '../helpers.js';

test.beforeEach(async ({ page }) => { await open(page); });

test('groupSelect climbs from the leaf to its group', async ({ page }) => {
  const a = await add(page, 'model.createRect(100, 100, 80, 80)');
  const b = await add(page, 'model.createRect(300, 100, 80, 80)');
  await select(page, [a, b]);
  await editor(page, 'store.groupSelected(); store.clearSelection();');
  await useTool(page, 'groupSelect');
  await click(page, 140, 140);
  expect(await editor(page, 'return store.selection.peek();')).toEqual([a]);
  await click(page, 140, 140);
  const [group] = await nodes(page);
  expect(await editor(page, 'return store.selection.peek();')).toEqual([group.id]);
});

test('pathEraser removes a stretch of an outline', async ({ page }) => {
  await add(page, 'model.createLine({x:100,y:200},{x:400,y:200})');
  await useTool(page, 'pathEraser');
  await drag(page, [250, 150], [250, 250]);
  const result = await shapes(page);
  expect(result).toHaveLength(2);
  expect(result.every((shape) => shape.kind === 'path' && !shape.geometry.closed)).toBe(true);
});

test('join connects two open ends and closes a path', async ({ page }) => {
  await add(page, 'model.createPath([{x:100,y:100},{x:200,y:100}])');
  await add(page, 'model.createPath([{x:220,y:100},{x:220,y:220}])');
  await useTool(page, 'join');
  await drag(page, [200, 100], [220, 100]);
  let [path, ...rest] = await shapes(page);
  expect(rest).toHaveLength(0);
  expect(path.geometry.points).toHaveLength(4);
  await drag(page, [100, 100], [220, 220]);
  [path] = await shapes(page);
  expect(path.geometry.closed).toBe(true);
});

test('convertAnchor toggles smooth and corner points', async ({ page }) => {
  const id = await add(page, 'model.createPath([{x:100,y:200},{x:200,y:100},{x:300,y:200}])', { select: true });
  await useTool(page, 'convertAnchor');
  await click(page, 200, 100);
  expect((await shapes(page))[0].geometry.points[1].inHandle).toBeTruthy();
  await click(page, 200, 100);
  expect((await shapes(page))[0].geometry.points[1].inHandle).toBeFalsy();
  await drag(page, [100, 200], [140, 160]);
  expect((await shapes(page))[0].geometry.points[0].outHandle).toBeTruthy();
  expect(id).toBeTruthy();
});
