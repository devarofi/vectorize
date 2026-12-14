import { test, expect } from '@playwright/test';

/** Screen position of an artboard coordinate. */
async function at(page, x, y) {
  return page.evaluate(([px, py]) => {
    const svg = document.querySelector('#editor-canvas');
    const scene = svg.querySelector('g.scene');
    const point = new DOMPoint(px, py).matrixTransform(scene.getScreenCTM());
    return [point.x, point.y];
  }, [x, y]);
}

const shapes = (page) => page.evaluate(async () => {
  const store = await import('/src/store/editorStore.js');
  const { allShapes } = await import('/src/core/document.js');
  return allShapes(store.doc.peek());
});

async function drag(page, from, to) {
  await page.mouse.move(...await at(page, ...from));
  await page.mouse.down();
  await page.mouse.move(...await at(page, ...to), { steps: 8 });
  await page.mouse.up();
}

test.describe('tool audit regressions', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/editor');
    await page.locator('#editor-canvas g.scene').waitFor({ state: 'attached' });
  });

  test('Pen drags curve handles and a tool switch keeps the path', async ({ page }) => {
    await page.keyboard.press('p');
    await drag(page, [100, 200], [150, 120]);
    await drag(page, [300, 200], [350, 280]);
    await page.keyboard.press('v');
    const [path, ...rest] = await shapes(page);
    expect(rest).toHaveLength(0);
    expect(path.geometry.points[0].outHandle).toBeTruthy();
    expect(path.geometry.points[1].inHandle).toBeTruthy();
  });

  test('Eraser cuts a rectangle into two pieces', async ({ page }) => {
    await page.keyboard.press('m');
    await drag(page, [100, 100], [400, 300]);
    await page.keyboard.press('Shift+E');
    await drag(page, [50, 200], [450, 200]);
    expect(await shapes(page)).toHaveLength(2);
  });

  test('Type tool edits existing text on the canvas', async ({ page }) => {
    await page.keyboard.press('t');
    await page.mouse.click(...await at(page, 100, 200));
    const editor = page.getByLabel('Text on canvas');
    await editor.fill('Hello');
    await editor.press('Enter');
    await expect(editor).toHaveCount(0);
    const [before] = await shapes(page);
    await page.keyboard.press('t');
    await page.mouse.click(...await at(page, before.geometry.x + 10, before.geometry.y - 5));
    await editor.fill('Edited');
    await editor.press('Enter');
    const after = await shapes(page);
    expect(after).toHaveLength(1);
    expect(after[0].geometry.text).toBe('Edited');
  });
});
