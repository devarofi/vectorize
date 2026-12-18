import { test, expect } from '@playwright/test';
import { add, open, editor } from './helpers.js';

test('Export PDF produces a valid file and Export for Screens emits per-scale PNGs', async ({ page }) => {
  await open(page);
  await add(page, "model.createRect(100,100,300,200,{fill:'#e33'})");
  const downloads = [];
  page.on('download', (d) => downloads.push(d));
  await page.evaluate(async () => {
    const { exportPdf, exportForScreens } = await import('/src/ui/exporter.js');
    const store = await import('/src/store/editorStore.js');
    const doc = store.doc.peek();
    await exportPdf(doc, { scale: 1 });
    await exportForScreens(doc, { scales: [1, 2], svg: true });
  });
  await expect.poll(() => downloads.length).toBe(4);
  const names = downloads.map((d) => d.suggestedFilename());
  expect(names.some((n) => n.endsWith('.pdf'))).toBe(true);
  expect(names.filter((n) => n.endsWith('.png')).length).toBe(2);
  expect(names.some((n) => n.includes('@2x'))).toBe(true);
  const pdf = downloads.find((d) => d.suggestedFilename().endsWith('.pdf'));
  const text = (await import('node:fs')).readFileSync(await pdf.path(), 'latin1');
  expect(text.startsWith('%PDF-1.4')).toBe(true);
  expect(text).toContain('/DCTDecode');
});

test('Outline view and CMYK soft proof toggle canvas classes', async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.vectorizeEditor.runCommand('view-outline'));
  await expect(page.locator('#editor-canvas')).toHaveClass(/view-outline/);
  await page.evaluate(() => window.vectorizeEditor.runCommand('soft-proof'));
  await expect(page.locator('#editor-canvas')).toHaveClass(/view-proof/);
  await expect(page.locator('#editor-canvas filter#vectorize-cmyk-proof')).toHaveCount(1);
  await page.evaluate(() => { window.vectorizeEditor.runCommand('view-outline'); window.vectorizeEditor.runCommand('soft-proof'); });
  await expect(page.locator('#editor-canvas')).not.toHaveClass(/view-/);
});
