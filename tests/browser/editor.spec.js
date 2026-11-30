import { test, expect } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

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

test.beforeEach(async ({ page }) => {
  await page.goto('/editor');
  await expect(page.locator('#editor-canvas')).toBeVisible();
  await expect(page.locator('.app-shell')).toBeVisible();
});

test('browser boots the editor shell and exposes implemented toolbar tools', async ({ page }) => {
  const selectionTool = page.locator('button[data-tool="select"][aria-label="Selection Tool"]');
  await expect(selectionTool).toHaveCount(1);
  await expect(selectionTool).toBeVisible();
  await expect(selectionTool).toBeEnabled();
  await expect(page.locator('button[data-tool="rect"]')).toHaveCount(1);
  await expect(page.locator('button[data-tool="rect"]')).toBeEnabled();
  await expect(page.locator('button[data-tool="ellipse"]')).toHaveCount(1);
  await expect(page.locator('button[data-tool="ellipse"]')).toBeEnabled();
  await expect(page.locator('button[data-tool="line"]')).toHaveCount(1);
  await expect(page.locator('button[data-tool="line"]')).toBeEnabled();
  await expect(page.locator('#object-count')).toHaveText('0 objects');
  await expect(page.locator('#editor-canvas .scene')).toHaveAttribute('transform', /translate/);
});

test('rectangle drag renders a live ghost, commits geometry, selects and supports undo/redo', async ({ page }) => {
  await page.locator('[data-tool="rect"]').click();
  const start = await worldPoint(page, 120, 110);
  const end = await worldPoint(page, 260, 220);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await expect(page.locator('#editor-canvas .ghost-rect')).toHaveAttribute('visibility', 'visible');
  await page.mouse.up();

  const shape = page.locator('#editor-canvas [data-id]').first();
  await expect(shape).toHaveCount(1);
  await expect(shape).toHaveAttribute('x', '120');
  await expect(shape).toHaveAttribute('width', '140');
  await expect(page.locator('#object-count')).toHaveText('1 object');

  await page.locator('[data-tool="select"]').click();
  const center = await worldPoint(page, 190, 165);
  await page.mouse.click(center.x, center.y);
  await expect(page.locator('#editor-canvas .sel-outline')).toHaveAttribute('visibility', 'visible');
  await expect(page.locator('#editor-canvas .handles')).not.toHaveAttribute('display', 'none');

  const movedTo = await worldPoint(page, 230, 195);
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(movedTo.x, movedTo.y, { steps: 4 });
  await page.mouse.up();
  await expect(shape).toHaveAttribute('x', '160');

  await page.keyboard.press('Control+z');
  await expect(shape).toHaveAttribute('x', '120');
  await page.keyboard.press('Control+y');
  await expect(shape).toHaveAttribute('x', '160');
});

test('ellipse and line tools show geometry-specific SVG previews', async ({ page }) => {
  await page.locator('[data-tool="ellipse"]').click();
  const ellipseStart = await worldPoint(page, 300, 120);
  const ellipseEnd = await worldPoint(page, 420, 210);
  await page.mouse.move(ellipseStart.x, ellipseStart.y);
  await page.mouse.down();
  await page.mouse.move(ellipseEnd.x, ellipseEnd.y, { steps: 3 });
  await expect(page.locator('#editor-canvas .ghost-ellipse')).toHaveAttribute('visibility', 'visible');
  await page.mouse.up();
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(1);

  await page.locator('[data-tool="line"]').click();
  const lineStart = await worldPoint(page, 460, 120);
  const lineEnd = await worldPoint(page, 560, 200);
  await page.mouse.move(lineStart.x, lineStart.y);
  await page.mouse.down();
  await page.mouse.move(lineEnd.x, lineEnd.y, { steps: 3 });
  await expect(page.locator('#editor-canvas .ghost-line')).toHaveAttribute('visibility', 'visible');
  await page.mouse.up();
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(2);
  await expect(page.locator('#editor-canvas [data-id]').last()).toHaveJSProperty('tagName', 'line');
});

test('pointer cancellation clears an in-progress shape preview without creating artwork', async ({ page }) => {
  await page.locator('[data-tool="rect"]').click();
  const start = await worldPoint(page, 150, 150);
  const end = await worldPoint(page, 250, 240);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 3 });
  await expect(page.locator('#editor-canvas .ghost-rect')).toHaveAttribute('visibility', 'visible');
  await page.locator('#editor-canvas').dispatchEvent('pointercancel', {
    pointerId: 1,
    pointerType: 'mouse',
    bubbles: true,
  });
  await expect(page.locator('#editor-canvas .ghost-rect')).toHaveAttribute('visibility', 'hidden');
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(0);
  await page.mouse.up();
});

test('SVG import creates real shapes and SVG export downloads a valid document', async ({ page }) => {
  const svgSource = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><rect x="20" y="30" width="120" height="80" fill="#ff0000"/><ellipse cx="240" cy="120" rx="50" ry="35" fill="#00aa00"/></svg>';
  await page.locator('#open-svg-input').setInputFiles({
    name: 'browser-fixture.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(svgSource),
  });
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(2);
  await expect(page.locator('#object-count')).toHaveText('2 objects');

  await page.locator('[data-menu="File"]').click();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('[data-command="svg"]').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('browser-fixture.svg');

  const directory = await mkdtemp(path.join(tmpdir(), 'vectorize-browser-'));
  try {
    const output = path.join(directory, download.suggestedFilename());
    await download.saveAs(output);
    const exported = await readFile(output, 'utf8');
    expect(exported).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(exported).toContain('<rect x="20" y="30" width="120" height="80"');
    expect(exported).toContain('<ellipse cx="240" cy="120" rx="50" ry="35"');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
