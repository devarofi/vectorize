/**
 * Vectorize scene driver — draws a composite "rabbit" artwork through the real
 * editor UI (tool hotkeys + pointer drags + panel controls), then exports it.
 *
 * Run:   node tools/draw-rabbit.mjs            (headed — watch it draw live)
 *        SCENE_HEADLESS=1 node tools/draw-rabbit.mjs
 *
 * Env:   SCENE_URL  editor URL   (default http://127.0.0.1:5173/editor)
 *        SCENE_OUT  output dir   (default <tmp>/vectorize-scene)
 *
 * All coordinates below are DOCUMENT (artboard 1280×800) coordinates; the
 * script maps them to screen through the live viewport, so the artwork always
 * fits the artboard and exports without clipping.
 *
 * Exercises the full tool set: rect, ellipse, line, pen, pencil, brush,
 * eraser, eyedropper, marquee selection, Ctrl+click additive selection,
 * Shape Builder (Shift+M), Pathfinder Minus Front, Align, Transform panel
 * (rotate/opacity), duplicate + nudge, gradient editor, layer locking,
 * object renaming and Command-Palette export.
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.env.SCENE_URL || 'http://127.0.0.1:5173/editor';
const OUT = process.env.SCENE_OUT || 'C:/Users/Deva/AppData/Local/Temp/vectorize-scene';
const HEADED = process.env.SCENE_HEADLESS !== '1';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: !HEADED });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const stepPause = HEADED ? 200 : 0;
const step = (label) => {
  if (label) console.log('·', label);
  return page.waitForTimeout(stepPause);
};

await page.goto(BASE);
await page.waitForSelector('#editor-canvas');
await page.waitForFunction(() => document.querySelector('#editor-canvas g.scene'), null, { timeout: 15000 });
await page.waitForTimeout(500);
const box = await page.locator('#editor-canvas').boundingBox();
const tf = await page.evaluate(() => {
  const node = document.querySelector('#editor-canvas g.scene') || document.querySelector('#editor-canvas');
  const attr = (node && node.getAttribute('transform')) || '';
  const m = /translate\(([-\d.]+)[, ]\s*([\-\d.]+)\)\s*scale\(([-\d.]+)(?:[, ]\s*([-\d.]+))?\)/.exec(attr);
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
  const attempt = async () => {
    await pause();
    if (key) await page.keyboard.press(key);
    await page.mouse.move(P(x1), Q(y1));
    await page.mouse.down();
    await page.mouse.move(P((x1 + x2) / 2), Q((y1 + y2) / 2), { steps: 6 });
    await page.mouse.move(P(x2), Q(y2), { steps: 6 });
    await page.mouse.up();
  };
  await attempt();
  return true;
}

/** Drag that must create exactly one object; retries once and notes it. */
async function drawDrag(key, x1, y1, x2, y2, label) {
  const before = await page.locator('#layer-list .layer-object-row').count();
  await drag(key, x1, y1, x2, y2);
  await page.waitForTimeout(120);
  let after = await page.locator('#layer-list .layer-object-row').count();
  if (after !== before + 1) {
    await drag(key, x1, y1, x2, y2);
    await page.waitForTimeout(150);
    after = await page.locator('#layer-list .layer-object-row').count();
    console.log(`   ⚠ retry draw: ${label || key} (${before}→${after})`);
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

async function clickCanvas(x, y, { control = false, shift = false } = {}) {
  if (control) await page.keyboard.down('Control');
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(P(x), Q(y));
  if (control) await page.keyboard.up('Control');
  if (shift) await page.keyboard.up('Shift');
  await page.waitForTimeout(60);
}

/** Track object order; logs which object moved right after a labelled step. */
let lastOrder = [];
async function watch(label) {
  const ids = await page.evaluate(() =>
    [...document.querySelectorAll('#layer-list .layer-object-row')].map((n) => n.getAttribute('data-object-id') + ':' + (n.querySelector('.layer-object-select')?.textContent.trim() || '?')));
  const now = [...ids].reverse(); // UI rows are array-reversed; restore doc order
  const diffs = [];
  const nowIds = now.map((entry) => entry.split(':')[0]);
  const prevIds = lastOrder.map((entry) => entry.split(':')[0]);
  if (lastOrder.length && nowIds.join() !== prevIds.join()) {
    nowIds.forEach((id, index) => {
      const prevIndex = prevIds.indexOf(id);
      if (prevIndex !== -1 && prevIndex !== index) diffs.push(`${id.split('_')[0]} moved ${prevIndex}→${index}`);
      if (prevIndex === -1) diffs.push(`${id.split('_')[0]} added @${index}`);
    });
    prevIds.forEach((id) => { if (!nowIds.includes(id)) diffs.push(`${id.split('_')[0]} removed`); });
    console.log(`   ⇄ order [${label}]: ${diffs.join(' · ') || '(rearranged)'}`);
  }
  lastOrder = now;
}

/** Switch to the Selection tool for click-based interactions. */
async function selectTool() {
  await pause();
  await page.keyboard.press('v');
  await page.waitForTimeout(40);
}

/* ---------------------------------------------------------------- */
/* Scene background — rect, gradient, locking                         */
/* ---------------------------------------------------------------- */
await step('Rect · sky + linear gradient + lock');
await drawDrag('r', 40, 40, 1240, 600, 'sky');
await fill('#bfe3ff');
await page.locator('#prop-gradient-type').selectOption('linear');
await field('#prop-gradient-angle', 90);
await pause();
await page.keyboard.press('Control+2');

await step('Rect · ground');
await drawDrag('r', 40, 600, 1240, 780, 'ground');
await fill('#7bc96f');

/* ---- Crescent moon — ellipse + marquee + Pathfinder Minus Front ---- */
await step('Ellipse · moon + marquee + Pathfinder Minus Front');
await drawDrag('o', 990, 80, 1140, 230, 'moon-a');
await fill('#f5b942');
await drawDrag('o', 1030, 55, 1180, 205, 'moon-b');
await fill('#f5b942');
await drag('v', 950, 30, 1210, 260); // marquee over both moons
await page.locator('[data-action="pf-minus"]').click();
await step('Minus Front applied');

/* ---------------------------------------------------------------- */
/* Rabbit — body, head, tail via ellipse                              */
/* ---------------------------------------------------------------- */
await step('Ellipse · body, head, tail');
await drawDrag('o', 490, 400, 830, 780, 'body');
await fill('#ffffff');
await drawDrag('o', 530, 150, 790, 410, 'head');
await fill('#ffffff');
await drawDrag('o', 825, 470, 895, 540, 'tail');
await fill('#ffffff');

await step('Ellipse · ears + Transform panel rotation');
await drawDrag('o', 560, 25, 640, 255, 'earL');
await fill('#ffffff');
await field('#prop-rotation', -12);
await drawDrag('o', 680, 25, 760, 255, 'earR');
await fill('#ffffff');
await field('#prop-rotation', 12);
await drawDrag('o', 582, 50, 622, 230, 'innerL');
await fill('#f7b6c2');
await field('#prop-rotation', -12);
await drawDrag('o', 700, 50, 740, 230, 'innerR');
await fill('#f7b6c2');
await field('#prop-rotation', 12);

/* ---- Eyes + glint via Duplicate & nudge ---- */
await step('Ellipse · eyes + Ctrl+D duplicate/nudge glint');
await drawDrag('o', 600, 215, 660, 275, 'eyeL');
await fill('#111827');
await drawDrag('o', 685, 215, 745, 275, 'eyeR');
await fill('#111827');
await drawDrag('o', 615, 230, 632, 247, 'glint');
await fill('#ffffff');
await pause();
await page.keyboard.press('Control+d');
for (let i = 0; i < 8; i += 1) await page.keyboard.press('Shift+ArrowRight');
for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowRight');

/* ---- Nose via pen, cheeks with opacity ---- */
await step('Pen · nose · Ellipse · cheeks');
await pause();
await page.keyboard.press('p');
await clickCanvas(662, 300);
await clickCanvas(690, 332);
await clickCanvas(635, 332);
await page.keyboard.press('Enter');
await fill('#e2574c');
await drawDrag('o', 565, 285, 630, 335, 'cheekL');
await fill('#f7b6c2');
await field('#prop-opacity', 85);
await drawDrag('o', 695, 285, 760, 335, 'cheekR');
await fill('#f7b6c2');
await field('#prop-opacity', 85);

/* ---- Pencil smile, brush brows ---- */
await step('Pencil · smile · Brush · brows');
await drawDrag('n', 660, 332, 632, 358, 'smileL');
await stroke('#8b2f2f', 4);
await drawDrag('n', 664, 332, 692, 358, 'smileR');
await stroke('#8b2f2f', 4);
await drawDrag('b', 585, 190, 638, 176, 'browL');
await stroke('#111827', 5);
await drawDrag('b', 688, 176, 740, 190, 'browR');
await stroke('#111827', 5);

/* ---- Whiskers via line ---- */
await step('Line · whiskers');
await drawDrag('l', 410, 300, 552, 316, 'whisk1');
await stroke('#334155', 3);
await drawDrag('l', 398, 340, 550, 340, 'whisk2');
await stroke('#334155', 3);
await drawDrag('l', 410, 382, 552, 362, 'whisk3');
await stroke('#334155', 3);
await drawDrag('l', 915, 316, 773, 300, 'whisk4');
await stroke('#334155', 3);
await drawDrag('l', 927, 340, 775, 340, 'whisk5');
await stroke('#334155', 3);
await drawDrag('l', 915, 362, 773, 382, 'whisk6');
await stroke('#334155', 3);

/* ---- Paws merged into the body via the Shape Builder ---- */
await step('Shape Builder · merge body + paws');
await drawDrag('o', 500, 700, 625, 795, 'pawL');
await fill('#ffffff');
await drawDrag('o', 700, 700, 825, 795, 'pawR');
await fill('#ffffff');
await selectTool();
await clickCanvas(660, 470);
await clickCanvas(545, 745, { control: true });
await clickCanvas(780, 745, { control: true });
await pause();
await page.keyboard.press('Shift+M');
await clickCanvas(660, 470);   // body-only face
await clickCanvas(545, 782);   // left paw face
await clickCanvas(780, 782);   // right paw face
await page.keyboard.press('Enter');
await step('Merged');
await watch('post-sb');

/* ---- Align panel on the eye glints ---- */
await step('Align · top-align glints');
await selectTool();
await clickCanvas(623, 238);
await clickCanvas(715, 238, { control: true });
await page.locator('[data-align="top"]').click();
await watch('post-align');

/* ---- Eyedropper: head fill onto the tail ---- */
await step('Eyedropper · tail ← head');
await selectTool();
await clickCanvas(858, 505);
await pause();
await page.keyboard.press('i');
await clickCanvas(662, 205);
await pause();
await page.keyboard.press('v');
await watch('post-eyedropper');
await step('Eraser · remove a scratch rect');
await drawDrag('r', 950, 600, 1060, 700, 'scratch');
await pause();
await selectTool();
await page.keyboard.press('Shift+E');
await clickCanvas(1000, 650);
await pause();
await page.keyboard.press('v');

/* ---- Arrange nose above the cheeks ---- */
await step('Arrange · nose to front');
await selectTool();
await clickCanvas(655, 315);
await watch('post-nose-click');
await page.keyboard.press('Control+Shift+]');
await watch('post-arrange-1');

/* ---- Radial gradient on the body via the stop editor ---- */
await step('Gradient stops · body');
await selectTool();
await clickCanvas(660, 520);
await page.locator('#prop-gradient-type').selectOption('radial');
await page.waitForTimeout(150);
const stops = page.locator('#gradient-stops input[data-stop-color]');
if (await stops.count()) {
  await stops.first().fill('#ffffff');
  await stops.last().fill('#dbeafe');
}
await pause();

/* ---- Rename in the Layers panel (prompt dialog) ---- */
await step('Layers · rename merged body');
await watch('pre-rename');
page.once('dialog', (dialog) => dialog.accept('Badan kelinci'));
await page.locator('[data-panel-tab="layers"]').click();
await page.waitForTimeout(150);
const renameBtn = page.locator('.layer-object-row', { hasText: 'Rectangle' }).last().locator('[data-object-rename]');
if (await renameBtn.count()) await renameBtn.click();
await watch('post-rename');
await selectTool();
await page.keyboard.press('Control+Shift+]'); // ensure arrange works on nose
await watch('post-arrange');

/* ---------------------------------------------------------------- */
/* Export through the Command Palette (twice: the document may settle  */
/* right after the palette actions, so the last export wins).          */
/* ---------------------------------------------------------------- */
await step('Command Palette · export PNG + SVG');
await pause();
for (let pass = 0; pass < 2; pass += 1) {
  const pngDone = page.waitForEvent('download');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Export PNG');
  await page.keyboard.press('Enter');
  const png = await pngDone;
  await png.saveAs(`${OUT}/rabbit.png`);

  const svgDone = page.waitForEvent('download');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Export SVG');
  await page.keyboard.press('Enter');
  const svgFile = await svgDone;
  await svgFile.saveAs(`${OUT}/rabbit.svg`);
  await page.waitForTimeout(300);
}

await page.locator('#editor-canvas').screenshot({ path: `${OUT}/rabbit-canvas.png` });
await page.screenshot({ path: `${OUT}/rabbit-app.png` });

const rows = await page.locator('#layer-list .layer-object-row').count();
const docOrder = await page.evaluate(() => {
  const api = window.vectorizeEditor;
  if (!api) return ['<no hook>'];
  const out = [];
  api.store.doc.peek().layers.forEach((layer) => layer.shapes.forEach((shape, index) =>
    out.push(`${index} ${shape.kind}:${shape.name}#${String(shape.id).split('_').pop()}`)));
  return out;
});
const domOrder = await page.evaluate(() =>
  [...document.querySelectorAll('#editor-canvas g.scene g > *')].map((n, index) =>
    `${index} ${n.tagName}#${String(n.getAttribute('data-shape-id') || n.id || '').split('_').pop()}`));
console.log('DOC array order:');
console.log(docOrder.map((l) => '  ' + l).join('\n'));
console.log('DOM paint order:');
console.log(domOrder.map((l) => '  ' + l).join('\n'));
console.log(`\n✅ Rabbit scene complete — ${rows} objects`);
console.log(`   ${OUT}/rabbit.png  (exported via Command Palette)`);
console.log(`   ${OUT}/rabbit.svg`);
console.log(`   ${OUT}/rabbit-canvas.png  (canvas screenshot)`);
console.log(`   ${OUT}/rabbit-app.png  (full editor with panels)`);
await browser.close();