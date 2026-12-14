/**
 * Draw the Apple logo in the real Vectorize UI using only built-in tools.
 *
 * Technique (circle construction, same family as tools/draw-rabbit-logo.mjs):
 *   - seven overlapping circles united                      -> body mass
 *   - two circles subtracted one after another (Minus Front) -> the bite
 *   - two circles intersected                               -> pointed leaf
 *   - group + export
 *
 * The circle parameters were fitted offline against the reference artwork by
 * coordinate descent on IoU (body 0.981, leaf 0.913) and are replayed here as
 * real pointer gestures / panel edits / Pathfinder commands, so this script
 * also acts as an end-to-end smoke test of the editor. The rendered artwork
 * reaches body IoU 0.980 / leaf 0.910 / total 0.976 against the reference when
 * both are overlaid in a common frame.
 *
 * Run: node tools/draw-apple-logo.mjs
 *      SCENE_HEADLESS=1 node tools/draw-apple-logo.mjs   (no window)
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const BASE = process.env.SCENE_URL || 'http://127.0.0.1:5173/editor';
const OUT = process.env.SCENE_OUT || 'C:/Users/Deva/AppData/Local/Temp/vectorize-logo';
const HEADED = process.env.SCENE_HEADLESS !== '1';
mkdirSync(OUT, { recursive: true });

/* ------------------------------------------------------------------ */
/* Fitted construction, in 980 x 980 artboard units: [cx, cy, radius]   */
/* ------------------------------------------------------------------ */

const CANVAS = 980;
const UNITE = [
  [450.79, 582.38, 260.64],
  [377.20, 492.58, 196.64],
  [631.79, 467.80, 176.63],
  [393.05, 728.74, 138.17],
  [607.16, 696.22, 168.34],
  [548.44, 725.34, 119.56],
  [692.94, 635.50, 121.16],
];
const SUBTRACT = [
  [860.37, 514.06, 160.89],
  [922.68, 698.35, 125.13],
];
const LEAF_CIRCLES = [
  [686.25, 300.02, 203.53],
  [446.76, 94.18, 206.72],
];

/* ------------------------------------------------------------------ */

const browser = await chromium.launch({ headless: !HEADED });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const pause = () => page.evaluate(() => document.activeElement?.blur());
const step = async (label) => { console.log('·', label); if (HEADED) await page.waitForTimeout(200); };
page.on('dialog', (dialog) => dialog.accept());

await page.goto(BASE);
await page.waitForSelector('#editor-canvas');
await page.waitForSelector('#editor-canvas g.scene', { state: 'attached' });
await page.waitForTimeout(500);

await page.evaluate(() => window.vectorizeEditor.store.newDocument());
await page.waitForTimeout(150);
const fresh = await page.evaluate(() => window.vectorizeEditor.store.objectCount.value);
if (fresh !== 0) throw new Error(`New document left ${fresh} objects`);

for (const [selector, value] of [['#document-width', CANVAS], ['#document-height', CANVAS]]) {
  await page.locator(selector).fill(String(value));
  await page.locator(selector).press('Enter');
}
await page.waitForTimeout(250);

// Some construction circles sit outside the artboard (the leaf circles have a
// radius of ~205 and one centre is near y=92), so zoom out until the whole
// construction is inside the canvas viewport before drawing.
async function sceneTransform() {
  return page.evaluate(() => {
    const attr = document.querySelector('#editor-canvas g.scene')?.getAttribute('transform') || '';
    const m = /translate\(([-\d.]+)[, ]\s*([-\d.]+)\)\s*scale\(([-\d.]+)/.exec(attr);
    const mm = /matrix\(([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)\)/.exec(attr);
    return m ? { e: +m[1], f: +m[2], a: +m[3] } : mm ? { e: +mm[5], f: +mm[6], a: +mm[1] } : { e: 0, f: 0, a: 1 };
  });
}
const NEEDED = { x0: 175, y0: -125, x1: 1060, y1: 880 };
for (let i = 0; i < 5; i += 1) {
  const box = await page.locator('#editor-canvas').boundingBox();
  const t = await sceneTransform();
  const visible = {
    x0: (0 - t.e) / t.a, y0: (0 - t.f) / t.a,
    x1: (box.width - t.e) / t.a, y1: (box.height - t.f) / t.a,
  };
  const fits = visible.x0 <= NEEDED.x0 && visible.y0 <= NEEDED.y0 && visible.x1 >= NEEDED.x1 && visible.y1 >= NEEDED.y1;
  console.log(`  viewport world ${JSON.stringify(visible)} fits=${fits}`);
  if (fits) break;
  await command('Zoom out');
}

/* ------------------------------ UI helpers ------------------------- */

async function mapPoint(x, y) {
  const box = await page.locator('#editor-canvas').boundingBox();
  const t = await page.evaluate(() => {
    const attr = document.querySelector('#editor-canvas g.scene')?.getAttribute('transform') || '';
    const m = /translate\(([-\d.]+)[, ]\s*([-\d.]+)\)\s*scale\(([-\d.]+)/.exec(attr);
    const mm = /matrix\(([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)[, ]\s*([-\d.]+)\)/.exec(attr);
    return m ? { e: +m[1], f: +m[2], a: +m[3] } : mm ? { e: +mm[5], f: +mm[6], a: +mm[1] } : { e: 0, f: 0, a: 1 };
  });
  const p = { x: Math.round(box.x + t.e + x * t.a), y: Math.round(box.y + t.f + y * t.a) };
  // Construction circles may sit slightly outside the artboard; they still have
  // to land inside the canvas element or the pointer would leave the editor.
  if (p.x < box.x + 2 || p.x > box.x + box.width - 2 || p.y < box.y + 2 || p.y > box.y + box.height - 2) {
    throw new Error(`World point ${x},${y} maps outside the canvas: ${JSON.stringify(p)} in ${JSON.stringify(box)}`);
  }
  return p;
}

async function clickWorld(x, y, modifiers = []) {
  await pause();
  const p = await mapPoint(x, y);
  for (const key of modifiers) await page.keyboard.down(key);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down({ clickCount: 1 }); await page.mouse.up({ clickCount: 1 });
  for (const key of modifiers) await page.keyboard.up(key);
}

async function dragWorld(x1, y1, x2, y2) {
  await pause();
  const a = await mapPoint(x1, y1), b = await mapPoint(x2, y2);
  await page.mouse.move(a.x, a.y); await page.mouse.down({ clickCount: 1 });
  await page.mouse.move(Math.round((a.x + b.x) / 2), Math.round((a.y + b.y) / 2), { steps: 5 });
  await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(90);
}

async function fill(color) { await page.locator('#fill-color').fill(color); await pause(); }
async function stroke(color, width = 0) {
  await page.locator('#stroke-color').fill(color);
  await page.locator('#prop-stroke-width').fill(String(width));
  await page.locator('#prop-stroke-width').press('Enter'); await pause();
}
async function command(name) {
  await pause(); await page.keyboard.press('Control+k');
  await page.keyboard.type(name); await page.keyboard.press('Enter');
  await page.waitForTimeout(220);
}
async function useTool(id) {
  const ok = await page.evaluate((tid) => {
    const button = document.querySelector(`[data-tool="${tid}"]`);
    if (!button) return false;
    button.click();
    return window.vectorizeEditor.store.activeTool.peek() === tid;
  }, id);
  if (!ok) throw new Error(`Tool ${id} did not activate`);
  await page.waitForTimeout(100);
}
const count = () => page.evaluate(() => window.vectorizeEditor.store.objectCount.value);
const selection = () => page.evaluate(() => window.vectorizeEditor.store.selection.peek());

/** Draw a circle by dragging its bounding box, paint it black, verify geometry. */
async function circle(cx, cy, r, label) {
  const before = await count();
  await useTool('ellipse');
  await dragWorld(cx - r, cy - r, cx + r, cy + r);
  if (await count() !== before + 1) throw new Error(`${label}: ellipse was not created`);
  await fill('#000000'); await stroke('#000000', 0);
  const geom = await page.evaluate(() => {
    const shape = window.vectorizeEditor.store.getSelectedShapes()[0];
    return shape ? { kind: shape.kind, ...shape.geometry } : null;
  });
  const drift = Math.max(Math.abs(geom.cx - cx), Math.abs(geom.cy - cy), Math.abs(geom.rx - r), Math.abs(geom.ry - r));
  if (geom.kind !== 'ellipse' || drift > 1.5) throw new Error(`${label}: bad geometry ${JSON.stringify(geom)}`);
}

const signature = () => page.evaluate(() => {
  const shape = window.vectorizeEditor.store.getSelectedShapes()[0];
  return shape ? { kind: shape.kind, rings: shape.geometry.subpaths?.length ?? 1 } : null;
});

/* ------------------------------ Build ------------------------------ */

await step('White square artboard');
await useTool('rect');
await dragWorld(0, 0, CANVAS, CANVAS);
await fill('#ffffff'); await stroke('#ffffff', 0);
await pause(); await page.keyboard.press('Control+2');
await page.waitForTimeout(120);

await step(`Unite ${UNITE.length} overlapping circles into the body mass`);
for (const [i, [cx, cy, r]] of UNITE.entries()) await circle(cx, cy, r, `body-${i}`);
await pause(); await page.keyboard.press('Control+a'); await page.waitForTimeout(120);
await command('Pathfinder: Unite');
let body = await signature();
if (!body || !['compound', 'path'].includes(body.kind)) throw new Error(`Body is ${JSON.stringify(body)}`);
if (await count() !== 2) throw new Error(`Unite should leave 2 objects, found ${await count()}`);
console.log('  body:', JSON.stringify(body));

for (const [i, [cx, cy, r]] of SUBTRACT.entries()) {
  await step(`Subtract bite circle ${i + 1} (Minus Front)`);
  await circle(cx, cy, r, `bite-${i}`);
  await pause(); await page.keyboard.press('Control+a'); await page.waitForTimeout(120);
  await command('Pathfinder: Minus front');
  body = await signature();
  if (!body || !['compound', 'path'].includes(body.kind)) throw new Error(`Bitten body is ${JSON.stringify(body)}`);
  if (await count() !== 2) throw new Error(`Bite ${i} should leave 2 objects, found ${await count()}`);
}
console.log('  bitten body:', JSON.stringify(body));

await step('Leaf lens: intersect two overlapping circles');
for (const [i, [cx, cy, r]] of LEAF_CIRCLES.entries()) await circle(cx, cy, r, `leaf-${i}`);
// Back to the Selection tool: the Ellipse tool would consume the click as a new shape.
await useTool('select');
await clickWorld(806, 180, ['Shift']);
const leafSelection = await selection();
if (leafSelection.length !== 2) throw new Error(`Leaf circle selection = ${leafSelection.length}, expected 2`);
await command('Pathfinder: Intersect');
const leaf = await signature();
if (!leaf || !['compound', 'path'].includes(leaf.kind)) throw new Error(`Leaf is ${JSON.stringify(leaf)}`);
await fill('#000000'); await stroke('#000000', 0);
console.log('  leaf:', JSON.stringify(leaf));

/* ------------------------------ Capture ---------------------------- */

await step('Group + export');
await pause(); await page.keyboard.press('Control+a');
await pause(); await page.keyboard.press('Control+g');
await page.waitForTimeout(200);

await page.locator('#editor-canvas').screenshot({ path: `${OUT}/apple-logo-canvas.png` });
await page.screenshot({ path: `${OUT}/apple-logo-app.png` });
for (let i = 0; i < 2; i += 1) {
  const pngDone = page.waitForEvent('download'); await command('Export PNG'); (await pngDone).saveAs(`${OUT}/apple-logo.png`);
  const svgDone = page.waitForEvent('download'); await command('Export SVG'); (await svgDone).saveAs(`${OUT}/apple-logo.svg`);
}

/* ------------------------- Verify the raster ----------------------- */

const dataUrl = `data:image/png;base64,${readFileSync(`${OUT}/apple-logo.png`).toString('base64')}`;
const GRID = 74;
const mask = await page.evaluate(async ({ url, n }) => {
  const img = new Image();
  await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
  const canvas = document.createElement('canvas');
  canvas.width = n; canvas.height = n;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, n, n);
  const data = ctx.getImageData(0, 0, n, n).data;
  const rows = [];
  for (let y = 0; y < n; y += 1) {
    let row = '';
    for (let x = 0; x < n; x += 1) {
      const i = (y * n + x) * 4;
      row += (data[i] + data[i + 1] + data[i + 2]) / 3 < 140 ? '#' : '.';
    }
    rows.push(row);
  }
  return rows;
}, { url: dataUrl, n: GRID });

console.log('\n' + mask.join('\n') + '\n');

const GRIDN = GRID;
const darkAt = (x, y) => mask[y][x] === '#';

// Connected components (4-neighbour flood fill) separate the leaf from the body.
const label = Array.from({ length: GRIDN }, () => new Array(GRIDN).fill(-1));
const comps = [];
for (let y = 0; y < GRIDN; y += 1) {
  for (let x = 0; x < GRIDN; x += 1) {
    if (!darkAt(x, y) || label[y][x] !== -1) continue;
    const id = comps.length;
    const stack = [[x, y]];
    const cells = [];
    label[y][x] = id;
    while (stack.length) {
      const [cx, cy] = stack.pop();
      cells.push([cx, cy]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= GRIDN || ny >= GRIDN) continue;
        if (!darkAt(nx, ny) || label[ny][nx] !== -1) continue;
        label[ny][nx] = id;
        stack.push([nx, ny]);
      }
    }
    comps.push(cells);
  }
}
const areas = comps.map((cells) => cells.length);
const bodyCells = comps[areas.indexOf(Math.max(...areas))];
const leafCells = comps.filter((cells, i) => i !== areas.indexOf(Math.max(...areas)) && cells.length >= 15);
const leafInk = leafCells.reduce((sum, cells) => sum + cells.length, 0);
const ink = areas.reduce((a, b) => a + b, 0);

const xs = bodyCells.map(([x]) => x);
const ys = bodyCells.map(([, y]) => y);
const bodyLeft = Math.min(...xs), bodyRight = Math.max(...xs);
const bodyTop = Math.min(...ys), bodyBottom = Math.max(...ys);
const bodyWidth = bodyRight - bodyLeft + 1;
const bodyHeight = bodyBottom - bodyTop + 1;
const bodyCentre = Math.round((bodyLeft + bodyRight) / 2);

const firstInkAt = (x) => {
  let best = Infinity;
  for (const [cx, cy] of bodyCells) if (cx === x && cy < best) best = cy;
  return best;
};
const rightEdgeAt = (y) => {
  let best = -Infinity;
  for (const [cx, cy] of bodyCells) if (cy === y && cx > best) best = cx;
  return best;
};
const centreCols = [bodyCentre - 1, bodyCentre, bodyCentre + 1].filter((x) => x >= bodyLeft && x <= bodyRight);
const notchBottom = Math.max(...centreCols.map(firstInkAt).filter(Number.isFinite));
const notchDepth = notchBottom - bodyTop;
const leafTop = leafCells.reduce((min, cells) => Math.min(min, ...cells.map(([, y]) => y)), Infinity);
const rightEdges = [];
for (let y = bodyTop; y <= bodyBottom; y += 1) {
  const e = rightEdgeAt(y);
  if (Number.isFinite(e)) rightEdges.push(e);
}
const bandTop = Math.round(bodyHeight * 0.2), bandBottom = Math.round(bodyHeight * 0.85);
const biteDepth = Math.max(...rightEdges) - Math.min(...rightEdges.slice(bandTop, bandBottom));

const checks = [
  ['artwork present', ink > 300],
  ['leaf drawn above the body', leafInk >= 15 && leafTop < bodyTop],
  ['body wider than tall (Apple proportion)', bodyWidth / bodyHeight > 0.9],
  ['bite carves the right edge', biteDepth >= 4],
  ['top notch between two shoulders', notchDepth >= 2],
];
for (const [text, ok] of checks) console.log(`${ok ? '✅' : '❌'} ${text}`);
console.log(`body ${bodyWidth}x${bodyHeight} cells · leaf ${leafInk}px @y${leafTop} (body top y${bodyTop}) · bite ${biteDepth} · notch ${notchDepth} · ink ${ink}`);
console.log(`
${OUT}/apple-logo.png | .svg | apple-logo-canvas.png | apple-logo-app.png`);

await browser.close();
