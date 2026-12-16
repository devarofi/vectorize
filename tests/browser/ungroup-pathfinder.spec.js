import { test, expect } from '@playwright/test';
import { add, open, select, editor, nodes } from './helpers.js';

test('Ungroup works on a Pathfinder Exclude result (compound path)', async ({ page }) => {
  await open(page);
  const a = await add(page, "model.createEllipse({x:200,y:160,width:200,height:200},{fill:'#a855f7'})");
  const b = await add(page, "model.createEllipse({x:300,y:160,width:200,height:200},{fill:'#a855f7'})");
  await select(page, [a, b]);
  await editor(page, "store.pathfinderOp('exclude');");
  await page.keyboard.press('Escape');
  await editor(page, 'store.selectAll();');
  await page.mouse.move(700, 500);
  const ungroup = page.locator('.contextual-action', { hasText: 'Ungroup' });
  await expect(ungroup).toBeEnabled();
  await ungroup.click();
  const result = await nodes(page);
  expect(result.length).toBeGreaterThan(1);
  expect(result.every((shape) => shape.kind === 'path')).toBe(true);
  await page.locator('#undo').click();
  expect((await nodes(page)).map((s) => s.kind)).toEqual(['compound']);
});
