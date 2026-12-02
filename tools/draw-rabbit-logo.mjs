/**
 * Vectorize logo driver — composes the "RABBIT LOGO" reference artwork
 * (sitting rabbit silhouette + headline + slogan) through the real editor UI.
 *
 * Run: node tools/draw-rabbit-logo.mjs            (headed — watch it draw)
 *      SCENE_HEADLESS=1 node tools/draw-rabbit-logo.mjs
 *
 * Env: SCENE_URL editor URL (default http://127.0.0.1:5173/editor)
 *      SCENE_OUT output dir (default <tmp>/vectorize-logo)
 *
 * Coordinates are DOCUMENT space (artboard 1280×800) and mapped through the
 * live viewport like tools/draw-rabbit.mjs.
 *
 * Feature exercises: Ellipse (silhouette parts), Transform panel rotation
 * (ears), Marquee selection, Pathfinder Unite (single silhouette compound),
 * white seam detail shapes, Type tool (headline + slogan via prompt), Character
 * panel (size/weight/tracking/anchor = centered logo text), Align (center-x),
 * Group (Ctrl+G) + Layers rename, and Command-Palette PNG/SVG export
 * (screenshots first so the final export reflects the rendered state).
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

async function fill(color) {
  await page.locator('#fill-color').fill(color);
  await pause();
}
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

/* ---------------------------------------------------------------- */
/* Silhouette body — nine ellipses, styled black                      */
/* ---------------------------------------------------------------- */
const black = [
  ['body', 320, 295, 685, 645, 0],
  ['head', 560, 235, 780, 440, 0],
  ['muzzle', 690, 330, 875, 410, 0],
  ['ear-back', 583, 60, 648, 308, -18],
  ['ear-front', 652, 48, 732, 298, 12],
  ['haunch', 285, 430, 575, 700, 0],
  ['hind-foot', 330, 615, 660, 685, 0],
  ['front-paw', 585, 608, 775, 680, 0],
  ['tail', 225, 445, 305, 525, 0],
];
await step('Silhouette · nine ellipses');
for (const [label, x1, y1, x2, y2, rot] of black) {
  await drawDrag('o', x1, y1, x2, y2, label);
  await fill('#111111');
  await stroke('#111111', 2);
  if (rot) await field('#prop-rotation', rot);
}

/* ---------------------------------------------------------------- */
/* Pathfinder Unite → one silhouette compound                         */
/* ---------------------------------------------------------------- */
await step('Marquee select all → Pathfinder Unite');
await pause();
await page.keyboard.press('v');
await drag(null, 120, 20, 980, 760);
await page.locator('[data-action="pf-unite"]').click();
await page.waitForTimeout(250);
const afterUnite = await page.locator('#layer-list .layer-object-row').count();
console.log(` ✚ unite → ${afterUnite} row(s)`);

/* ---------------------------------------------------------------- */
/* White seam details (ear split, chest, thigh, eye)                  */
/* ---------------------------------------------------------------- */
const seams = [
  ['ear-slit', 610, 90, 630, 290, -18],
  ['chest-seam', 614, 415, 634, 625, 10],
  ['thigh-seam', 350, 475, 378, 690, 28],
  ['eye', 668, 292, 700, 322, 0],
];
await step('White seam details');
for (const [label, x1, y1, x2, y2, rot] of seams) {
  await drawDrag('o', x1, y1, x2, y2, label);
  await fill('#ffffff');
  await stroke('#ffffff', 1);
  if (rot) await field('#prop-rotation', rot);
}

/* ---------------------------------------------------------------- */
/* Type tool · headline + slogan (Character panel styling)            */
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
/* Group the artwork and rename it                                    */
/* ---------------------------------------------------------------- */
await step('Group (Ctrl+G) · rename via Layers dialog');
await pause();
await page.keyboard.press('v');
await drag(null, 120, 20, 980, 800 - 10);
await page.keyboard.press('Control+g');
await page.waitForTimeout(120);
await page.evaluate(() => document.querySelector('#layer-list [data-object-rename]').click());
await page.waitForTimeout(150);

/* ---------------------------------------------------------------- */
/* Screenshots first, export last (the document settles mid-queue)    */
/* ---------------------------------------------------------------- */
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
console.log(`\n✅ Rabbit logo complete — ${rows} layer row(s)`);
console.log(`   ${OUT}/rabbit-logo.png  (exported PNG)`);
console.log(`   ${OUT}/rabbit-logo.svg  (exported SVG)`);
console.log(`   ${OUT}/rabbit-logo-canvas.png  (canvas screenshot)`);
console.log(`   ${OUT}/rabbit-logo-app.png  (full editor)`);
await browser.close();