import { test, expect } from '@playwright/test';

async function drawRect(page, x, y, w, h) {
  const box = await page.locator('#editor-canvas').boundingBox();
  await page.keyboard.press('m');
  await page.mouse.move(box.x + x, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + x + w, box.y + y + h);
  await page.mouse.up();
  await page.keyboard.press('v'); // back to Selection so later clicks select
  return { cx: box.x + x + w / 2, cy: box.y + y + h / 2 };
}

async function runPaletteCommand(page, query) {
  await page.keyboard.press('Control+k');
  await expect(page.locator('#command-palette')).toBeVisible();
  await page.keyboard.type(query);
  await page.keyboard.press('Enter');
}

test('Pathfinder Unite replaces overlapping shapes with one compound row', async ({ page }) => {
  await page.goto('/');
  await drawRect(page, 180, 160, 140, 120);
  await drawRect(page, 260, 220, 140, 120);
  await page.keyboard.press('Control+a');
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(2);
  await page.locator('[data-action="pf-unite"]').click();
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(2, { timeout: 2000 });
});

test('clipping mask groups with a topmost mask and releases cleanly', async ({ page }) => {
  await page.goto('/');
  await drawRect(page, 180, 160, 160, 120);
  await drawRect(page, 220, 190, 80, 60);
  await page.keyboard.press('Control+a');
  await runPaletteCommand(page, 'Make clipping mask');
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(3);
  await page.locator('[data-panel-tab="layers"]').click();
  await page.locator('.layer-object-select').first().click();
  await runPaletteCommand(page, 'Release clipping mask');
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(2);
});

test('double-click enters group isolation and Escape exits', async ({ page }) => {
  await page.goto('/');
  const first = await drawRect(page, 180, 160, 140, 120);
  await drawRect(page, 340, 280, 100, 80);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+g');
  await page.mouse.dblclick(first.cx, first.cy);
  await expect(page.locator('#status-text')).toContainText('Isolation mode');
  await page.keyboard.press('Escape');
  await expect(page.locator('#status-text')).toContainText('Exited isolation mode');
});

test('locking hides an object from selection until it is unlocked', async ({ page }) => {
  await page.goto('/');
  const rect = await drawRect(page, 180, 160, 140, 120);
  await runPaletteCommand(page, 'Lock selection');
  await expect(page.locator('#layer-list .layer-object-row').first()).toHaveClass(/locked/);
  await page.mouse.click(rect.cx, rect.cy);
  await expect(page.locator('#contextual-summary')).toContainText('Select artwork');
  await page.locator('[data-panel-tab="layers"]').click();
  await page.locator('.layer-object-lock').first().click();
  await expect(page.locator('#layer-list .layer-object-row').first()).not.toHaveClass(/locked/);
});

test('Divide splits overlapping shapes into three layer rows', async ({ page }) => {
  await page.goto('/');
  await drawRect(page, 180, 160, 140, 120);
  await drawRect(page, 260, 220, 140, 120);
  await page.keyboard.press('Control+a');
  await page.locator('[data-action="pf-divide"]').click();
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(3, { timeout: 2000 });
});

test('Crop and Outline produce clipped shapes and edge paths', async ({ page }) => {
  await page.goto('/');
  await drawRect(page, 180, 160, 140, 120);
  await drawRect(page, 260, 220, 140, 120);
  await page.keyboard.press('Control+a');
  await runPaletteCommand(page, 'Pathfinder: Crop');
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(1, { timeout: 2000 });

  await page.keyboard.press('Control+z');
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(2);
  await page.keyboard.press('Control+a');
  await runPaletteCommand(page, 'Pathfinder: Outline');
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(12, { timeout: 2000 });
});

test('Ctrl-click declares a key object and alignment follows its bounds', async ({ page }) => {
  await page.goto('/');
  const a = await drawRect(page, 180, 160, 100, 80);
  await drawRect(page, 340, 260, 100, 80);

  // Remember the first rectangle's inspector values.
  const staleX = await page.locator('#prop-x').inputValue(); // still the second rectangle
  await page.mouse.click(a.cx, a.cy);
  await expect(page.locator('#prop-x')).not.toHaveValue(staleX); // the panel redraws a frame later
  const keyX = await page.locator('#prop-x').inputValue();
  const keyWidth = await page.locator('#prop-width').inputValue();

  await page.keyboard.press('Control+a');
  await page.keyboard.down('Control');
  await page.mouse.click(a.cx, a.cy);
  await page.keyboard.up('Control');
  await expect(page.locator('#status-text')).toContainText('key object');
  await page.locator('[data-align="left"]').click();

  // Both rectangles now share the key object's left edge and width.
  await page.keyboard.press('Control+a');
  await expect(page.locator('#prop-x')).toHaveValue(keyX);
  await expect(page.locator('#prop-width')).toHaveValue(keyWidth);
});

test('object rows support renaming through the Layers panel', async ({ page }) => {
  await page.goto('/');
  await drawRect(page, 180, 160, 140, 120);
  page.once('dialog', (dialog) => dialog.accept('Battle Star'));
  await page.locator('[data-panel-tab="layers"]').click();
  await page.locator('[data-object-rename]').first().click();
  await expect(page.locator('.layer-object-select').first()).toContainText('Battle Star');
  await expect(page.locator('#status-text')).toContainText('Renamed to Battle Star');
});

test('Shape Builder merges clicked regions into one shape on Enter', async ({ page }) => {
  await page.goto('/');
  await drawRect(page, 180, 160, 140, 120);
  await drawRect(page, 260, 220, 140, 120);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Shift+M');

  const box = await page.locator('#editor-canvas').boundingBox();
  // Overlapping area of the two drawn rectangles.
  await page.mouse.click(box.x + 290, box.y + 250);
  await expect(page.locator('#status-text')).toContainText('1 region(s) queued');
  // Queue the first rectangle's exclusive region too.
  await page.mouse.click(box.x + 210, box.y + 190);
  await expect(page.locator('#status-text')).toContainText('2 region(s) queued');
  await page.keyboard.press('Enter');
  await expect(page.locator('#status-text')).toContainText('merged 2 region(s)');
  // The merged shape plus the untouched rest of the second rectangle.
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(2);
  await expect(page.locator('#editor-canvas rect[data-id]')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('#editor-canvas rect[data-id]')).toHaveCount(2);
});

test('Shape Builder Alt-click removes a region and Escape cancels the queue', async ({ page }) => {
  await page.goto('/');
  await drawRect(page, 180, 160, 140, 120);
  await drawRect(page, 260, 220, 140, 120);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Shift+M');
  const box = await page.locator('#editor-canvas').boundingBox();

  // Queue one region, then cancel with Escape — the document is untouched.
  await page.mouse.click(box.x + 290, box.y + 250);
  await expect(page.locator('#status-text')).toContainText('queued');
  await page.keyboard.press('Escape');
  await expect(page.locator('#status-text')).toContainText('discarded');
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(2);

  // Alt-click erases the overlapping region from the artwork immediately.
  await page.keyboard.down('Alt');
  await page.mouse.click(box.x + 290, box.y + 250);
  await page.keyboard.up('Alt');
  await expect(page.locator('#status-text')).toContainText('region removed');
  // Both rectangles keep what is left of them.
  await expect(page.locator('#layer-list .layer-object-row')).toHaveCount(2);
  await expect(page.locator('#editor-canvas rect[data-id]')).toHaveCount(0);
});
