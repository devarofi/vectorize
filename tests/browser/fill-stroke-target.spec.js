import { test, expect } from '@playwright/test';
import { add, open, select, editor } from './helpers.js';

async function setup(page, expression) {
  await open(page);
  const id = await add(page, expression, { select: true });
  await page.keyboard.press('Escape');
  await select(page, [id]);
  await page.mouse.move(700, 500);
  await expect(page.locator('#prop-opacity')).toBeEnabled();
  return id;
}
const styleOf = (page, id) => editor(page, 'return model.findShape(store.doc.peek(), arg).shape.style;', id);

test.describe('fill and stroke colours', () => {
  test('stroke colour on a stroke-less object makes the stroke visible', async ({ page }) => {
    const id = await setup(page, "model.createRect(200,160,220,150,{fill:'#e2574c',stroke:null,strokeWidth:0})");
    await page.locator('#stroke-color').fill('#00ff00');
    const style = await styleOf(page, id);
    expect(style.stroke).toBe('#00ff00');
    expect(style.strokeWidth).toBeGreaterThan(0);
    await expect(page.locator(`#editor-canvas [data-id="${id}"]`)).toHaveAttribute('stroke', '#00ff00');
  });

  test('footer swatches pick the active target and swatches apply to it', async ({ page }) => {
    const id = await setup(page, "model.createRect(200,160,220,150,{fill:'#e2574c',stroke:'#1e3a8a',strokeWidth:6})");
    await page.locator('#footer-stroke').click({ position: { x: 12, y: 21 } });
    await page.locator('.swatch[data-swatch="#22c55e"]').click();
    expect((await styleOf(page, id)).stroke).toBe('#22c55e');
    expect((await styleOf(page, id)).fill).toBe('#e2574c');
    await page.locator('#footer-fill').click({ position: { x: 4, y: 4 } });
    await page.locator('.swatch[data-swatch="#a855f7"]').click();
    expect((await styleOf(page, id)).fill).toBe('#a855f7');
    expect((await styleOf(page, id)).stroke).toBe('#22c55e');
  });

  test('the None button and None swatch clear the active target', async ({ page }) => {
    const id = await setup(page, "model.createRect(200,160,220,150,{fill:'#e2574c',stroke:'#1e3a8a',strokeWidth:6})");
    await page.locator('#footer-stroke').click({ position: { x: 12, y: 21 } });
    await page.locator('.footer-nofill').click();
    expect((await styleOf(page, id)).stroke).toBeNull();
    await page.locator('#footer-fill').click({ position: { x: 4, y: 4 } });
    await page.locator('.swatch[data-swatch="none"]').click();
    expect((await styleOf(page, id)).fill).toBeNull();
  });

  test('dragging a colour picker previews live and leaves one undo step', async ({ page }) => {
    const id = await setup(page, "model.createRect(200,160,220,150,{fill:'#e2574c',stroke:'#1e3a8a',strokeWidth:6})");
    await page.locator('#stroke-color').evaluate((input) => {
      for (const value of ['#101010', '#202020', '#303030']) {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await expect(page.locator(`#editor-canvas [data-id="${id}"]`)).toHaveAttribute('stroke', '#303030');
    await page.locator('#stroke-color').evaluate((input) => input.dispatchEvent(new Event('change', { bubbles: true })));
    await page.locator('#undo').click();
    expect((await styleOf(page, id)).stroke).toBe('#1e3a8a');
  });

  test('stroke colour reaches every object inside a group', async ({ page }) => {
    await open(page);
    const ids = [
      await add(page, "model.createRect(100,100,80,60,{fill:'#e2574c',stroke:'#1e3a8a',strokeWidth:4})"),
      await add(page, "model.createEllipse({x:220,y:100,width:80,height:60},{fill:'#22c55e',stroke:'#1e3a8a',strokeWidth:4})"),
    ];
    await select(page, ids);
    await editor(page, 'store.groupSelected();');
    await page.keyboard.press('Escape');
    await editor(page, 'store.selectAll();');
    await page.mouse.move(700, 500);
    await expect(page.locator('#prop-opacity')).toBeEnabled();
    await page.locator('#stroke-color').fill('#ff00ff');
    const strokes = () => page.evaluate(() => [...document.querySelectorAll('#editor-canvas g.scene [data-id]')].filter((n) => n.tagName !== 'g').map((n) => n.getAttribute('stroke')));
    await expect.poll(async () => [...new Set(await strokes())]).toEqual(['#ff00ff']);
    expect((await strokes()).length).toBeGreaterThanOrEqual(2);
  });
});
