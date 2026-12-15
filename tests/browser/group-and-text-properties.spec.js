import { test, expect } from '@playwright/test';
import { add, click, editor, open } from './helpers.js';

const set = async (page, selector, value) => { const l = page.locator(selector); await l.fill(String(value)); await l.dispatchEvent('change'); };
const exported = (page) => editor(page, 'const m = await import("/src/core/svgExport.js"); return m.exportSvg(store.doc.peek());');

async function groupOfTwo(page) {
  await open(page);
  await add(page, "model.createRect(100, 100, 100, 80, { fill: '#ff0000' })");
  await add(page, "model.createRect(300, 100, 100, 80, { fill: '#0000ff' })");
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+g');
  await click(page, 150, 140);
}

test('a group takes opacity, blend mode and isolation as a whole', async ({ page }) => {
  await groupOfTwo(page);
  await expect(page.locator('#fill-value')).toHaveText(/MIXED|mixed/i);
  await set(page, '#prop-opacity', 50);
  await page.selectOption('#prop-blend', 'multiply');
  await page.locator('#prop-isolate').check();
  const group = await editor(page, 'const g = store.doc.peek().layers[0].shapes[0]; return JSON.parse(JSON.stringify({ kind: g.kind, style: g.style, children: g.children.map((c) => c.style.opacity) }))');
  expect(group.kind).toBe('group');
  expect(group.style).toMatchObject({ opacity: 0.5, blendMode: 'multiply', isolateBlending: true });
  expect(group.children).toEqual([1, 1]); // not multiplied into every child
  const node = page.locator('#editor-canvas g[data-id]').first();
  await expect(node).toHaveAttribute('opacity', '0.5');
  await expect(node).toHaveAttribute('style', /mix-blend-mode:multiply;isolation:isolate/);
  const svg = await exported(page);
  expect(svg).toMatch(/<g id="[^"]+" aria-label="[^"]*" opacity="0.5" style="mix-blend-mode:multiply;isolation:isolate;">/);
  await expect(page.locator('#prop-opacity')).toHaveValue('50');
});

test('fill on a group reaches its contents', async ({ page }) => {
  await groupOfTwo(page);
  await page.locator('#fill-color').fill('#00ff00');
  const fills = await editor(page, 'return model.allShapes(store.doc.peek()).map((s) => s.style.fill)');
  expect(fills).toEqual(['#00ff00', '#00ff00']);
  await expect(page.locator('#fill-value')).toHaveText(/#00FF00/i);
});

test('isolate blending is only offered for groups', async ({ page }) => {
  await open(page);
  await add(page, 'model.createRect(100, 100, 100, 80)');
  await click(page, 150, 140);
  await expect(page.locator('#prop-isolate')).toBeDisabled();
});

test('text takes italic and underline', async ({ page }) => {
  await open(page);
  await add(page, "model.createText({ x: 120, y: 200 }, { content: 'Hello', fontSize: 40 })");
  await click(page, 140, 190);
  await page.selectOption('#prop-type-style', 'italic');
  await page.selectOption('#prop-type-decoration', 'underline');
  const node = page.locator('#editor-canvas g.scene text').first();
  await expect(node).toHaveAttribute('font-style', 'italic');
  await expect(node).toHaveAttribute('text-decoration', 'underline');
  const svg = await exported(page);
  expect(svg).toContain('font-style="italic"');
  expect(svg).toContain('text-decoration="underline"');
});

test('a plain object still takes opacity and blend mode itself', async ({ page }) => {
  await open(page);
  await add(page, 'model.createRect(100, 100, 100, 80)');
  await click(page, 150, 140);
  await set(page, '#prop-opacity', 40);
  await page.selectOption('#prop-blend', 'screen');
  const s = await editor(page, 'return JSON.parse(JSON.stringify(model.allShapes(store.doc.peek())[0].style))');
  expect([s.opacity, s.blendMode]).toEqual([0.4, 'screen']);
});
