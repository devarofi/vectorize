import { test, expect } from '@playwright/test';
import { add, open, at, editor, nodes, select } from './helpers.js';

async function stroke(page, points, tool = 'pencil') {
  await editor(page, 'store.setActiveTool(arg); window.dispatchEvent(new Event("resize"));', tool);
  const screen = [];
  for (const p of points) screen.push(await at(page, ...p));
  await page.mouse.move(...screen[0]); await page.mouse.down();
  for (const p of screen.slice(1)) await page.mouse.move(...p, { steps: 4 });
  await page.mouse.up();
}
const curve = Array.from({ length: 14 }, (_, i) => [200 + i * 25, 300 - Math.sin(i / 3) * 60]);

test.describe('smooth drawing tools', () => {
  test('taper both ends gives the stroke a width profile that is thin at the tips', async ({ page }) => {
    await open(page);
    await editor(page, 'store.setDrawingOptions({ taper: "both", smoothing: 30 });');
    await stroke(page, curve);
    const [shape] = await nodes(page);
    const widths = shape.geometry.widths;
    expect(widths.length).toBeGreaterThan(5);
    expect(widths[0].width).toBeLessThan(widths[Math.floor(widths.length / 2)].width / 5);
    expect(widths.at(-1).width).toBeLessThan(1);
  });

  test('without taper the stroke stays a plain stroke', async ({ page }) => {
    await open(page);
    await editor(page, 'store.setDrawingOptions({ taper: "none" });');
    await stroke(page, curve);
    expect((await nodes(page))[0].geometry.widths).toBeUndefined();
  });

  test('higher smoothing yields fewer anchors on a shaky line', async ({ page }) => {
    await open(page);
    const shaky = Array.from({ length: 30 }, (_, i) => [150 + i * 15, 300 + (i % 2 ? 6 : -6)]);
    await editor(page, 'store.setDrawingOptions({ taper: "none", smoothing: 0 });');
    await stroke(page, shaky);
    await editor(page, 'store.setDrawingOptions({ taper: "none", smoothing: 90 });');
    await stroke(page, shaky.map(([x, y]) => [x, y + 100]));
    const [rough, smooth] = await nodes(page);
    expect(smooth.geometry.points.length).toBeLessThan(rough.geometry.points.length);
  });

  test('Outline stroke converts a tapered stroke into a filled shape', async ({ page }) => {
    await open(page);
    await editor(page, 'store.setDrawingOptions({ taper: "both" });');
    await stroke(page, curve, 'brush');
    await editor(page, 'store.setActiveTool("select"); store.selectAll(); store.outlineSelectedStrokes();');
    const [shape] = await nodes(page);
    expect(shape.style.stroke).toBeNull();
    expect(shape.style.fill).toBeTruthy();
    expect(shape.geometry.points.length).toBeGreaterThan(10);
  });

  test('Shade adds a darker crescent inside a shape', async ({ page }) => {
    await open(page);
    const id = await add(page, "model.createEllipse({x:200,y:150,width:200,height:200},{fill:'#e0a070'})");
    await select(page, [id]);
    await editor(page, 'store.shadeSelected();');
    const all = await nodes(page);
    expect(all.length).toBe(2);
    expect(all[1].style.fill).not.toBe('#e0a070');
  });

  test('Draw inside clips new shapes to the selected object and Draw inside again ends it', async ({ page }) => {
    await open(page);
    const id = await add(page, "model.createEllipse({x:200,y:150,width:200,height:200},{fill:'#e0a070'})");
    await select(page, [id]);
    await editor(page, 'store.toggleDrawInside();');
    await add(page, "model.createRect(100,100,500,60,{fill:'#000'})");
    const [group] = await nodes(page);
    expect(group.kind).toBe('group');
    expect(group.clip).toBe(true);
    expect(group.children.length).toBe(3);
    await editor(page, 'store.toggleDrawInside();');
    await add(page, "model.createRect(10,10,20,20,{fill:'#f00'})");
    expect((await nodes(page)).length).toBe(2);
  });
});
