import { test, expect } from '@playwright/test';

test('Curvature tool bends a selected path anchor with realtime preview', async ({ page }) => {
  await page.goto('/editor');
  await expect(page.locator('#editor-canvas')).toBeVisible();
  await page.evaluate(() => document.activeElement && document.activeElement.blur());

  // Import a straight three-point path to bend.
  const document = {
    id: 'curv-doc', name: 'Curvature', width: 640, height: 480,
    layers: [{ id: 'curv-layer', name: 'Layer 1', visible: true, shapes: [{
      id: 'curv-path', kind: 'path', name: 'Arc', visible: true,
      style: { fill: null, stroke: '#1e3a8a', strokeWidth: 3, opacity: 1 },
      geometry: { closed: false, points: [{ x: 100, y: 300 }, { x: 300, y: 300 }, { x: 500, y: 300 }] },
    }] }],
  };
  await page.locator('#open-document-input').setInputFiles({
    name: 'curv.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(document)),
  });
  await page.waitForTimeout(250);

  // Select the path with the Selection tool.
  await page.evaluate(() => window.vectorizeEditor.store.select(['curv-path']));
  await page.waitForTimeout(120);

  // Curvature lives in the Path family flyout.
  await page.locator('.tool-family[data-family="path"] [data-family-trigger]').click();
  await page.locator('[data-flyout-item="curvature"]').click();
  await page.waitForTimeout(120);

  const t = await page.evaluate(() => {
    const attr = document.querySelector('#editor-canvas g.scene').getAttribute('transform') || '';
    const m = /translate\(([-\d.]+)[, ]\s*([-\d.]+)\)\s*scale\(([-\d.]+)/.exec(attr);
    return { e: +m[1], f: +m[2], a: +m[3] };
  });
  const box = await page.locator('#editor-canvas').boundingBox();
  const W = (x, y) => [Math.round(box.x + t.e + x * t.a), Math.round(box.y + t.f + y * t.a)];
  const originalD = await page.evaluate(() =>
    document.querySelector('#editor-canvas [data-id="curv-path"]').getAttribute('d'));

  // Drag the middle anchor downward → handles appear, curve bends.
  const [ax, ay] = W(300, 300);
  await page.mouse.move(ax, ay);
  await page.mouse.down();
  await page.mouse.move(ax, ay + 34 * t.a, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(150);

  const geometry = await page.evaluate(() => {
    const shape = window.vectorizeEditor.store.doc.peek().layers[0].shapes[0];
    const anchor = shape.geometry.points[1];
    return { hasHandles: Boolean(anchor.inHandle && anchor.outHandle), d: document.querySelector('#editor-canvas [data-id="curv-path"]').getAttribute('d') };
  });
  expect(geometry.hasHandles).toBe(true);
  expect(geometry.d).not.toBe(originalD);
});