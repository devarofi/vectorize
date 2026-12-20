import { test, expect } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const browserFixtureSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><rect x="20" y="30" width="120" height="80" fill="#ff0000"/><ellipse cx="240" cy="120" rx="50" ry="35" fill="#00aa00"/></svg>';

async function samplePngPixels(page, png, points) {
  return page.evaluate(async ({ dataUrl, samples }) => {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    return samples.map(({ x, y }) => Array.from(context.getImageData(x, y, 1, 1).data));
  }, {
    dataUrl: `data:image/png;base64,${png.toString('base64')}`,
    samples: points,
  });
}

async function compareCanvasScreenshotToSvgBaseline(page, screenshot, baselineSvg) {
  const liveScene = await page.locator('#editor-canvas').evaluate((svg) => {
    const svgBounds = svg.getBoundingClientRect();
    const artboardBounds = svg.querySelector('.artboard').getBoundingClientRect();
    return {
      viewBox: svg.getAttribute('viewBox'),
      artboardTransform: svg.querySelector('.artboard')?.getAttribute('transform') || '',
      sceneTransform: svg.querySelector('.scene')?.getAttribute('transform') || '',
      artboardPixelBounds: {
        left: artboardBounds.left - svgBounds.left,
        top: artboardBounds.top - svgBounds.top,
        right: artboardBounds.right - svgBounds.left,
        bottom: artboardBounds.bottom - svgBounds.top,
      },
    };
  });

  return page.evaluate(async ({ screenshotDataUrl, baselineSource, liveScene }) => {
    const loadImage = async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return image;
    };
    const actualImage = await loadImage(screenshotDataUrl);
    const parsedBaseline = new DOMParser().parseFromString(baselineSource, 'image/svg+xml');
    if (parsedBaseline.querySelector('parsererror')) throw new Error('Visual baseline SVG is invalid');

    const expectedSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    expectedSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    expectedSvg.setAttribute('width', String(actualImage.width));
    expectedSvg.setAttribute('height', String(actualImage.height));
    expectedSvg.setAttribute('viewBox', liveScene.viewBox);

    const baselineStyle = parsedBaseline.querySelector('style');
    const artboard = parsedBaseline.querySelector('#baseline-artboard');
    const scene = parsedBaseline.querySelector('#baseline-scene');
    if (!artboard || !scene) throw new Error('Visual baseline must define #baseline-artboard and #baseline-scene');

    if (baselineStyle) expectedSvg.append(baselineStyle.cloneNode(true));
    const expectedArtboard = artboard.cloneNode(true);
    expectedArtboard.setAttribute('transform', liveScene.artboardTransform);
    const expectedScene = scene.cloneNode(true);
    expectedScene.setAttribute('transform', liveScene.sceneTransform);
    expectedSvg.append(expectedArtboard, expectedScene);

    const baselineUrl = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(expectedSvg)], {
      type: 'image/svg+xml',
    }));
    try {
      const expectedImage = await loadImage(baselineUrl);
      const canvas = document.createElement('canvas');
      canvas.width = actualImage.width;
      canvas.height = actualImage.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Unable to create a canvas for visual comparison');

      context.drawImage(actualImage, 0, 0);
      const actualPixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(expectedImage, 0, 0, canvas.width, canvas.height);
      const expectedPixels = context.getImageData(0, 0, canvas.width, canvas.height).data;

      // The screenshot also contains the editor's CSS grid/background behind
      // the transparent SVG. The golden reference intentionally covers artwork
      // only, so compare the artboard's visible bounds rather than the workspace.
      const bounds = liveScene.artboardPixelBounds;
      // Fractional artboard edges are composited against the workspace in the
      // live screenshot, but remain partially transparent in the SVG reference.
      // Exclude only those partially covered boundary pixels; compare the fully
      // covered artboard interior at the original strict pixel tolerance.
      const left = Math.max(0, Math.ceil(bounds.left));
      const top = Math.max(0, Math.ceil(bounds.top));
      const right = Math.min(canvas.width, Math.floor(bounds.right));
      const bottom = Math.min(canvas.height, Math.floor(bounds.bottom));
      let differentPixels = 0;
      let comparedPixels = 0;
      let maximumChannelDifference = 0;
      let maximumDifferenceAt = null;
      let differenceBounds = { left: right, top: bottom, right: left, bottom: top };
      const regionCounts = { top: 0, right: 0, bottom: 0, left: 0, center: 0 };
      for (let y = top; y < bottom; y += 1) {
        for (let x = left; x < right; x += 1) {
          const index = (y * canvas.width + x) * 4;
          comparedPixels += 1;
          let pixelDifference = false;
          for (let channel = 0; channel < 4; channel += 1) {
            const difference = Math.abs(actualPixels[index + channel] - expectedPixels[index + channel]);
            if (difference > maximumChannelDifference) {
              maximumChannelDifference = difference;
              maximumDifferenceAt = { x, y, channel, actual: actualPixels[index + channel], expected: expectedPixels[index + channel] };
            }
            if (difference > 10) pixelDifference = true;
          }
          if (pixelDifference) {
            differentPixels += 1;
            differenceBounds.left = Math.min(differenceBounds.left, x);
            differenceBounds.top = Math.min(differenceBounds.top, y);
            differenceBounds.right = Math.max(differenceBounds.right, x);
            differenceBounds.bottom = Math.max(differenceBounds.bottom, y);
            const edge = Math.min(x - left, right - 1 - x, y - top, bottom - 1 - y);
            if (edge < 2) {
              if (y - top < 2) regionCounts.top += 1;
              else if (right - 1 - x < 2) regionCounts.right += 1;
              else if (bottom - 1 - y < 2) regionCounts.bottom += 1;
              else regionCounts.left += 1;
            } else {
              regionCounts.center += 1;
            }
          }
        }
      }

      return {
        width: canvas.width,
        height: canvas.height,
        differentPixels,
        totalPixels: comparedPixels,
        diffRatio: comparedPixels ? differentPixels / comparedPixels : 1,
        maximumChannelDifference,
        maximumDifferenceAt,
        differenceBounds: differentPixels ? differenceBounds : null,
        regionCounts,
        artboardPixelBounds: bounds,
        expectedPngBase64: canvas.toDataURL('image/png').split(',')[1],
      };
    } finally {
      URL.revokeObjectURL(baselineUrl);
    }
  }, {
    screenshotDataUrl: `data:image/png;base64,${screenshot.toString('base64')}`,
    baselineSource: baselineSvg,
    liveScene,
  });
}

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
    const trigger = flyout.locator('.tool-flyout-trigger');
    await trigger.click();
    // The trigger toggles rather than opens: when the menu was already open (or
    // a scroll event closed it during the click's actionability check) the item
    // stays hidden. Reopen deterministically, then fail fast instead of retrying
    // a hidden item until the test timeout.
    if (!(await item.isVisible())) await trigger.click();
    await expect(item).toBeVisible();
    await item.click();
    return;
  }
  // A tool exposed as its family's current tool has no flyout entry.
  if (await page.locator(`[data-family-current][data-tool="${toolId}"]`).count()) return;
  throw new Error(`Tool is not exposed in the toolbar or a flyout: ${toolId}`);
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
  await expect(page.locator('[data-flyout-item="ellipse"]')).toHaveCount(1);
  await activateTool(page, 'ellipse');
  await expect(page.locator('[data-tool="ellipse"]')).toHaveClass(/active/);
  await activateTool(page, 'line');
  await expect(page.locator('#object-count')).toHaveText('0 objects');
  await expect(page.locator('#editor-canvas .scene')).toHaveAttribute('transform', /translate/);
});

test('rectangle drag renders a live ghost, commits geometry, selects and supports undo/redo', async ({ page }) => {
  await activateTool(page, 'rect');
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

  await activateTool(page, 'select');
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

test('clipboard shortcuts and the Edit menu copy, cut and paste artwork', async ({ page }) => {
  await activateTool(page, 'rect');
  const start = await worldPoint(page, 120, 110);
  const end = await worldPoint(page, 200, 170);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 3 });
  await page.mouse.up();
  await expect(page.locator('#object-count')).toHaveText('1 object');

  await activateTool(page, 'select');
  const center = await worldPoint(page, 160, 140);
  await page.mouse.click(center.x, center.y);
  await expect(page.locator('#editor-canvas .sel-outline')).toHaveAttribute('visibility', 'visible');

  await page.keyboard.press('Control+c');
  await expect(page.locator('#status-text')).toHaveText('Copied 1 object');
  await page.keyboard.press('Control+v');
  await expect(page.locator('#object-count')).toHaveText('2 objects');
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(2);
  await expect(page.locator('#editor-canvas [data-id]').nth(1)).toHaveAttribute('x', '132');

  await page.keyboard.press('Control+x');
  await expect(page.locator('#object-count')).toHaveText('1 object');
  await expect(page.locator('#status-text')).toHaveText('Cut 1 object');
  await page.keyboard.press('Control+v');
  await expect(page.locator('#object-count')).toHaveText('2 objects');

  await page.locator('[data-menu="Edit"]').click();
  await expect(page.locator('.menu-item[data-command="cut"]')).toBeEnabled();
  await expect(page.locator('.menu-item[data-command="copy"]')).toBeEnabled();
  await expect(page.locator('.menu-item[data-command="paste"]')).toBeEnabled();
  await page.locator('.menu-item[data-command="cut"]').click();
  await expect(page.locator('#object-count')).toHaveText('1 object');
  await expect(page.locator('#status-text')).toHaveText('Cut 1 object');
  await page.locator('[data-menu="Edit"]').click();
  await page.locator('.menu-item[data-command="paste"]').click();
  await expect(page.locator('#object-count')).toHaveText('2 objects');
  await expect(page.locator('#status-text')).toHaveText('Pasted 1 object');

  await page.keyboard.press('Control+z');
  await expect(page.locator('#object-count')).toHaveText('1 object');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#object-count')).toHaveText('2 objects');
});

test('ellipse and line tools show geometry-specific SVG previews', async ({ page }) => {
  await activateTool(page, 'ellipse');
  const ellipseStart = await worldPoint(page, 300, 120);
  const ellipseEnd = await worldPoint(page, 420, 210);
  await page.mouse.move(ellipseStart.x, ellipseStart.y);
  await page.mouse.down();
  await page.mouse.move(ellipseEnd.x, ellipseEnd.y, { steps: 3 });
  await expect(page.locator('#editor-canvas .ghost-ellipse')).toHaveAttribute('visibility', 'visible');
  await page.mouse.up();
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(1);

  await activateTool(page, 'line');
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

test('shape tools share profile-driven path ghosts and live dimension feedback', async ({ page }) => {
  // Eight tool drags with live-preview assertions; finishes quickly alone but
  // needs headroom when several browser workers share CPU.
  test.setTimeout(90_000);
  await activateTool(page, 'rect');
  let start = await worldPoint(page, 80, 80);
  let end = await worldPoint(page, 180, 150);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 3 });
  await expect(page.locator('#editor-canvas .interaction-dimensions')).toHaveAttribute('visibility', 'visible');
  await page.mouse.up();
  await expect(page.locator('#editor-canvas .interaction-dimensions')).toHaveAttribute('visibility', 'hidden');

  await activateTool(page, 'roundRect');
  start = await worldPoint(page, 100, 200);
  end = await worldPoint(page, 210, 280);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 3 });
  await expect(page.locator('#editor-canvas .ghost-rect')).toHaveAttribute('rx', /[1-9]/);
  await page.mouse.up();

  for (const [tool, origin, target] of [
    ['star', [220, 80], [320, 180]],
    ['polygon', [330, 80], [430, 180]],
    ['arc', [440, 80], [540, 180]],
    ['spiral', [80, 250], [180, 350]],
    ['rectGrid', [200, 220], [300, 320]],
    ['polarGrid', [360, 220], [460, 320]],
  ]) {
    await activateTool(page, tool);
    start = await worldPoint(page, ...origin);
    end = await worldPoint(page, ...target);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 3 });
    await expect(page.locator('#editor-canvas .ghost-path')).toHaveAttribute('visibility', 'visible');
    await expect(page.locator('#editor-canvas .ghost-path')).toHaveAttribute('d', /M/);
    await page.mouse.up();
  }
  // Each grid is one group, so it adds a wrapper node around its parts.
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(34);
});

test('pointer cancellation clears an in-progress shape preview without creating artwork', async ({ page }) => {
  await activateTool(page, 'rect');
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

test('PNG export downloads a valid raster with document dimensions and artwork pixels', async ({ page }) => {
  await page.locator('#open-svg-input').setInputFiles({
    name: 'browser-fixture.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(browserFixtureSvg),
  });
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(2);

  await page.locator('[data-menu="File"]').click();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('[data-command="png"]').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('browser-fixture.png');

  const directory = await mkdtemp(path.join(tmpdir(), 'vectorize-png-'));
  try {
    const output = path.join(directory, download.suggestedFilename());
    await download.saveAs(output);
    const png = await readFile(output);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(png.readUInt32BE(16)).toBe(640);
    expect(png.readUInt32BE(20)).toBe(480);

    const pixels = await samplePngPixels(page, png, [
      { x: 80, y: 70 },
      { x: 240, y: 120 },
      { x: 500, y: 400 },
    ]);
    expect(pixels).toEqual([
      [255, 0, 0, 255],
      [0, 170, 0, 255],
      [0, 0, 0, 0],
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('PNG export reports a failure when the browser cannot encode the canvas', async ({ page }) => {
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = function toBlob(callback) {
      callback(null);
    };
  });
  await page.locator('[data-menu="File"]').click();
  const dialogPromise = page.waitForEvent('dialog');
  // Do not await click() before handling the dialog: Playwright can keep the
  // click action pending while the browser's alert blocks the page.
  const clickPromise = page.locator('[data-command="png"]').click();
  const dialog = await dialogPromise;
  expect(dialog.message()).toBe('PNG export failed.');
  await dialog.accept();
  await clickPromise;
});

test('SVG renderer paints imported artwork with expected pixels in a real browser screenshot', async ({ page }) => {
  await page.locator('#open-svg-input').setInputFiles({
    name: 'visual-fixture.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(browserFixtureSvg),
  });
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(2);

  const canvas = page.locator('#editor-canvas');
  const bounds = await canvas.boundingBox();
  const screenshot = await canvas.screenshot();
  const rectPoint = await worldPoint(page, 80, 70);
  const ellipsePoint = await worldPoint(page, 240, 120);
  const artboardPoint = await worldPoint(page, 500, 400);
  const samples = [rectPoint, ellipsePoint, artboardPoint].map((point) => ({
    x: Math.round(point.x - bounds.x),
    y: Math.round(point.y - bounds.y),
  }));
  const pixels = await samplePngPixels(page, screenshot, samples);
  expect(pixels).toEqual([
    [255, 0, 0, 255],
    [0, 170, 0, 255],
    [255, 255, 255, 255],
  ]);
});

test('SVG renderer matches the approved visual baseline within the pixel-diff tolerance', async ({ page }, testInfo) => {
  await page.locator('#open-svg-input').setInputFiles({
    name: 'visual-baseline-fixture.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(browserFixtureSvg),
  });
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(2);

  const screenshot = await page.locator('#editor-canvas').screenshot();
  const baselineSvg = await readFile(new URL('../visual/baselines/imported-artwork.svg', import.meta.url), 'utf8');
  const comparison = await compareCanvasScreenshotToSvgBaseline(page, screenshot, baselineSvg);

  if (comparison.diffRatio > 0.002) {
    await testInfo.attach('actual-canvas.png', { body: screenshot, contentType: 'image/png' });
    await testInfo.attach('approved-baseline.png', {
      body: Buffer.from(comparison.expectedPngBase64, 'base64'),
      contentType: 'image/png',
    });
  }

  expect(
    comparison.diffRatio,
    `Artboard visual diff ${(comparison.diffRatio * 100).toFixed(3)}% (${comparison.differentPixels}/${comparison.totalPixels} compared pixels), max channel delta ${comparison.maximumChannelDifference} at ${JSON.stringify(comparison.maximumDifferenceAt)}, mismatch bounds ${JSON.stringify(comparison.differenceBounds)}, edge/center counts ${JSON.stringify(comparison.regionCounts)}, artboard ${JSON.stringify(comparison.artboardPixelBounds)}; allowed 0.200%`,
  ).toBeLessThanOrEqual(0.002);
});

test('SVG import creates real shapes and SVG export downloads a valid document', async ({ page }) => {
  const svgSource = browserFixtureSvg;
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


test('selection rotation handle rotates the selected object and supports undo', async ({ page }) => {
  await activateTool(page, 'rect');
  const start = await worldPoint(page, 210, 180);
  const end = await worldPoint(page, 330, 240);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 3 });
  await page.mouse.up();

  await activateTool(page, 'select');
  const object = page.locator('#editor-canvas [data-id]').first();
  const center = await worldPoint(page, 270, 210);
  await page.mouse.click(center.x, center.y);
  const rotationHandle = page.locator('#editor-canvas .rotation-handle');
  await expect(page.locator('#editor-canvas .rotation-controls')).not.toHaveAttribute('display', 'none');
  await expect(rotationHandle).toHaveCount(1);
  const grip = await rotationHandle.evaluate((node) => {
    const svg = node.ownerSVGElement.getBoundingClientRect();
    return { x: svg.left + Number(node.getAttribute('cx')), y: svg.top + Number(node.getAttribute('cy')) };
  });
  const outline = await page.locator('#editor-canvas .sel-outline').evaluate((node) => ({
    x: Number(node.getAttribute('x')),
    y: Number(node.getAttribute('y')),
    width: Number(node.getAttribute('width')),
    height: Number(node.getAttribute('height')),
    left: node.ownerSVGElement.getBoundingClientRect().left,
    top: node.ownerSVGElement.getBoundingClientRect().top,
  }));
  const pivot = {
    x: outline.left + outline.x + outline.width / 2,
    y: outline.top + outline.y + outline.height / 2,
  };
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(pivot.x + 70, pivot.y, { steps: 5 });
  await page.mouse.up();

  await expect(object).toHaveJSProperty('tagName', 'path');
  const objectId = await object.getAttribute('data-id');
  await expect(page.locator(`#editor-canvas [data-id="${objectId}"]`)).toHaveCount(1);
  await expect(object).toHaveAttribute('d', /M/);
  await page.keyboard.press('Control+z');
  await expect(object).toHaveJSProperty('tagName', 'rect');
  await expect(page.locator(`#editor-canvas [data-id="${objectId}"]`)).toHaveCount(1);
});


test('group and ungroup update SVG hierarchy and the Layers object tree', async ({ page }) => {
  await activateTool(page, 'rect');
  for (const [x, y] of [[100, 100], [240, 100]]) {
    const start = await worldPoint(page, x, y);
    const end = await worldPoint(page, x + 70, y + 60);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 3 });
    await page.mouse.up();
  }

  // Creating another object should replace the previous selection rather
  // than silently leaving every newly-created object multi-selected.
  await expect(page.locator('#selection-hint')).toContainText('1 object(s) selected.');

  await activateTool(page, 'select');
  let first = await worldPoint(page, 135, 130);
  let second = await worldPoint(page, 275, 130);
  await page.mouse.click(first.x, first.y);
  await expect(page.locator('[data-context-command="duplicate"]')).toBeVisible();
  await page.locator('[data-context-command="duplicate"]').click();
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(3);
  await page.keyboard.press('Control+z');
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(2);

  await page.mouse.click(first.x, first.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(second.x, second.y);
  await page.keyboard.up('Shift');
  await expect(page.locator('#editor-canvas .sel-outline')).toHaveAttribute('visibility', 'visible');

  await page.locator('[data-panel-tab="layers"]').click();
  await page.locator('[data-menu="Object"]').click();
  await page.locator('[data-command="group"]').click();

  const group = page.locator('#editor-canvas g[data-id]');
  await expect(group).toHaveCount(1);
  await expect(group.locator(':scope > rect, :scope > ellipse')).toHaveCount(2);
  await expect(page.locator('.layer-object-tree .layer-object-row')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Select Group' })).toHaveCount(1);

  await page.locator('[data-menu="Object"]').click();
  await page.locator('[data-command="ungroup"]').click();
  await expect(page.locator('#editor-canvas g[data-id]')).toHaveCount(0);
  await expect(page.locator('#editor-canvas [data-id]')).toHaveCount(2);
  await expect(page.locator('.layer-object-tree .layer-object-row')).toHaveCount(2);

  await page.keyboard.press('Control+z');
  await expect(page.locator('#editor-canvas g[data-id]')).toHaveCount(1);
  await page.keyboard.press('Control+y');
  await expect(page.locator('#editor-canvas g[data-id]')).toHaveCount(0);
});


test('Direct Selection moves path anchors and Anchor Point Tool creates mirrored Bézier handles', async ({ page }) => {
  const document = {
    id: 'bezier-document',
    name: 'Bézier editing',
    width: 640,
    height: 480,
    layers: [{
      id: 'bezier-layer',
      name: 'Layer 1',
      visible: true,
      shapes: [{
        id: 'bezier-path',
        kind: 'path',
        name: 'Bezier path',
        visible: true,
        style: { fill: null, stroke: '#1e3a8a', strokeWidth: 3, opacity: 1 },
        geometry: {
          closed: false,
          points: [{ x: 100, y: 150 }, { x: 250, y: 150 }, { x: 400, y: 150 }],
        },
      }],
    }],
  };
  await page.locator('#open-document-input').setInputFiles({
    name: 'bezier.vectorize.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(document)),
  });

  await activateTool(page, 'directSelect');
  let point = await worldPoint(page, 170, 150);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('#editor-canvas .path-anchor')).toHaveCount(3);

  const original = await page.locator('#editor-canvas [data-id="bezier-path"]').getAttribute('d');
  const anchor = await worldPoint(page, 250, 150);
  const moved = await worldPoint(page, 270, 190);
  await page.mouse.move(anchor.x, anchor.y);
  await page.mouse.down();
  await page.mouse.move(moved.x, moved.y, { steps: 4 });
  await page.mouse.up();
  const movedPath = await page.locator('#editor-canvas [data-id="bezier-path"]').getAttribute('d');
  expect(movedPath).not.toBe(original);
  expect(movedPath).toContain('270 190');

  await activateTool(page, 'anchor');
  const movedAnchor = await worldPoint(page, 270, 190);
  const handleEnd = await worldPoint(page, 300, 130);
  await page.mouse.move(movedAnchor.x, movedAnchor.y);
  await page.mouse.down();
  await page.mouse.move(handleEnd.x, handleEnd.y, { steps: 4 });
  await page.mouse.up();
  const curvedPath = await page.locator('#editor-canvas [data-id="bezier-path"]').getAttribute('d');
  expect(curvedPath).toContain(' C ');
  await expect(page.locator('#editor-canvas .path-handle')).toHaveCount(2);

  await page.keyboard.press('Control+z');
  const restoredPath = await page.locator('#editor-canvas [data-id="bezier-path"]').getAttribute('d');
  expect(restoredPath).toBe(movedPath);
  await page.keyboard.press('Control+z');
  await expect(page.locator('#editor-canvas [data-id="bezier-path"]')).toHaveAttribute('d', original);
  await page.keyboard.press('Control+y');
  await expect(page.locator('#editor-canvas [data-id="bezier-path"]')).toHaveAttribute('d', movedPath);
  await page.keyboard.press('Control+y');
  await expect(page.locator('#editor-canvas [data-id="bezier-path"]')).toHaveAttribute('d', curvedPath);

  await activateTool(page, 'addAnchor');
  // The previous handle edit curved the first segment. Target a point on
  // that cubic (t = 0.25), not the old straight-line midpoint.
  const t = 0.25;
  const u = 1 - t;
  const segmentX = u ** 3 * 100 + 3 * u ** 2 * t * 100 + 3 * u * t ** 2 * 240 + t ** 3 * 270;
  const segmentY = u ** 3 * 150 + 3 * u ** 2 * t * 150 + 3 * u * t ** 2 * 250 + t ** 3 * 190;
  const segmentPoint = await worldPoint(page, segmentX, segmentY);
  await page.mouse.click(segmentPoint.x, segmentPoint.y);
  await expect(page.locator('#editor-canvas .path-anchor')).toHaveCount(4);

  await activateTool(page, 'deleteAnchor');
  await page.mouse.click(segmentPoint.x, segmentPoint.y);
  await expect(page.locator('#editor-canvas .path-anchor')).toHaveCount(3);
});


test('SVG import and export preserve nested groups and cubic Bézier paths', async ({ page }) => {
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
    <g id="outer" aria-label="Outer group">
      <g id="inner" aria-label="Inner group">
        <path d="M 100 150 C 130 40 220 40 250 150 L 400 150" fill="none" stroke="#1e3a8a" stroke-width="3"/>
      </g>
      <rect x="420" y="100" width="60" height="50" fill="#ff0000"/>
    </g>
  </svg>`;
  await page.locator('#open-svg-input').setInputFiles({
    name: 'nested-bezier.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(source),
  });
  const importedGroups = page.locator('#editor-canvas g[data-id]');
  await expect(importedGroups).toHaveCount(2);
  await expect(importedGroups.first().locator(':scope > g[data-id]')).toHaveCount(1);
  await expect(page.locator('#editor-canvas path[data-id]')).toHaveAttribute('d', / C /);
  await expect(page.locator('.layer-object-row')).toHaveCount(4);

  await page.locator('[data-menu="File"]').click();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('[data-command="svg"]').click();
  const download = await downloadPromise;
  const directory = await mkdtemp(path.join(tmpdir(), 'vectorize-svg-roundtrip-'));
  try {
    const output = path.join(directory, download.suggestedFilename());
    await download.saveAs(output);
    const exported = await readFile(output, 'utf8');
    expect(exported).toContain('aria-label="Outer group"');
    expect(exported).toContain('aria-label="Inner group"');
    expect(exported).toContain(' C ');

    await page.locator('#open-svg-input').setInputFiles({
      name: 'roundtrip.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(exported),
    });
    const roundTripGroups = page.locator('#editor-canvas g[data-id]');
    await expect(roundTripGroups).toHaveCount(2);
    await expect(roundTripGroups.first().locator(':scope > g[data-id]')).toHaveCount(1);
    await expect(page.locator('#editor-canvas path[data-id]')).toHaveAttribute('d', / C /);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('tool flyouts support keyboard navigation, selection and Escape dismissal', async ({ page }) => {
  const trigger = page.getByRole('button', { name: 'More Pen tools' });
  await trigger.click();
  const menu = page.getByRole('menu', { name: 'Pen tools' });
  await expect(menu).toBeVisible();
  const addAnchor = menu.getByRole('menuitemradio', { name: 'Add Anchor Point Tool' });
  await expect(addAnchor).toHaveAttribute('aria-checked', 'false');
  await expect(addAnchor).toBeFocused();

  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitemradio', { name: 'Delete Anchor Point Tool' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitemradio', { name: /^Anchor Point Tool/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();
  await expect(page.locator('.tool-family[data-family="pen"] [data-tool="anchor"]')).toHaveClass(/active/);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');

  await trigger.click();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('contextual taskbar exposes actions based on selection and performs duplicate and group workflows', async ({ page }) => {
  const drawRect = async (x, y) => {
    const start = await worldPoint(page, x, y);
    const end = await worldPoint(page, x + 60, y + 50);
    await activateTool(page, 'rect');
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 3 });
    await page.mouse.up();
  };

  await expect(page.locator('#contextual-summary')).toContainText('Selection Tool');
  await drawRect(100, 100);
  await drawRect(230, 100);
  await activateTool(page, 'select');
  const first = await worldPoint(page, 130, 125);
  const second = await worldPoint(page, 260, 125);
  await page.mouse.click(first.x, first.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(second.x, second.y);
  await page.keyboard.up('Shift');

  await expect(page.locator('#contextual-summary')).toContainText('2 objects selected');
  const groupAction = page.locator('[data-context-command="group"]');
  await expect(groupAction).toBeVisible();
  await groupAction.click();
  await expect(page.locator('#editor-canvas g[data-id]')).toHaveCount(1);
  await expect(page.locator('[data-context-command="ungroup"]')).toBeVisible();
  await page.locator('[data-context-command="ungroup"]').click();
  await expect(page.locator('#editor-canvas g[data-id]')).toHaveCount(0);
});

/* ---------------------------------------------------------------- */
/* Shift modifier gestures (docs/architecture/05-SHIFT-MODIFIER-PLAN) */
/* ---------------------------------------------------------------- */

/**
 * Overlay coordinates (selection handles, rotation grip) are CSS pixels inside
 * the canvas element, not world units, so they must not go through the scene
 * transform used by worldPoint().
 */
async function overlayPoint(page, x, y) {
  return page.locator('#editor-canvas').evaluate((svg, point) => {
    const rect = svg.getBoundingClientRect();
    return { x: rect.left + point.x, y: rect.top + point.y };
  }, { x, y });
}

/** Deep clone of the first selected shape, read from the live store. */
async function readSelectedShape(page) {
  return page.evaluate(() => {
    const { doc, selection } = window.vectorizeEditor.store;
    const id = selection.peek()[0];
    const walk = (nodes) => {
      for (const node of nodes || []) {
        if (!node) continue;
        if (node.id === id) return node;
        if (node.children) {
          const found = walk(node.children);
          if (found) return found;
        }
      }
      return null;
    };
    const shape = walk(doc.peek().layers.flatMap((layer) => layer.shapes));
    return shape ? JSON.parse(JSON.stringify(shape)) : null;
  });
}

/** Angle (degrees) currently shown by the rotation preview, or null. */
async function readRotationPreview(page) {
  return page.evaluate(() => window.vectorizeEditor.store.rotationPreview.value?.angle ?? null);
}

/** Screen-space move preview delta, or null when no move gesture is active. */
async function readMovePreview(page) {
  return page.evaluate(() => {
    const preview = window.vectorizeEditor.store.dragPreview.value;
    return preview ? { dx: preview.dx, dy: preview.dy } : null;
  });
}

async function dragBetween(page, from, to, { steps = 4 } = {}) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

test('Shift rotation snaps to 45 degree steps in the preview and the committed geometry', async ({ page }) => {
  const start = await worldPoint(page, 200, 180);
  const end = await worldPoint(page, 320, 240);
  await activateTool(page, 'rect');
  await dragBetween(page, start, end, { steps: 3 });

  await activateTool(page, 'select');
  const pivot = await worldPoint(page, 260, 210);
  await page.mouse.click(pivot.x, pivot.y);
  const gripWorld = await page.locator('#editor-canvas .rotation-handle').evaluate((node) => ({
    x: Number(node.getAttribute('cx')),
    y: Number(node.getAttribute('cy')),
  }));
  const grip = await overlayPoint(page, gripWorld.x, gripWorld.y);
  const radius = Math.hypot(grip.x - pivot.x, grip.y - pivot.y);
  const handleAngle = Math.atan2(grip.y - pivot.y, grip.x - pivot.x);
  const at = (degrees) => {
    const radians = handleAngle + degrees * Math.PI / 180;
    return { x: pivot.x + radius * Math.cos(radians), y: pivot.y + radius * Math.sin(radians) };
  };

  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  const free = at(40);
  await page.mouse.move(free.x, free.y, { steps: 6 });
  const continuous = await readRotationPreview(page);
  expect(continuous).toBeGreaterThan(35);
  expect(continuous).toBeLessThan(45);

  // Holding Shift mid-gesture re-snaps the same drag to the nearest 45 degrees.
  await page.keyboard.down('Shift');
  const nudged = at(41);
  await page.mouse.move(nudged.x, nudged.y, { steps: 2 });
  await expect.poll(() => readRotationPreview(page)).toBe(45);
  const previewed = await readRotationPreview(page);
  await page.mouse.up();
  await page.keyboard.up('Shift');

  const shape = await readSelectedShape(page);
  expect(shape).not.toBeNull();
  expect(shape.rotation).toBe(previewed);
  expect(shape.rotation % 45).toBe(0);

  // One undo restores the unrotated rectangle: the gesture is a single entry.
  await page.keyboard.press('Control+z');
  await expect(page.locator('#editor-canvas [data-id]').first()).toHaveJSProperty('tagName', 'rect');
  await page.keyboard.press('Control+y');
  await expect(page.locator('#editor-canvas [data-id]').first()).toHaveJSProperty('tagName', 'path');

  // Without Shift rotation stays continuous, so the same 40 degree drag is kept.
  await page.keyboard.press('Control+z');
  await page.mouse.click(pivot.x, pivot.y);
  await expect(page.locator('#contextual-summary')).toContainText('1 object selected');
  const gripAgain = await page.locator('#editor-canvas .rotation-handle').evaluate((node) => ({
    x: Number(node.getAttribute('cx')),
    y: Number(node.getAttribute('cy')),
  }));
  const gripPoint = await overlayPoint(page, gripAgain.x, gripAgain.y);
  const freePoint = {
    x: pivot.x + radius * Math.cos(handleAngle + 40 * Math.PI / 180),
    y: pivot.y + radius * Math.sin(handleAngle + 40 * Math.PI / 180),
  };
  await page.mouse.move(gripPoint.x, gripPoint.y);
  await page.mouse.down();
  await page.mouse.move(freePoint.x, freePoint.y, { steps: 6 });
  await page.mouse.up();
  const unconstrained = await readSelectedShape(page);
  expect(unconstrained.rotation).toBeGreaterThan(35);
  expect(unconstrained.rotation).toBeLessThan(45);
});

test('Shift draws a square rectangle, a circular ellipse and a 45 degree line', async ({ page }) => {
  await activateTool(page, 'rect');
  await page.keyboard.down('Shift');
  await dragBetween(page, await worldPoint(page, 120, 110), await worldPoint(page, 260, 220), { steps: 3 });
  await page.keyboard.up('Shift');
  const square = page.locator('#editor-canvas [data-id]').first();
  await expect(square).toHaveAttribute('x', '120');
  await expect(square).toHaveAttribute('y', '110');
  await expect(square).toHaveAttribute('width', '140');
  await expect(square).toHaveAttribute('height', '140');

  // Dragging up-left must produce a square in that quadrant too.
  await page.keyboard.down('Shift');
  await dragBetween(page, await worldPoint(page, 300, 400), await worldPoint(page, 200, 320), { steps: 3 });
  await page.keyboard.up('Shift');
  const negativeSquare = page.locator('#editor-canvas [data-id]').nth(1);
  await expect(negativeSquare).toHaveAttribute('x', '200');
  await expect(negativeSquare).toHaveAttribute('y', '300');
  await expect(negativeSquare).toHaveAttribute('width', '100');
  await expect(negativeSquare).toHaveAttribute('height', '100');

  await activateTool(page, 'ellipse');
  await page.keyboard.down('Shift');
  await dragBetween(page, await worldPoint(page, 400, 110), await worldPoint(page, 520, 180), { steps: 3 });
  await page.keyboard.up('Shift');
  const circle = page.locator('#editor-canvas [data-id]').nth(2);
  await expect(circle).toHaveAttribute('rx', '60');
  await expect(circle).toHaveAttribute('ry', '60');

  await activateTool(page, 'line');
  await page.keyboard.down('Shift');
  await dragBetween(page, await worldPoint(page, 600, 300), await worldPoint(page, 700, 320), { steps: 4 });
  await page.keyboard.up('Shift');
  const line = await readSelectedShape(page);
  expect(line.kind).toBe('line');
  const [lineStart, lineEnd] = line.geometry.points;
  expect(lineEnd.y).toBeCloseTo(lineStart.y, 6);
  expect(lineEnd.x - lineStart.x).toBeCloseTo(Math.hypot(100, 20), 0);

  // Four constrained creations are four single-step history entries.
  await expect(page.locator('#object-count')).toHaveText('4 objects');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#object-count')).toHaveText('3 objects');
});

test('Shift move keeps the drag length on the nearest 45 degree direction', async ({ page }) => {
  await activateTool(page, 'rect');
  await dragBetween(page, await worldPoint(page, 100, 100), await worldPoint(page, 200, 160), { steps: 3 });

  await activateTool(page, 'select');
  const from = await worldPoint(page, 150, 130);
  await page.mouse.click(from.x, from.y);
  const freeTarget = await worldPoint(page, 250, 155);
  // Shift+click alone toggles selection, so grab without Shift first and turn
  // Shift on during the drag.
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 4, from.y + 2, { steps: 2 });
  await page.mouse.move(freeTarget.x, freeTarget.y, { steps: 4 });
  const free = await readMovePreview(page);
  expect(free.dy).toBeGreaterThan(0);

  await page.keyboard.down('Shift');
  const snappedTarget = await worldPoint(page, 251, 156);
  await page.mouse.move(snappedTarget.x, snappedTarget.y, { steps: 2 });
  await expect.poll(async () => Math.abs((await readMovePreview(page)).dy)).toBeLessThan(1e-6);
  const snapped = await readMovePreview(page);
  expect(snapped.dx).toBeGreaterThan(0);

  // Releasing Shift mid-gesture restores the free pointer delta immediately.
  await page.keyboard.up('Shift');
  await page.mouse.move(snappedTarget.x, snappedTarget.y - 20, { steps: 2 });
  await expect.poll(async () => (await readMovePreview(page)).dy).toBeLessThan(0);
  await page.keyboard.down('Shift');
  await page.mouse.move(snappedTarget.x, snappedTarget.y, { steps: 2 });
  await page.mouse.up();
  await page.keyboard.up('Shift');

  // The constraint re-derives from the origin, so the small 4px lead-in is
  // ignored and the selection lands on y = 100 exactly.
  const moved = await readSelectedShape(page);
  expect(moved.geometry.y).toBeCloseTo(100, 6);
  expect(moved.geometry.x).toBeGreaterThan(200);
  expect(moved.geometry.x).toBeLessThan(210);
  await page.keyboard.press('Control+z');
  const restored = await readSelectedShape(page);
  expect(restored.geometry.x).toBeCloseTo(100, 6);
  expect(restored.geometry.y).toBeCloseTo(100, 6);
});

test('Shift-drag constrains a selected object and Shift-click still toggles the selection', async ({ page }) => {
  await activateTool(page, 'rect');
  await dragBetween(page, await worldPoint(page, 100, 100), await worldPoint(page, 200, 160), { steps: 3 });
  await activateTool(page, 'select');

  // Shift is pressed before pointer-down on an already selected object: this
  // must start a constrained move instead of removing it from the selection.
  const from = await worldPoint(page, 150, 130);
  const target = await worldPoint(page, 250, 155);
  await page.keyboard.down('Shift');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Shift');

  const moved = await readSelectedShape(page);
  expect(moved).not.toBeNull();
  expect(moved.geometry.y).toBeCloseTo(100, 6);
  expect(moved.geometry.x).toBeGreaterThan(200);

  await page.keyboard.press('Control+z');
  await page.mouse.click(from.x, from.y);

  // A Shift-click that never drags keeps its selection meaning.
  const before = await page.evaluate(() => window.vectorizeEditor.store.selection.peek().length);
  expect(before).toBe(1);
  await page.keyboard.down('Shift');
  await page.mouse.click(from.x, from.y);
  await page.keyboard.up('Shift');
  const after = await page.evaluate(() => window.vectorizeEditor.store.selection.peek().length);
  expect(after).toBe(0);
  await expect(page.locator('#editor-canvas .sel-outline')).toBeHidden();
});

test('Shift constrains a Bezier handle direction while keeping its length', async ({ page }) => {
  const document = {
    id: 'shift-handle-document',
    name: 'Shift handle editing',
    width: 640,
    height: 480,
    layers: [{
      id: 'shift-handle-layer',
      name: 'Layer 1',
      visible: true,
      shapes: [{
        id: 'shift-handle-path',
        kind: 'path',
        name: 'Shift handle path',
        visible: true,
        style: { fill: null, stroke: '#1e3a8a', strokeWidth: 3, opacity: 1 },
        geometry: { closed: false, points: [{ x: 100, y: 150 }, { x: 250, y: 150 }, { x: 400, y: 150 }] },
      }],
    }],
  };
  await page.locator('#open-document-input').setInputFiles({
    name: 'shift-handle.vectorize.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(document)),
  });

  await activateTool(page, 'anchor');
  const anchor = await worldPoint(page, 250, 150);
  const freeHandle = await worldPoint(page, 300, 130);
  await page.mouse.move(anchor.x, anchor.y);
  await page.mouse.down();
  await page.mouse.move(freeHandle.x, freeHandle.y, { steps: 3 });
  const curved = await page.locator('#editor-canvas [data-id="shift-handle-path"]').getAttribute('d');
  expect(curved).toContain(' C ');

  await page.keyboard.down('Shift');
  const snappedHandle = await worldPoint(page, 301, 131);
  await page.mouse.move(snappedHandle.x, snappedHandle.y, { steps: 2 });
  await page.mouse.up();
  await page.keyboard.up('Shift');

  const shape = await readSelectedShape(page);
  const edited = shape.geometry.points[1];
  // The last drag delta (51, 19) sets the length while the direction snaps to 0.
  expect(edited.outHandle.y).toBeCloseTo(edited.y, 6);
  expect(edited.outHandle.x - edited.x).toBeCloseTo(Math.hypot(51, 19), 0);
  // The mirrored partner stays opposite and also axis aligned.
  expect(edited.inHandle.y).toBeCloseTo(edited.y, 6);
  expect(edited.inHandle.x).toBeLessThan(edited.x);

  await page.keyboard.press('Control+z');
  const restored = await page.locator('#editor-canvas [data-id="shift-handle-path"]').getAttribute('d');
  expect(restored).not.toContain(' C ');
});

