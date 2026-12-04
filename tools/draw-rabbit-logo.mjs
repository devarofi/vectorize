/**
 * Draw the reference rabbit logo through the real Vectorize UI.
 * The outline is rebuilt as smooth cubic Bezier arcs: the traced contour is
 * lightly smoothed to drop bitmap wobble, then Catmull-Rom tangents are applied
 * with the Pen tool's mirrored Curvature handles, so no edge is a straight
 * polyline segment. Outer silhouette and front ear are united with Pathfinder >
 * Unite into one compound path. Wordmark/slogan use Bahnschrift (DIN).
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
  await page.locator(`[data-family-trigger="${family}"]`).click();
  await page.waitForTimeout(140);
  await page.locator(`[data-family-menu="${family}"] [data-flyout-item="${id}"]`).click();
  await page.waitForTimeout(140);
  const active = await page.evaluate(() => window.vectorizeEditor.store.activeTool.peek());
  if (active !== id) throw new Error(`Tool ${id} did not activate (active: ${active})`);
}

/**
 * Outline anchors: [x, y, handleX, handleY].
 * handle is the outgoing direction point; the incoming handle mirrors it, so the
 * curve stays C1-continuous and no segment reads as a polyline facet.
 */
const SILHOUETTE = [
  [350.57, 397.47, 344.80, 404.51],
  [336.50, 417.96, 332.10, 425.86],
  [324.14, 444.89, 320.92, 453.74],
  [317.14, 471.03, 315.70, 478.25],
  [315.50, 488.19, 315.10, 491.94],
  [314.71, 493.56, 314.71, 497.77],
  [315.50, 513.44, 315.80, 517.53],
  [316.50, 518.07, 316.92, 520.65],
  [318.04, 528.97, 319.35, 534.10],
  [324.36, 548.85, 327.55, 556.43],
  [337.18, 574.39, 340.97, 580.87],
  [347.11, 587.71, 348.52, 590.17],
  [345.64, 589.14, 344.04, 588.45],
  [337.46, 583.53, 335.61, 582.21],
  [334.54, 581.22, 332.51, 580.87],
  [325.28, 581.43, 321.87, 582.11],
  [314.04, 585.32, 310.98, 587.07],
  [306.93, 591.89, 305.23, 593.97],
  [303.82, 597.79, 303.38, 599.52],
  [304.25, 602.32, 305.38, 604.14],
  [310.61, 608.68, 313.07, 610.44],
  [319.04, 612.89, 322.70, 614.06],
  [332.57, 615.68, 338.08, 616.18],
  [352.15, 615.89, 356.08, 615.80],
  [356.14, 615.11, 357.84, 614.92],
  [362.39, 614.79, 364.44, 614.47],
  [368.39, 613.21, 370.21, 612.95],
  [373.29, 613.21, 374.78, 613.53],
  [377.36, 615.11, 379.78, 615.87],
  [387.82, 617.79, 391.61, 618.44],
  [400.11, 619.00, 402.75, 619.35],
  [403.67, 619.89, 405.88, 620.08],
  [413.34, 620.11, 416.34, 620.27],
  [421.69, 620.89, 430.85, 621.02],
  [468.32, 620.89, 477.58, 620.76],
  [477.30, 620.11, 481.19, 619.94],
  [491.69, 619.89, 494.84, 619.71],
  [496.20, 619.00, 499.22, 618.45],
  [509.79, 616.61, 512.40, 614.18],
  [511.85, 604.43, 511.47, 600.76],
  [507.50, 594.64, 505.83, 592.24],
  [501.86, 590.00, 499.14, 588.62],
  [491.18, 586.32, 487.35, 585.49],
  [478.89, 585.00, 476.26, 584.63],
  [475.44, 584.11, 473.38, 583.92],
  [466.57, 583.89, 464.94, 583.36],
  [465.68, 580.97, 466.97, 577.45],
  [474.29, 562.78, 476.98, 556.37],
  [481.86, 542.50, 483.52, 537.59],
  [484.28, 533.33, 484.74, 530.98],
  [484.61, 528.43, 484.79, 527.25],
  [485.39, 526.25, 485.56, 524.81],
  [485.61, 519.74, 485.75, 518.06],
  [486.29, 516.18, 486.21, 512.98],
  [485.18, 500.53, 484.38, 495.76],
  [481.50, 487.53, 480.06, 483.82],
  [476.54, 478.25, 473.61, 474.38],
  [463.97, 464.32, 459.34, 460.14],
  [448.75, 453.18, 446.55, 451.10],
  [450.79, 451.86, 453.25, 452.61],
  [463.54, 457.68, 466.93, 459.52],
  [471.14, 462.85, 474.19, 465.52],
  [481.86, 473.68, 484.75, 477.09],
  [488.50, 483.32, 490.57, 486.87],
  [494.29, 495.00, 495.94, 499.04],
  [498.39, 507.54, 499.74, 512.39],
  [502.36, 524.11, 504.83, 530.18],
  [513.25, 543.92, 517.62, 552.29],
  [528.58, 574.37, 531.60, 580.63],
  [531.35, 581.49, 533.01, 585.18],
  [538.50, 596.53, 541.05, 602.13],
  [546.61, 615.07, 549.78, 618.93],
  [557.53, 619.67, 563.41, 620.44],
  [581.90, 619.68, 588.14, 619.11],
  [595.00, 616.25, 597.21, 614.17],
  [595.18, 607.21, 594.57, 604.41],
  [591.39, 599.43, 589.89, 597.41],
  [586.18, 595.11, 584.12, 593.92],
  [579.03, 592.32, 577.27, 591.77],
  [575.61, 591.79, 574.72, 591.31],
  [573.71, 589.46, 573.31, 587.89],
  [573.18, 582.36, 572.70, 579.24],
  [570.82, 570.75, 570.36, 567.78],
  [570.39, 564.53, 570.12, 562.74],
  [569.18, 560.01, 568.38, 555.22],
  [565.61, 535.81, 564.55, 529.59],
  [562.83, 522.64, 562.67, 519.20],
  [564.64, 515.15, 567.83, 511.69],
  [581.97, 501.89, 587.41, 497.11],
  [597.28, 486.47, 601.88, 480.85],
  [609.54, 468.17, 612.44, 463.23],
  [614.71, 456.83, 616.43, 452.07],
  [619.86, 439.60, 620.86, 435.59],
  [620.71, 432.79, 621.12, 430.45],
  [622.29, 425.57, 622.60, 422.79],
  [622.61, 416.06, 622.79, 413.83],
  [623.39, 412.19, 623.52, 409.15],
  [623.39, 397.81, 623.26, 394.79],
  [622.61, 394.04, 622.39, 391.98],
  [622.07, 385.42, 621.21, 382.81],
  [617.43, 378.36, 614.37, 375.29],
  [603.75, 367.00, 598.53, 363.30],
  [586.07, 356.18, 583.52, 354.19],
  [588.43, 355.07, 591.84, 356.19],
  [606.54, 362.90, 611.65, 365.55],
  [619.07, 371.00, 622.45, 373.54],
  [626.86, 378.14, 628.85, 379.39],
  [630.99, 378.46, 633.87, 377.86],
  [644.12, 374.53, 647.32, 373.63],
  [650.20, 373.04, 653.83, 371.56],
  [665.90, 365.64, 669.47, 363.71],
  [671.60, 361.47, 673.28, 359.51],
  [675.96, 353.89, 676.64, 350.91],
  [675.64, 343.61, 674.45, 338.68],
  [668.82, 324.28, 666.69, 319.09],
  [662.86, 312.47, 660.16, 308.20],
  [652.60, 298.64, 649.10, 294.73],
  [641.86, 289.00, 637.49, 285.97],
  [626.39, 280.43, 621.22, 278.18],
  [610.78, 275.54, 607.21, 274.61],
  [604.93, 274.89, 603.36, 274.64],
  [601.37, 274.00, 597.98, 273.68],
  [584.63, 272.99, 581.13, 272.12],
  [580.33, 268.79, 577.88, 263.73],
  [569.92, 242.60, 566.71, 235.24],
  [561.07, 224.69, 557.74, 218.75],
  [549.93, 206.96, 546.59, 202.15],
  [541.07, 195.79, 537.67, 192.02],
  [529.50, 184.32, 525.59, 180.91],
  [517.61, 175.32, 513.77, 172.86],
  [506.50, 169.54, 502.96, 168.37],
  [496.36, 168.32, 494.04, 168.45],
  [492.61, 170.32, 491.67, 171.52],
  [490.71, 175.53, 490.38, 177.82],
  [490.61, 184.04, 490.74, 186.02],
  [491.50, 187.39, 491.89, 190.18],
  [492.93, 200.75, 493.96, 206.30],
  [497.72, 220.68, 499.70, 227.04],
  [504.82, 238.89, 507.55, 244.62],
  [514.08, 255.04, 516.85, 259.35],
  [521.46, 264.74, 524.91, 268.58],
  [534.75, 278.04, 538.10, 281.63],
  [541.57, 286.28, 541.47, 290.33],
  [534.14, 302.36, 532.14, 307.17],
  [529.61, 315.10, 528.39, 319.23],
  [526.82, 327.14, 526.29, 330.05],
  [526.39, 332.57, 526.19, 333.80],
  [525.61, 334.53, 525.42, 335.68],
  [525.28, 339.47, 524.74, 340.45],
  [522.32, 340.46, 519.91, 340.11],
  [510.82, 337.32, 507.34, 336.58],
  [501.46, 336.00, 499.45, 335.63],
  [498.76, 335.11, 497.22, 334.92],
  [492.24, 334.89, 490.47, 334.73],
  [488.15, 334.11, 484.42, 333.98],
  [469.85, 334.11, 466.11, 334.24],
  [465.76, 334.89, 463.99, 335.06],
  [459.24, 335.11, 457.69, 335.29],
  [456.43, 336.00, 454.24, 336.39],
  [446.07, 337.43, 442.13, 338.34],
  [432.78, 341.47, 429.67, 342.32],
  [427.43, 342.53, 424.50, 343.51],
  [415.18, 347.32, 410.50, 349.45],
  [399.39, 355.32, 394.07, 358.38],
  [383.25, 365.68, 378.53, 369.08],
  [371.11, 375.71, 365.67, 381.01]
];

const FRONT_EAR = [
  [541.42, 187.26, 543.09, 193.47],
  [553.29, 204.32, 557.27, 210.29],
  [565.28, 223.11, 568.95, 229.55],
  [575.28, 243.00, 578.19, 249.38],
  [582.75, 261.39, 584.29, 265.49],
  [584.50, 267.57, 585.23, 268.82],
  [587.10, 268.89, 589.65, 268.91],
  [599.79, 267.72, 602.17, 265.93],
  [601.39, 258.17, 601.49, 255.88],
  [600.39, 253.98, 599.93, 250.62],
  [598.61, 238.02, 598.09, 234.58],
  [597.29, 233.29, 596.55, 229.94],
  [594.18, 217.89, 592.66, 212.34],
  [588.18, 200.00, 585.77, 194.16],
  [579.71, 182.86, 576.99, 178.14],
  [571.86, 171.68, 568.65, 167.90],
  [560.46, 160.18, 557.70, 157.77],
  [555.29, 157.22, 553.50, 156.76],
  [549.71, 157.43, 548.12, 158.06],
  [545.71, 161.01, 544.64, 162.61],
  [543.29, 167.03, 542.58, 171.41]
];

/**
 * Draw one closed, fully curved path. Anchors are clicked with the Pen tool, the
 * final click lands back on the first anchor to close the path, and every anchor
 * is then bent with the Curvature tool by the vector that puts its handles on the
 * fitted tangent (handle = anchor + 0.45 * drag).
 */
async function drawSmoothOutline(name, points) {
  await pause(); await page.keyboard.press('p');
  for (const [x, y] of points) { await clickWorld(x, y); await page.waitForTimeout(25); }
  await pause();
  await clickWorld(points[0][0], points[0][1]); // proximity close on the first anchor
  await page.waitForTimeout(160);
  const count = await page.evaluate(() => {
    const shape = window.vectorizeEditor.store.getSelectedShapes()[0];
    return { closed: shape?.geometry?.closed === true, anchors: shape?.geometry?.points?.length ?? 0 };
  });
  if (!count.closed || count.anchors !== points.length) throw new Error(`${name}: expected ${points.length} closed anchors, got ${JSON.stringify(count)}`);
  await useTool('path', 'curvature');
  for (let i = 0; i < points.length; i += 1) {
    const [x, y, hx, hy] = points[i];
    await dragWorld(null, x, y, x + (hx - x) / 0.45, y + (hy - y) / 0.45);
    if ((i + 1) % 40 === 0) console.log(`  ${name}: ${i + 1}/${points.length} anchors curved`);
  }
  await pause(); await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  return count.anchors;
}

// White background object is locked, so later marquee/boolean steps skip it.
await step('White square artboard background \u00b7 lock');
await dragWorld('r', 0, 0, 980, 980); await fill('#ffffff'); await stroke('#ffffff', 0);
await page.keyboard.press('Control+2'); await page.waitForTimeout(100);

await step(`Trace silhouette as ${SILHOUETTE.length} smooth Bezier anchors`);
const silhouetteAnchors = await drawSmoothOutline('silhouette', SILHOUETTE);
await step(`Trace front ear as ${FRONT_EAR.length} smooth Bezier anchors`);
const earAnchors = await drawSmoothOutline('front ear', FRONT_EAR);

await step('Merge silhouette + ear with Pathfinder > Unite');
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
console.log(`\n\u2705 Rabbit logo rebuilt with smooth Bezier edges: ${JSON.stringify({ ...state, silhouetteAnchors, earAnchors, silhouette })}`);
console.log(`  ${OUT}/rabbit-logo.png | .svg | rabbit-logo-canvas.png | rabbit-logo-app.png`);
await browser.close();