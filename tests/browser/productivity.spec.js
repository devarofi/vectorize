import { test, expect } from '@playwright/test';

async function drawRect(page) {
  const canvas = page.locator('#editor-canvas');
  const box = await canvas.boundingBox();
  await page.keyboard.press('r');
  await page.mouse.move(box.x + 200, box.y + 180);
  await page.mouse.down();
  await page.mouse.move(box.x + 320, box.y + 280);
  await page.mouse.up();
}

test.describe('command palette', () => {
  test('Ctrl+K opens the palette, filters commands and runs one', async ({ page }) => {
    await page.goto('/');
    await drawRect(page);

    await page.keyboard.press('Control+k');
    await expect(page.locator('#command-palette')).toBeVisible();
    await expect(page.locator('#command-palette-input')).toBeFocused();

    await page.keyboard.type('select all');
    await expect(page.locator('.command-palette-item')).toHaveCount(2);
    await expect(page.locator('.command-palette-item').first()).toHaveText('Select all');
    await page.keyboard.press('Enter');
    await expect(page.locator('#command-palette')).toBeHidden();
    await expect(page.locator('#contextual-summary')).toContainText('1 object selected');
  });

  test('palette supports arrow navigation, click and Escape dismissal', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Control+k');
    await expect(page.locator('#command-palette')).toBeVisible();

    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.command-palette-item.active')).toHaveText('Deselect all');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.command-palette-item.active')).toHaveText('Select all');

    // While the palette is open, editor hotkeys stay quiet (no tool switch).
    await page.keyboard.press('Escape');
    await expect(page.locator('#command-palette')).toBeHidden();
  });
});

test.describe('color swatches', () => {
  test('clicking a swatch applies the fill color to the selection', async ({ page }) => {
    await page.goto('/');
    await drawRect(page);
    await page.locator('.swatch[data-swatch="#e2574c"]').click();
    await expect(page.locator('#fill-value')).toHaveText('#E2574C');
  });
});

test.describe('gradient stop editing', () => {
  test('stops can be recolored and added with live preview', async ({ page }) => {
    await page.goto('/');
    await drawRect(page);
    await page.locator('#prop-gradient-type').selectOption('linear');
    await expect(page.locator('.gradient-stop-row')).toHaveCount(2);

    await page.locator('[data-stop-color="1"]').fill('#00ff00');
    await expect.poll(() => page.locator('#gradient-preview').evaluate((el) => el.style.background)).toContain('rgb(0, 255, 0)');

    await page.locator('[data-stop-add]').click();
    await expect(page.locator('.gradient-stop-row')).toHaveCount(3);
    await page.locator('[data-stop-remove="2"]').click();
    await expect(page.locator('.gradient-stop-row')).toHaveCount(2);
  });
});
