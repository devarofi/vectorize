/**
 * Vectorize logo driver v2 — "RABBIT LOGO" reference artwork built the way a
 * designer would in Illustrator: a silhouette assembled from TOUCNG CIRCLES
 * and merged with Pathfinder so every junction creates an accurate concave
 * notch or a sharp peak.
 *
 * Run: node tools/draw-rabbit-logo.mjs            (headed — watch it draw)
 *      SCENE_HEADLESS=1 node tools/draw-rabbit-logo.mjs
 *
 * Env: SCENE_URL editor URL (default http://127.0.0.1:5173/editor)
 *      SCENE_OUT output dir (default <tmp>/vectorize-logo)
 *
 * Technique map (why each boolean is used):
 *   · overlapping circles UNITE into one silhouette — where two circles cross,
 *     the union leaves a precise concave notch (muzzle ∩ head, leg ∩ body …);
 *   · ears are INTERSECT of two large circles — a lens/vesica = pointed tips;
 *   · the tail is a PEN polygon keeping deliberate sharp corners, then the
 *     NEW "live corner" lever (pull the knob at a vertex) rounds two of them;
 *   · white slit details, Type headline + slogan, Align, Group + rename and
 *     Command-Palette PNG/SVG export finish the logo.
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.env.SCENE_URL || 'http://127.0.0.1:5173/editor';
const OUT = process.env.SCENE_OUT || 'C:/Users/Deva/AppData/Local/Temp/vectorize-logo';
const HEADED = process.env.SCENE_HEADLESS !== '1';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: !HEADED });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const stepPause = HEADED ? 220 : 0;
const step = (label) => { console.log('·', label); return page.waitForTimeout(stepPause); };

const dialogs = ['RABBIT LOGO', 'Your Slogan Here', 'Rabbit Logo'];
let dialogIndex = 0;
page.on('dialog', (dialog) => dialog.accept(dialogs[dialogIndex++] ?? 'Logo'));

await page.goto(BASE);
await page.waitForSelector('#editor-canvas');
await page.waitForFunction(() => document.querySelector('#editor-canvas g.scene'), null, { timeout: 15000 });
await page.waitForTimeout(500);
const box = await page.locator('#editor-canvas').boundingBox();
const tf = await page.evaluate(() => {
  const node = document.querySelector('#editor-canvas g.scene');
  const attr = (node && node.getAttribute('transform')) || '';
  const m = /translate\(([-\d.]+)[, ]\s*([-\d.]+)\)\s*scale\(([-\d.]+)/.exec(attr);
  const mm = /matrix\(([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)\)/.exec(attr);
  if (m) return { a: +m[3], e: +m[1], f: +m[2] };
  if (mm) return { a: +mm[1], e: +mm[5], f: +mm[6] };
  return { a: 1, e: 0, f: 0 };
});
const P = (x) => Math.round(box.x + tf.e + x * tf.a);
const Q = (y) => Math.round(box.y + tf.f + y * tf.a);
console.log(`viewport: scale ${tf.a.toFixed(3)} translate (${tf.e}, ${tf.f})`);
const pause = () => page.evaluate(() => document.activeElement && document.activeElement.blur());

async function drag(key, x1, y1, x2, y2) {
  await pause();
  if (key) await page.keyboard.press(key);
  await page.mouse.move(P(x1), Q(y1));
  await page.mouse.down();
  await page.mouse.move(P((x1 + x2) / 2), Q((y1 + y2) / 2), { steps: 6 });
  await page.mouse.move(P(x2), Q(y2), { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(90);
}

async function drawDrag(key, x1, y1, x2, y2, label) {
  const before = await page.locator('#layer-list .layer-object-row').count();
  await drag(key, x1, y1, x2, y2);
  await page.waitForTimeout(110);
  let after = await page.locator('#layer-list .layer-object-row').count();
  if (after !== before + 1) {
    await drag(key, x1, y1, x2, y2);
    await page.waitForTimeout(140);
    after = await page.locator('#layer-list .layer-object-row').count();
    console.log(` ⚠ retry draw: ${label} (${before}→${after})`);
  }
}

async function fill(color) { await page.locator('#fill-color').fill(color); await pause(); }
async function stroke(color, weight) {
  await page.locator('#stroke-color').fill(color);
  await page.locator('#prop-stroke-width').fill(String(weight));
  await page.locator('#prop-stroke-width').press('Enter');
  await pause();
}
async function field(sel, value) {
  await page.locator(sel).fill(String(value));
  await page.locator(sel).press('Enter');
  await pause();
}
async function pick(x, y) {
  await pause();
  await page.keyboard.press('v');
  await page.mouse.click(P(x), Q(y));
  await page.waitForTimeout(70);
}
async function ctrlPick(x, y) {
  await pause();
  await page.keyboard.press('v');
  await page.keyboard.down('Control');
  await page.mouse.click(P(x), Q(y));
  await page.keyboard.up('Control');
  await page.waitForTimeout(70);
}

/* ---------------------------------------------------------------- */
/* Silhouette mass — overlapping circles (union junctions = notches)  */
/* ---------------------------------------------------------------- */
await step('Silhouette mass · overlapping circles');
const mass = [
  ['head', 505, 145, 715, 350],
  ['muzzle', 622, 232, 782, 352],
  ['cheek', 500, 275, 690, 455],
  ['chest', 452, 320, 668, 510],
  ['body', 330, 318, 678, 668],
  ['haunch', 318, 428, 568, 678],
  ['foot-hind', 352, 492, 572, 652],   // circle top of the flat hind foot
  ['foot-hind-flat', 352, 572, 572, 652], // rect under it → flat sole
  ['leg-up', 528, 420, 640, 532],
  ['leg-low', 542, 510, 640, 608],
  ['paw', 552, 548, 672, 668],         // circle top of the front paw
  ['paw-flat', 552, 608, 672, 668],    // rect under it → flat sole
];
for (const [label, x1, y1, x2, y2] of mass) {
  await drawDrag(label.includes('flat') ? 'r' : 'o', x1, y1, x2, y2, label);
  await fill('#111111');
  await stroke('#111111', 2);
}

/* ---------------------------------------------------------------- */
/* Ears — INTERSECT of two big circles = pointed lens (sharp tips)    */
/* ---------------------------------------------------------------- */
const ears = [
  ['ear-back', 72, -107, 622, 443, 562, -107, 1112, 443, -14],
  ['ear-front', 166, -106, 698, 426, 638, -106, 1170, 426, 7],
];
await step('Ears · circle pairs → Pathfinder Intersect (pointed lens)');
for (const [label, ax1, ay1, ax2, ay2, bx1, by1, bx2, by2, rot] of ears) {
  await drawDrag('o', ax1, ay1, ax2, ay2, `${label}-a`);
  await stroke('#111111', 2);
  await drawDrag('o', bx1, by1, bx2, by2, `${label}-b`);
  await stroke('#111111', 2);
  const midX = (ax1 + ax2 + bx1 + bx2) / 4;
  await ctrlPick((ax1 + ax2) / 2, (ay1 + ay2) / 2);
  await ctrlPick((bx1 + bx2) / 2 - 6, (by1 + by2) / 2 + 6);
  await page.locator('[data-action="pf-intersect"]').click();
  await page.waitForTimeout(180);
  await fill('#111111');
  await stroke('#111111', 2);
  if (rot) await field('#prop-rotation', rot);
  void midX;
}

/* ---------------------------------------------------------------- */
/* Tail — PEN polygon with sharp corners, softened via the NEW        */
/* "live corner" lever (pull the knob at a vertex to round it)         */
/* ---------------------------------------------------------------- */
await step('Tail · Pen polygon + live-corner lever');
await pause();
await page.keyboard.press('p');
const penPoints = [[338, 496], [232, 552], [318, 590]];
for (const [x, y] of penPoints) { await page.mouse.click(P(x), Q(y)); await page.waitForTimeout(70); }
await page.mouse.click(P(penPoints[0][0]), Q(penPoints[0][1])); // click first anchor → closes path
await page.waitForTimeout(150);
await fill('#111111');
await stroke('#111111', 2);

/** Pull the live-corner knob at (corner, between two neighbours). */
async function filletCorner(cx, cy, nx1, ny1, nx2, ny2, pull) {
  const inV = [cx - nx1, cy - ny1];
  const outV = [nx2 - cx, ny2 - cy];
  const li = Math.hypot(...inV) || 1;
  const lo = Math.hypot(...outV) || 1;
  let bis = [-inV[0] / li + outV[0] / lo, -inV[1] / li + outV[1] / lo];
  const lb = Math.hypot(...bis) || 1;
  bis = [bis[0] / lb, bis[1] / lb];
  const offset = 15 / tf.a;
  const knob = [cx + bis[0] * offset, cy + bis[1] * offset];
  await pause();
  await page.keyboard.press('a');
  await page.mouse.move(P(knob[0]), Q(knob[1]));
  await page.waitForTimeout(120);
  await page.mouse.down();
  await page.mouse.move(P(cx + bis[0] * (offset + pull)), Q(cy + bis[1] * (offset + pull)), { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(120);
}
await filletCorner(338, 496, 318, 590, 232, 552, 44); // root corner blends into the haunch
await filletCorner(232, 552, 338, 496, 318, 590, 14); // tip keeps a soft point
await filletCorner(318, 590, 232, 552, 338, 496, 36); // bottom fluff corner

/* ---------------------------------------------------------------- */
/* Unite everything into one silhouette compound                      */
/* ---------------------------------------------------------------- */
await step('Marquee select all → Pathfinder Unite');
await pause();
await page.keyboard.press('v');
await drag(null, 120, 20, 1180, 780);
await page.locator('[data-action="pf-unite"]').click();
await page.waitForTimeout(300);
console.log(` ✚ unite → ${await page.locator('#layer-list .layer-object-row').count()} row(s)`);

/* ---------------------------------------------------------------- */
/* White slit details                                                 */
/* ---------------------------------------------------------------- */
const seams = [
  ['ear-slit', 566, 88, 582, 262, -14],
  ['thigh-seam', 410, 455, 432, 640, 24],
  ['eye', 622, 218, 652, 250, 0],
];
await step('White slit details');
for (const [label, x1, y1, x2, y2, rot] of seams) {
  await drawDrag('o', x1, y1, x2, y2, label);
  await fill('#ffffff');
  await stroke('#ffffff', 1);
  if (rot) await field('#prop-rotation', rot);
}

/* ---------------------------------------------------------------- */
/* NEW tools workflow: Pen 3-point arc → Curvature bend → Outline     */
/* Stroke converts the stroked arc into a filled organic white swoosh */
/* ---------------------------------------------------------------- */
await step('Chest swoosh · Pen arc');
await pause();
await page.keyboard.press('p');
const chin = [[556, 418], [610, 396], [664, 420]];
for (const [x, y] of chin) { await page.mouse.click(P(x), Q(y)); await page.waitForTimeout(70); }
await pause(); // Enter finishes the OPEN path (Illustrator parity)
await page.keyboard.press('Enter');
await page.waitForTimeout(160);

await step('Select arc → Curvature flyout → bend the middle anchor');
await pick(chin[1][0], chin[1][1]);
await page.locator('.tool-family[data-family="path"] [data-family-trigger]').click();
await page.locator('[data-flyout-item="curvature"]').click();
await page.waitForTimeout(140);
await page.mouse.move(P(chin[1][0]), Q(chin[1][1]));
await page.mouse.down();
await page.mouse.move(P(chin[1][0] - 4), Q(chin[1][1] - 18), { steps: 8 }); // realistic drag bend
await page.mouse.up();
await page.waitForTimeout(170);
await fill('#ffffff');
await stroke('#ffffff', 8);

/* ---------------------------------------------------------------- */
/* Type · headline + slogan (Character panel styling)                 */
/* ---------------------------------------------------------------- */
await step('Type · RABBIT LOGO');
await pause();
await page.keyboard.press('t');
await page.mouse.click(P(640), Q(752));
await page.waitForTimeout(180);
await fill('#111111');
await field('#prop-type-size', 62);
await page.locator('#prop-type-weight').selectOption('700');
await field('#prop-type-tracking', 4);
await page.locator('#prop-type-anchor').selectOption('middle');

await step('Type · slogan');
await pause();
await page.keyboard.press('t');
await page.mouse.click(P(640), Q(790));
await page.waitForTimeout(180);
await fill('#111111');
await field('#prop-type-size', 26);
await page.locator('#prop-type-anchor').selectOption('middle');

await step('Align · center-x both lines');
await pick(640, 730);
await page.keyboard.down('Control');
await page.mouse.click(P(640), Q(780));
await page.keyboard.up('Control');
await page.waitForTimeout(80);
await page.locator('[data-align="center-x"]:visible').first().click();

/* ---------------------------------------------------------------- */
/* Group + rename, screenshots first, export last                     */
/* ---------------------------------------------------------------- */
await step('Group (Ctrl+G) · rename via Layers dialog');
await pause();
await page.keyboard.press('v');
await drag(null, 120, 20, 1180, 800 - 10);
await page.keyboard.press('Control+g');
await page.waitForTimeout(120);
await page.evaluate(() => document.querySelector('#layer-list [data-object-rename]').click());
await page.waitForTimeout(150);

await step('Screenshots · then export PNG + SVG');
await page.waitForTimeout(300);
await page.locator('#editor-canvas').screenshot({ path: `${OUT}/rabbit-logo-canvas.png` });
await page.screenshot({ path: `${OUT}/rabbit-logo-app.png` });
await page.waitForTimeout(400);
for (let pass = 0; pass < 2; pass += 1) {
  const pngDone = page.waitForEvent('download');
  await pause();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Export PNG');
  await page.keyboard.press('Enter');
  const png = await pngDone;
  await png.saveAs(`${OUT}/rabbit-logo.png`);

  const svgDone = page.waitForEvent('download');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Export SVG');
  await page.keyboard.press('Enter');
  const svgFile = await svgDone;
  await svgFile.saveAs(`${OUT}/rabbit-logo.svg`);
  await page.waitForTimeout(350);
}

const rows = await page.locator('#layer-list .layer-object-row').count();
console.log(`\n✅ Rabbit logo v2 complete — ${rows} layer row(s)`);
console.log(`   ${OUT}/rabbit-logo.png  (exported PNG)`);
console.log(`   ${OUT}/rabbit-logo.svg  (exported SVG)`);
console.log(`   ${OUT}/rabbit-logo-canvas.png  (canvas screenshot)`);
console.log(`   ${OUT}/rabbit-logo-app.png  (full editor)`);
await browser.close();