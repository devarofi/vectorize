import { test, expect } from '@playwright/test';
import { add, open, at, editor } from './helpers.js';

async function drag(page, from, to, key) {
  const [x1, y1] = await at(page, ...from);
  const [x2, y2] = await at(page, ...to);
  if (key) await page.keyboard.down(key);
  await page.mouse.move(x1, y1); await page.mouse.down();
  await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 3 });
  await page.mouse.move(x2, y2, { steps: 3 });
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
}
const geometry = (page, id) => editor(page, 'return model.findShape(store.doc.peek(), arg).shape.geometry;', id);

test.describe('magnet snapping while dragging', () => {
  test('holding Ctrl pulls the dragged object onto a neighbour edge', async ({ page }) => {
    await open(page);
    await add(page, "model.createRect(400,100,100,100,{fill:'#aaa'})");
    const moving = await add(page, "model.createRect(100,100,80,80,{fill:'#e2574c'})");
    // Drop it 4px short of touching the neighbour's left edge (right edge would be 396).
    await drag(page, [140, 140], [140 + 216, 140], 'Control');
    expect((await geometry(page, moving)).x + 80).toBeCloseTo(400, 5);
  });

  test('without the key the drop position is exact', async ({ page }) => {
    await open(page);
    await add(page, "model.createRect(400,100,100,100,{fill:'#aaa'})");
    const moving = await add(page, "model.createRect(100,100,80,80,{fill:'#e2574c'})");
    await drag(page, [140, 140], [140 + 216, 140]);
    expect((await geometry(page, moving)).x).toBeCloseTo(316, 0);
  });
});

test.describe('persistent snap to objects', () => {
  test('View > Snap to objects attaches without the key, and Ctrl then bypasses it', async ({ page }) => {
    await open(page);
    await add(page, "model.createRect(400,100,100,100,{fill:'#aaa'})");
    const moving = await add(page, "model.createRect(100,100,80,80,{fill:'#e2574c'})");
    await page.locator('[data-menu="View"]').click();
    await page.locator('[data-command="snap-objects"]').click();
    await drag(page, [140, 140], [140 + 216, 140]);
    expect((await geometry(page, moving)).x + 80).toBeCloseTo(400, 5);
    await page.locator('#undo').click();
    await drag(page, [140, 140], [140 + 216, 140], 'Control');
    expect((await geometry(page, moving)).x).toBeCloseTo(316, 0);
  });

  test('objects also attach to the artboard edges', async ({ page }) => {
    await open(page);
    const moving = await add(page, "model.createRect(100,100,80,80,{fill:'#e2574c'})");
    await drag(page, [140, 140], [140 - 96, 140], 'Control'); // left edge ends at 4 -> artboard left (0)
    expect((await geometry(page, moving)).x).toBeCloseTo(0, 5);
  });
});
