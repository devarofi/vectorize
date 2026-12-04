/**
 * Draw the reference rabbit logo with the circle-construction technique from the
 * Illustrator swan tutorial: the silhouette is a union of 19 overlapping
 * ellipses (exact rotated ellipse primitives, no baked polylines) that are
 * united with Pathfinder > Unite into one smooth compound path.
 *
 * The ellipse parameters were fitted offline to the 980x980 reference
 * (IoU 0.970 on the silhouette mask) and are replayed through the real UI:
 * each ellipse is dragged with the Ellipse tool, its rotation is typed into
 * the Transform panel, then everything is united and the Bahnschrift (DIN)
 * wordmark + slogan are re-added.
 * Run: node tools/draw-rabbit-logo.mjs (headed) or SCENE_HEADLESS=1 node tools/draw-rabbit-logo.mjs
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.env.SCENE_URL || 'http://127.0.0.1:5173/editor';
const OUT = process.env.SCENE_OUT || 'C:/Users/Deva/AppData/Local/Temp/vectorize-logo';
const HEADED = process.env.SCENE_HEADLESS !== '1';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ headless: !HEADED });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const pause = () => page.evaluate(() => document.activeElement?.blur());
const step = async (label) => { console.log('\u00b7', label); if (HEADED) await page.waitForTimeout(200); };
page.on('dialog', (dialog) => dialog.accept());

await page.goto(BASE);
await page.waitForSelector('#editor-canvas');
await page.waitForSelector('#editor-canvas g.scene', { state: 'attached' });
await page.waitForTimeout(450);
await page.evaluate(() => { window.__vectorizeTextQueue = []; window.prompt = () => window.__vectorizeTextQueue.shift() ?? 'Text'; });

// Start a genuinely fresh document; the editor restores the prior session by default.
await page.evaluate(() => window.vectorizeEditor.store.newDocument());
await page.waitForTimeout(120);
const fresh = await page.evaluate(() => ({ count: window.vectorizeEditor.store.objectCount.value, doc: window.vectorizeEditor.store.doc.peek().layers.flatMap((l) => l.shapes).length }));
if (fresh.count !== 0 || fresh.doc !== 0) throw new Error(`Fresh document reset failed: ${JSON.stringify(fresh)}`);

// Reference-sized square artboard.
for (const [selector, value] of [['#document-width', 980], ['#document-height', 980]]) {
  await page.locator(selector).fill(String(value));
  await page.locator(selector).press('Enter');
}
await page.waitForTimeout(250);

async function mapPoint(x, y) {
  const box = await page.locator('#editor-canvas').boundingBox();
  const t = await page.evaluate(() => {
    const node = document.querySelector('#editor-canvas g.scene');
    const attr = node?.getAttribute('transform') || '';
    const m = /translate\(([-\d.]+)[, ]\s*([-\d.]+)\)\s*scale\(([-\d.]+)/.exec(attr);
    const mm = /matrix\(([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)\)/.exec(attr);
    return m ? { e: +m[1], f: +m[2], a: +m[3] } : mm ? { e: +mm[5], f: +mm[6], a: +mm[1] } : { e: 0, f: 0, a: 1 };
  });
  return { x: Math.round(box.x + t.e + x * t.a), y: Math.round(box.y + t.f + y * t.a), scale: t.a };
}
async function clickWorld(x, y) {
  await pause(); const p = await mapPoint(x, y);
  // Force clickCount 1: Playwright otherwise turns rapid repeats into a
  // double-click, which the Pen tool treats as "finish this path".
  await page.mouse.move(p.x, p.y);
  await page.mouse.down({ clickCount: 1 }); await page.mouse.up({ clickCount: 1 });
}
async function dragWorld(tool, x1, y1, x2, y2) {
  await pause(); if (tool) await page.keyboard.press(tool);
  const a = await mapPoint(x1, y1), b = await mapPoint(x2, y2);
  await page.mouse.move(a.x, a.y); await page.mouse.down({ clickCount: 1 });
  await page.mouse.move(Math.round((a.x + b.x) / 2), Math.round((a.y + b.y) / 2), { steps: 5 });
  await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(90);
}
async function fill(color) { await page.locator('#fill-color').fill(color); await pause(); }
async function stroke(color, width = 1) {
  await page.locator('#stroke-color').fill(color);
  await page.locator('#prop-stroke-width').fill(String(width));
  await page.locator('#prop-stroke-width').press('Enter'); await pause();
}
async function command(name) {
  await pause(); await page.keyboard.press('Control+k'); await page.keyboard.type(name); await page.keyboard.press('Enter');
  await page.waitForTimeout(180);
}
async function useTool(family, id) {
  // Click the tool button directly: the family flyout omits whichever tool is
  // already current, so going through the menu is fragile when re-selecting.
  const ok = await page.evaluate((tid) => {
    const button = document.querySelector(`[data-tool="${tid}"]`);
    if (!button) return false;
    button.click();
    return window.vectorizeEditor.store.activeTool.peek() === tid;
  }, id);
  if (!ok) throw new Error(`Tool ${id} did not activate`);
  await page.waitForTimeout(120);
}

/**
 * Fitted construction: [cx, cy, rx, ry, rotation degrees] in the 980x980 artboard.
 * Each entry is a real ellipse primitive; the union of all of them is the
 * silhouette. Rotations are applied through the Transform panel, which keeps
 * the ellipse exact (the geometry stores its own orientation).
 */
const ELLIPSES = [
  [401.95, 496.6, 86.6, 123.6, 0.0],
  [542.0, 427.06, 79.34, 95.84, 24.85],
  [477.75, 403.25, 100.22, 70.47, 0.0],
  [399.75, 442.0, 60.08, 77.08, 0.0],
  [488.5, 419.0, 62.92, 62.92, 0.0],
  [431.45, 400.0, 61.46, 54.06, 0.0],
  [610.2, 324.83, 69.17, 47.62, 24.85],
  [557.14, 351.5, 33.15, 65.65, 0.0],
  [576.5, 313.0, 44.91, 39.91, 0.0],
  [526.55, 224.05, 26.28, 61.83, 155.15],
  [560.5, 253.0, 33.65, 44.65, 158.96],
  [532.25, 522.25, 28.58, 42.03, 147.04],
  [468.3, 603.0, 46.18, 20.18, 0.0],
  [547.25, 561.25, 23.37, 33.87, 165.68],
  [337.7, 597.7, 33.95, 18.25, 0.0],
  [566.43, 601.43, 31.6, 18.1, 24.85],
  [560.97, 185.61, 17.48, 30.48, 155.15],
  [580.5, 228.5, 13.89, 37.64, 0.0],
  [591.33, 263.5, 10.28, 41.78, 0.0],
];

async function drawEllipse(cx, cy, rx, ry, degrees) {
  await useTool('shape', 'ellipse');
  await dragWorld(null, cx - rx, cy - ry, cx + rx, cy + ry);
  const id = await page.evaluate(() => window.vectorizeEditor.store.selection.peek()[0]);
  if (!id) throw new Error('Ellipse drag created nothing');
  await page.locator('#prop-rotation').fill(String(degrees));
  await page.locator('#prop-rotation').press('Enter');
  await page.waitForTimeout(60);
  const shape = await page.evaluate((sid) => {
    const walk = (nodes) => nodes.flatMap((s) => s.kind === 'group' ? walk(s.children || []) : [s]);
    return walk(window.vectorizeEditor.store.doc.peek().layers.flatMap((l) => l.shapes)).find((s) => s.id === sid);
  }, id);
  if (shape.kind !== 'ellipse') throw new Error(`Ellipse ${id} degraded to ${shape.kind}`);
  if (Math.abs(shape.geometry.rotation - degrees) > 1e-6) throw new Error(`Ellipse ${id} rotation mismatch`);
  const geom = shape.geometry;
  const drift = Math.max(Math.abs(geom.cx - cx), Math.abs(geom.cy - cy), Math.abs(geom.rx - rx), Math.abs(geom.ry - ry));
  if (drift > 1.5) throw new Error(`Ellipse ${id} drifted ${drift.toFixed(2)}px from the fitted construction`);
  await fill('#000000');
  return id;
}

// White background object is locked, so later marquee/boolean steps skip it.
await step('White square artboard background \u00b7 lock');
await dragWorld('r', 0, 0, 980, 980); await fill('#ffffff'); await stroke('#ffffff', 0);
await page.keyboard.press('Control+2'); await page.waitForTimeout(100);

await step(`Draw ${ELLIPSES.length} overlapping ellipses (circle construction)`);
for (const [cx, cy, rx, ry, degrees] of ELLIPSES) await drawEllipse(cx, cy, rx, ry, degrees);
const drawn = await page.evaluate(() => window.vectorizeEditor.store.objectCount.value);
if (drawn !== ELLIPSES.length + 1) throw new Error(`Expected ${ELLIPSES.length + 1} objects, got ${drawn}`);

await step('Unite the overlapping ellipses into one silhouette');
await pause(); await page.keyboard.press('Escape');
await pause(); await page.keyboard.press('Control+a'); await page.waitForTimeout(120);
await command('Unite'); await page.waitForTimeout(260);
await fill('#000000'); await stroke('#000000', 1);
const silhouette = await page.evaluate(() => {
  const shape = window.vectorizeEditor.store.getSelectedShapes()[0];
  if (!shape) throw new Error('Unite left nothing selected');
  return { kind: shape.kind, rings: shape.geometry.subpaths?.length ?? 1, points: shape.geometry.points?.length ?? 0 };
});
if (silhouette.kind !== 'compound' && silhouette.kind !== 'path') throw new Error(`Unexpected silhouette: ${JSON.stringify(silhouette)}`);

await step('Type headline + slogan with the Bahnschrift (DIN) face');
async function addText(content, x, y, size, weight, tracking, color) {
  await pause(); await page.keyboard.press('Escape'); await page.evaluate((t) => window.__vectorizeTextQueue.push(t), content);
  await page.keyboard.press('t'); await clickWorld(x, y); await page.waitForTimeout(140);
  await fill(color);
  await page.locator('#prop-type-family').selectOption('Bahnschrift, \'DIN Alternate\', \'Segoe UI\', sans-serif');
  await page.locator('#prop-type-size').fill(String(size)); await page.locator('#prop-type-size').press('Enter');
  await page.locator('#prop-type-weight').selectOption(String(weight));
  await page.locator('#prop-type-tracking').fill(String(tracking)); await page.locator('#prop-type-tracking').press('Enter');
  await page.locator('#prop-type-anchor').selectOption('middle');
  await pause();
}
await addText('RABBIT LOGO', 489.5, 750.5, 90, 700, 0.45, '#000000');
await addText('Your Slogan Here', 494, 816, 44, 400, 3.4, '#2e2e2e');

// Group the editable logo artwork; the background stays locked outside the group.
await step('Group logo artwork');
await pause(); await page.keyboard.press('Control+a'); await page.keyboard.press('Control+g');
await page.waitForTimeout(200);

await page.locator('#editor-canvas').screenshot({ path: `${OUT}/rabbit-logo-canvas.png` });
await page.screenshot({ path: `${OUT}/rabbit-logo-app.png` });
for (let i = 0; i < 2; i += 1) {
  const pngDone = page.waitForEvent('download'); await command('Export PNG'); const png = await pngDone; await png.saveAs(`${OUT}/rabbit-logo.png`);
  const svgDone = page.waitForEvent('download'); await command('Export SVG'); const svg = await svgDone; await svg.saveAs(`${OUT}/rabbit-logo.svg`);
}
const state = await page.evaluate(() => {
  const doc = window.vectorizeEditor.store.doc.peek();
  const walk = (nodes) => nodes.flatMap((s) => s.kind === 'group' ? walk(s.children || []) : [s]);
  const all = doc.layers.flatMap((l) => walk(l.shapes));
  const text = all.filter((s) => s.kind === 'text').map((s) => s.geometry.text);
  if (JSON.stringify(text) !== JSON.stringify(['RABBIT LOGO', 'Your Slogan Here'])) throw new Error(`Unexpected text objects: ${JSON.stringify(text)}`);
  const shapes = all.filter((s) => s.kind !== 'text' && s.kind !== 'rect').map((s) => s.kind);
  return { width: doc.width, height: doc.height, topLevel: doc.layers.flatMap((l) => l.shapes).length, text, shapes };
});
console.log(`\n\u2705 Rabbit logo rebuilt from ${ELLIPSES.length} united ellipses: ${JSON.stringify({ ...state, silhouette, drawn })}`);
console.log(`  ${OUT}/rabbit-logo.png | .svg | rabbit-logo-canvas.png | rabbit-logo-app.png`);
await browser.close();