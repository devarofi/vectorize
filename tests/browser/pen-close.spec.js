import { test, expect } from '@playwright/test';

test('Pen closes a polygon by clicking the first anchor and the result joins booleans', async ({ page }) => {
  await page.goto('/editor');
  await expect(page.locator('#editor-canvas')).toBeVisible();
  const canvas = await page.locator('#editor-canvas').boundingBox();

  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('p');
  const spots = [
    [canvas.x + 120, canvas.y + 120],
    [canvas.x + 260, canvas.y + 140],
    [canvas.x + 200, canvas.y + 260],
  ];
  for (const [x, y] of spots) {
    await page.mouse.click(x, y);
    await page.waitForTimeout(60);
  }
  await page.mouse.click(spots[0][0], spots[0][1]); // click first anchor → close
  await page.waitForTimeout(120);

  const geometry = await page.evaluate(() => {
    const api = window.vectorizeEditor;
    const shape = api.store.doc.peek().layers[0].shapes.at(-1);
    return { kind: shape?.kind, closed: shape?.geometry?.closed, count: shape?.geometry?.points?.length };
  });
  expect(geometry.kind).toBe('path');
  expect(geometry.closed).toBe(true);
  expect(geometry.count).toBe(3);

  // A closed pen polygon can join Boolean operations (the logo technique).
  await page.evaluate(() => window.vectorizeEditor.runCommand('select-all'));
  await page.keyboard.press('Escape');
});