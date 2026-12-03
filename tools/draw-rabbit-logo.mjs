/**
 * Draw the reference rabbit logo through the real Vectorize UI.
 * The silhouette is traced from the reference PNG (166 + 21 anchors) and
 * rebuilt with the Pen tool; wordmark/slogan use the Bahnschrift face, the
 * panel's condensed DIN option that matches the reference letterforms.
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

// --- Reference geometry (pixel-traced outer contours of the PNG) ----------
const SILHOUETTE = [[349.5,398],[336.5,417],[323.5,445],[316.5,472],[315.5,490],[314.5,491],[315.5,516],[316.5,517],[317.5,528],[323.5,548],[337.5,576],[348.5,589],[346.5,590],[336.5,583],[335.5,581],[325.5,581],[313.5,585],[306.5,592],[303.5,598],[303.5,602],[310.5,609],[318.5,613],[331.5,616],[354.5,616],[355.5,615],[362.5,615],[368.5,613],[373.5,613],[376.5,615],[387.5,618],[401.5,619],[402.5,620],[414.5,620],[415.5,621],[474.5,621],[475.5,620],[493.5,620],[494.5,619],[511.5,618],[512.5,604],[507.5,594],[502.5,590],[491.5,586],[477.5,585],[476.5,584],[465.5,584],[464.5,583],[474.5,563],[482.5,541],[484.5,533],[484.5,528],[485.5,527],[485.5,519],[486.5,518],[485.5,500],[481.5,487],[477.5,479],[464.5,464],[446.5,452],[449.5,451],[464.5,458],[470.5,462],[482.5,474],[488.5,483],[494.5,495],[498.5,507],[501.5,524],[512.5,542],[530.5,578],[530.5,580],[538.5,596],[546.5,617],[555.5,620],[583.5,620],[596.5,617],[595.5,607],[591.5,599],[586.5,595],[578.5,592],[575.5,592],[573.5,590],[573.5,583],[570.5,570],[570.5,564],[569.5,563],[565.5,534],[562.5,522],[562.5,516],[582.5,502],[597.5,487],[610.5,467],[614.5,458],[620.5,438],[620.5,433],[622.5,426],[622.5,415],[623.5,414],[623.5,396],[622.5,395],[622.5,385],[618.5,379],[604.5,367],[583.5,355],[586.5,354],[607.5,363],[619.5,371],[627.5,379],[629.5,379],[645.5,374],[648.5,374],[667.5,365],[671.5,362],[676.5,354],[676.5,345],[668.5,323],[663.5,313],[652.5,298],[642.5,289],[626.5,280],[609.5,275],[604.5,275],[603.5,274],[582.5,273],[581.5,272],[569.5,241],[561.5,225],[549.5,206],[541.5,196],[529.5,184],[517.5,175],[506.5,169],[495.5,168],[492.5,170],[490.5,175],[490.5,185],[491.5,186],[492.5,200],[497.5,221],[504.5,239],[514.5,256],[520.5,264],[535.5,279],[543.5,285],[533.5,303],[529.5,315],[526.5,328],[526.5,333],[525.5,334],[525.5,340],[523.5,341],[510.5,337],[500.5,336],[499.5,335],[491.5,335],[490.5,334],[467.5,334],[466.5,335],[458.5,335],[457.5,336],[446.5,337],[431.5,342],[428.5,342],[415.5,347],[399.5,355],[382.5,366],[372.5,374]];
const FRONT_EAR = [[539.5,188],[553.5,204],[565.5,223],[575.5,243],[583.5,263],[584.5,268],[585.5,269],[601.5,269],[601.5,257],[600.5,256],[598.5,236],[597.5,235],[594.5,218],[588.5,200],[579.5,182],[572.5,172],[559.5,159],[555.5,157],[549.5,157],[545.5,161],[543.5,165]];

async function penOutline(name, points, expected) {
  await pause(); await page.keyboard.press('p');
  for (let i = 0; i < points.length; i += 1) {
    await clickWorld(points[i][0], points[i][1]);
    const next = points[(i + 1) % points.length];
    const gap = Math.hypot(next[0] - points[i][0], next[1] - points[i][1]);
    // Two clicks this close in time and space make the browser emit dblclick,
    // and the app reads that as "finish this path"; wait out the OS window.
    await page.waitForTimeout(gap < 10 ? 1100 : 10);
    if ((i + 1) % 40 === 0) console.log(`  ${name}: ${i + 1}/${points.length} anchors`);
  }
  await pause(); await page.keyboard.press('Enter');
  await page.waitForTimeout(160);
  // Enter finishes the path open; Join closes it deterministically instead of
  // depending on a hit test against the first anchor marker.
  await command('Join');
  await page.waitForTimeout(160);
  const info = await page.evaluate(() => {
    const shape = window.vectorizeEditor.store.getSelectedShapes().find((s) => s.kind === 'path');
    return shape ? { id: shape.id, anchors: shape.geometry.points.length, closed: shape.geometry.closed } : null;
  });
  if (!info || !info.closed) throw new Error(`Pen outline ${name} was not closed: ${JSON.stringify(info)}`);
  if (expected && info.anchors !== expected) throw new Error(`Pen outline ${name}: ${info.anchors} anchors, expected ${expected}`);
  await fill('#000000'); await stroke('#000000', 1);
  // Drop the selection so this outline's anchor handles cannot intercept the
  // next path's clicks where the two contours run close together.
  await pause(); await page.keyboard.press('Escape');
  return info;
}

// White background object is locked, so later marquee/boolean steps skip it.
await step('White square artboard background \u00b7 lock');
await dragWorld('r', 0, 0, 980, 980); await fill('#ffffff'); await stroke('#ffffff', 0);
await page.keyboard.press('Control+2'); await page.waitForTimeout(100);

await step('Pen-trace the seated silhouette (166 anchors from the reference)');
const body = await penOutline('silhouette', SILHOUETTE, SILHOUETTE.length);

await step('Pen-trace the separate front ear (21 anchors)');
const ear = await penOutline('front-ear', FRONT_EAR, FRONT_EAR.length);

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
  const paths = all.filter((s) => s.kind === 'path').map((s) => s.geometry.points.length);
  return { width: doc.width, height: doc.height, topLevel: doc.layers.flatMap((l) => l.shapes).length, text, paths };
});
console.log(`\n\u2705 Rabbit logo rebuilt from the reference: ${JSON.stringify({ ...state, body, ear })}`);
console.log(`  ${OUT}/rabbit-logo.png | .svg | rabbit-logo-canvas.png | rabbit-logo-app.png`);
await browser.close();