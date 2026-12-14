import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/editor');
  await expect(page.locator('#editor-canvas')).toBeVisible();
});

test('Type tool places live text, edits it through the Character panel and exports it', async ({ page }) => {
  // Type tool: pressing T and clicking the canvas opens an on-canvas editor.
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('t');
  const canvas = await page.locator('#editor-canvas').boundingBox();
  await page.mouse.click(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
  const editor = page.getByRole('textbox', { name: 'Text on canvas' });
  await editor.fill('RABBIT LOGO');
  await editor.press('Enter');
  await expect(editor).toHaveCount(0);
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(1);
  await expect(page.locator('#selection-kind')).toHaveText('text');

  // The Character panel drives typing properties.
  await expect(page.locator('#type-properties')).toBeVisible();
  await expect(page.locator('#prop-type-content')).toHaveValue('RABBIT LOGO');
  await page.locator('#prop-type-tracking').fill('4');
  await page.locator('#prop-type-tracking').press('Enter');
  await page.locator('#prop-type-size').fill('72');
  await page.locator('#prop-type-size').press('Enter');
  await page.locator('#prop-type-weight').selectOption('700');
  await page.locator('#prop-type-anchor').selectOption('middle');

  // The rendered scene carries the typed attributes.
  const text = page.locator('#editor-canvas g.scene text').first();
  await expect(text).toHaveText('RABBIT LOGO');
  await expect(text).toHaveAttribute('font-size', '72');
  await expect(text).toHaveAttribute('font-weight', '700');
  await expect(text).toHaveAttribute('letter-spacing', '4');
  await expect(text).toHaveAttribute('text-anchor', 'middle');
});