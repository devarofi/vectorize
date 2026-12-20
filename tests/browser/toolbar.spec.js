import { test, expect } from '@playwright/test';

async function worldPoint(page, x, y) {
  return page.locator('#editor-canvas').evaluate((svg, point) => {
    const rect = svg.getBoundingClientRect();
    const transform = svg.querySelector('.scene')?.getAttribute('transform') || '';
    const match = transform.match(/translate\(([-+\d.e]+),\s*([-+\d.e]+)\)\s*scale\(([-+\d.e]+)/);
    if (!match) throw new Error(`Cannot read scene transform: ${transform}`);
    const [, panX, panY, scale] = match.map(Number);
    return {
      x: rect.left + panX + point.x * scale,
      y: rect.top + panY + point.y * scale,
    };
  }, { x, y });
}

async function activateTool(page, toolId) {
  const primary = page.locator(`.tool-group [data-tool="${toolId}"]`);
  if (await primary.count() && await primary.isVisible()) {
    await primary.click();
    return;
  }
  const item = page.locator(`[data-flyout-item="${toolId}"]`);
  if (await item.count()) {
    const flyout = page.locator('.tool-flyout-container').filter({ has: item });
    await flyout.locator('.tool-flyout-trigger').click();
    await item.click();
    return;
  }
  // A tool exposed as its family's current tool has no flyout entry.
  if (await page.locator(`[data-family-current][data-tool="${toolId}"]`).count()) return;
  throw new Error(`Tool is not exposed in the toolbar or a flyout: ${toolId}`);
}

async function drawRectAt(page, x, y, width = 60, height = 50) {
  const start = await worldPoint(page, x, y);
  const end = await worldPoint(page, x + width, y + height);
  await activateTool(page, 'rect');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 3 });
  await page.mouse.up();
}

async function drawShapeAt(page, toolId, x, y, width, height) {
  const start = await worldPoint(page, x, y);
  const end = await worldPoint(page, x + width, y + height);
  await activateTool(page, toolId);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 3 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/editor');
  await expect(page.locator('#editor-canvas')).toBeVisible();
  await expect(page.locator('.app-shell')).toBeVisible();
});

test('compact toolbar keeps one current tool per family and lists every other tool in its flyout', async ({ page }) => {
  // Illustrator order: one slot per group, single-tool slots have no flyout.
  const families = await page.evaluate(async () => (await import('/src/engine/toolCatalog.js')).toolFamilies);
  await expect(page.locator('.tool-family')).toHaveCount(families.length);
  expect(families.map((family) => family.id).slice(0, 8)).toEqual(['selection', 'directSelection', 'magicWand', 'lasso', 'pen', 'curvature', 'type', 'line']);
  for (const family of families) {
    await expect(page.locator(`.tool-family[data-family="${family.id}"] [data-family-current]`)).toHaveCount(1);
    await expect(page.locator(`.tool-family[data-family="${family.id}"] .tool-flyout-trigger`)).toHaveCount(family.tools.length > 1 ? 1 : 0);
  }
  // Every flyout entry is enabled or disabled according to the catalog.
  for (const family of families.filter((item) => item.tools.length > 1)) {
    await page.locator(`.tool-family[data-family="${family.id}"] .tool-flyout-trigger`).click();
    const current = await page.locator(`.tool-family[data-family="${family.id}"] [data-family-current]`).getAttribute('data-tool-id');
    for (const tool of family.tools.filter((item) => item.id !== current)) {
      const entry = page.locator(`[data-flyout-item="${tool.id}"]`);
      if (tool.status === 'ready') await expect(entry).toHaveAttribute('data-tool', tool.id);
      else await expect(entry).toHaveAttribute('aria-disabled', 'true');
    }
    await page.keyboard.press('Escape');
  }
});

test('remembered subtool rebinds the family button and persists for the editor session', async ({ page }) => {
  await activateTool(page, 'ellipse');
  const shapeButton = page.locator('.tool-family[data-family="shape"] [data-family-current]');
  await expect(shapeButton).toHaveAttribute('data-tool', 'ellipse');

  // Direct toolbar interaction: the family button activates the remembered
  // subtool instead of the family primary.
  await activateTool(page, 'select');
  await expect(shapeButton).toHaveAttribute('data-tool', 'ellipse');
  await shapeButton.click();
  await expect(shapeButton).toHaveClass(/active/);

  // Persistence scope: the session (per browser tab) survives a reload.
  await page.reload();
  await expect(page.locator('#editor-canvas')).toBeVisible();
  await expect(page.locator('.tool-family[data-family="shape"] [data-family-current]')).toHaveAttribute('data-tool', 'ellipse');
});

test('long-press on the family tool button opens its flyout without activating a tool', async ({ page }) => {
  const shapeButton = page.locator('.tool-family[data-family="shape"] [data-family-current]');
  await expect(shapeButton).toHaveAttribute('data-tool', 'rect');
  const box = await shapeButton.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await expect(page.getByRole('menu', { name: 'Shape tools' })).toBeVisible();
  await page.mouse.up();
  await expect(shapeButton).toHaveAttribute('data-tool', 'rect');
  await expect(shapeButton).not.toHaveClass(/active/);
});

test('flyout menus stay inside narrow viewports', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 700 });
  const viewport = page.viewportSize();

  await page.getByRole('button', { name: 'More Width tools' }).click();
  const transformMenu = page.getByRole('menu', { name: 'Width tools' });
  await expect(transformMenu).toBeVisible();
  let box = await transformMenu.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'More Direct Selection tools' }).click();
  const selectionMenu = page.getByRole('menu', { name: 'Direct Selection tools' });
  await expect(selectionMenu).toBeVisible();
  box = await selectionMenu.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
});

test.describe('touch interaction', () => {
  test.use({ hasTouch: true });

  test('touch tap opens a family flyout and tapping outside dismisses it', async ({ page }) => {
    const trigger = page.getByRole('button', { name: 'More Direct Selection tools' });
    await trigger.tap();
    await expect(page.getByRole('menu', { name: 'Direct Selection tools' })).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const canvas = await page.locator('#editor-canvas').boundingBox();
    await page.touchscreen.tap(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
    await expect(page.getByRole('menu', { name: 'Direct Selection tools' })).toBeHidden();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});

test('contextual taskbar gates actions by prerequisites and adapts to selection type', async ({ page }) => {
  await drawRectAt(page, 100, 100);

  // Single selection: Group is gated behind a two-object prerequisite.
  const groupAction = page.locator('[data-context-command="group"]');
  await expect(groupAction).toBeDisabled();
  await expect(groupAction).toHaveAttribute('title', /two or more/i);
  await expect(page.locator('[data-context-command="ungroup"]')).toHaveAttribute('title', /group/i);
  await expect(page.locator('#contextual-summary')).toContainText('1 object selected · Rect');

  // Mixed selection summary and enabled Group across two kinds.
  await drawShapeAt(page, 'ellipse', 220, 100, 80, 70);
  await activateTool(page, 'select');
  const first = await worldPoint(page, 130, 125);
  const second = await worldPoint(page, 260, 135);
  await page.mouse.click(first.x, first.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(second.x, second.y);
  await page.keyboard.up('Shift');
  await expect(page.locator('#contextual-summary')).toContainText('2 objects selected · Mixed selection');
  await expect(page.locator('[data-context-command="group"]')).toBeEnabled();

  // Group selection exposes enabled Ungroup.
  await page.locator('[data-context-command="group"]').click();
  await expect(page.locator('[data-context-command="ungroup"]')).toBeEnabled();

  // A closed path gates Smooth path behind an open-path prerequisite.
  await drawShapeAt(page, 'polygon', 400, 100, 70, 70);
  await activateTool(page, 'select');
  const polyPoint = await worldPoint(page, 435, 135);
  await page.mouse.click(polyPoint.x, polyPoint.y);
  await expect(page.locator('#contextual-summary')).toContainText('1 object selected · Path');
  const smoothAction = page.locator('[data-context-command="smooth"]');
  await expect(smoothAction).toBeVisible();
  await expect(smoothAction).toBeDisabled();
  await expect(smoothAction).toHaveAttribute('title', /open path/i);
});

test('taskbar commands are keyboard operable and keep accessible focus order', async ({ page }) => {
  await drawRectAt(page, 100, 100);
  await expect(page.locator('[data-context-command="group"]')).toBeAttached(); // the strip follows the selection a frame later

  const commands = await page.$$eval('.contextual-action', (buttons) => buttons.map((button) => button.dataset.contextCommand));
  expect(commands).toEqual(['group', 'ungroup', 'duplicate', 'front', 'back', 'delete']);

  // DOM nodes stay stable while the pointer is active over the canvas.
  await page.evaluate(() => { window.__stableAction = document.querySelector('[data-context-command="duplicate"]'); });
  const canvas = await page.locator('#editor-canvas').boundingBox();
  await page.mouse.move(canvas.x + 200, canvas.y + 200);
  await page.mouse.move(canvas.x + 260, canvas.y + 260);
  await page.waitForTimeout(120);
  expect(await page.evaluate(() => document.querySelector('[data-context-command="duplicate"]') === window.__stableAction)).toBe(true);

  // Enter on a focused action runs it; Tab walks the strip in DOM order.
  await page.locator('[data-context-command="duplicate"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#object-count')).toHaveText('2 objects');
  await page.locator('[data-context-command="duplicate"]').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-context-command="front"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-context-command="back"]')).toBeFocused();
});

test('taskbar keyboard shortcuts duplicate and arrange the selection', async ({ page }) => {
  await drawRectAt(page, 100, 100);
  await activateTool(page, 'select');

  await page.keyboard.press('Control+d');
  await expect(page.locator('#object-count')).toHaveText('2 objects');

  await page.keyboard.press('Control+Shift+]');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#status-text')).toContainText('Undo: Bring to front');
});

test('Illustrator toolbar chrome: columns, Edit Toolbar, Alt+click cycling, draw modes, tear-off', async ({ page }) => {
  // Columns toggle persists.
  const rail = page.locator('.tool-rail');
  const before = await rail.evaluate((node) => node.classList.contains('two-col'));
  await page.locator('#toolbar-columns').click();
  expect(await rail.evaluate((node) => node.classList.contains('two-col'))).toBe(!before);

  // Edit Toolbar hides a slot, keeps its hotkey.
  await page.locator('#edit-toolbar').click();
  await page.locator('[data-toolbar-family="slice"]').uncheck();
  await expect(page.locator('.tool-family[data-family="slice"]')).toBeHidden();
  await page.locator('[data-toolbar-preset="advanced"]').click();
  await expect(page.locator('.tool-family[data-family="slice"]')).toBeVisible();
  await page.keyboard.press('Escape');

  // Alt+click cycles the group's tool (rect → roundRect).
  const shape = page.locator('.tool-family[data-family="shape"] [data-family-current]');
  await shape.click({ modifiers: ['Alt'] });
  await expect(page.locator('.tool-family[data-family="shape"] [data-family-current]')).toHaveAttribute('data-tool', 'roundRect');

  // Draw Behind sends new shapes to the bottom.
  await page.locator('[data-draw-mode="behind"]').click();
  expect(await page.evaluate(() => window.vectorizeEditor.store.currentDrawMode())).toBe('behind');
  await page.locator('[data-draw-mode="normal"]').click();

  // Tear-off creates a floating palette whose tools are selectable.
  await page.locator('.tool-family[data-family="shape"] .tool-flyout-trigger').click();
  await page.locator('[data-tearoff="shape"]').click();
  await expect(page.locator('.tool-tearoff[data-tearoff-family="shape"]')).toBeVisible();
  await page.locator('.tool-tearoff [data-tool="star"]').click();
  expect(await page.evaluate(() => window.vectorizeEditor.store.activeTool.peek())).toBe('star');
});
