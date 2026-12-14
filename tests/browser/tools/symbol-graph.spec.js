import { test, expect } from '@playwright/test';
import { open, click, drag, editor, nodes, useTool } from '../helpers.js';

const reload = (page) => editor(page, 'return Boolean(model.validateDocument(JSON.parse(JSON.stringify(store.doc.peek()))));');
const instances = async (page) => (await nodes(page))[0].children;
const centres = (page) => editor(page, `return store.doc.peek().layers[0].shapes[0].children.map((s) => { const b = model.shapeBounds(s); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width }; });`);

async function spray(page) {
  await useTool(page, 'symbolSprayer');
  await drag(page, [150, 200], [350, 200]);
}

test.beforeEach(async ({ page }) => { await open(page); });

test('symbolSprayer makes one set of instances and Alt removes them', async ({ page }) => {
  await spray(page);
  expect(await nodes(page)).toHaveLength(1);
  const before = (await instances(page)).length;
  expect(before).toBeGreaterThan(3);
  await page.keyboard.down('Alt');
  await click(page, 150, 200);
  await page.keyboard.up('Alt');
  expect((await instances(page)).length).toBeLessThan(before);
  expect(await reload(page)).toBe(true);
});

const changes = {
  symbolShifter: async (page, a, b) => expect(b.some((p, i) => p.y > a[i].y + 5)).toBe(true),
  symbolScruncher: async (page, a, b) => expect(b).not.toEqual(a),
  symbolSizer: async (page, a, b) => expect(b.some((p, i) => p.w > a[i].w + 1)).toBe(true),
  symbolSpinner: async (page, a, b) => expect(b.some((p, i) => Math.abs(p.w - a[i].w) > 0.5)).toBe(true),
  symbolStainer: async (page) => expect((await instances(page)).some((s) => s.children[0].style.fill !== '#4f8ef7')).toBe(true),
  symbolScreener: async (page) => expect((await instances(page)).some((s) => s.children[0].style.opacity < 1)).toBe(true),
  symbolStyler: async (page) => expect((await instances(page)).some((s) => s.children[0].style.fill !== '#4f8ef7')).toBe(true),
};

for (const [tool, check] of Object.entries(changes)) {
  test(`${tool} changes the instances under the brush`, async ({ page }) => {
    await spray(page);
    const before = await centres(page);
    if (tool === 'symbolStainer' || tool === 'symbolStyler') await editor(page, "store.clearSelection(); store.setCurrentStyle({ fill: '#ff0000' });");
    await useTool(page, tool);
    await drag(page, [250, 180], [270, 240]);
    await check(page, before, await centres(page));
    expect(await reload(page)).toBe(true);
  });
}

const GRAPHS = ['columnGraph', 'stackedColumnGraph', 'barGraph', 'stackedBarGraph', 'lineGraph', 'areaGraph', 'scatterGraph', 'pieGraph', 'radarGraph'];
for (const tool of GRAPHS) {
  test(`${tool} draws a graph from the entered data and edits it on click`, async ({ page }) => {
    let next = null;
    page.on('dialog', (dialog) => dialog.accept(next ?? dialog.defaultValue()));
    await useTool(page, tool);
    await drag(page, [150, 150], [550, 400]);
    const [graph] = await nodes(page);
    expect(graph.graph.type).toBe(tool.replace('Graph', ''));
    expect(graph.children.length).toBeGreaterThan(3);
    expect(await reload(page)).toBe(true);
    next = tool === 'scatterGraph' ? '1:1, 2:9' : '5, 10';
    const target = await editor(page, `const s = store.doc.peek().layers[0].shapes[0].children.findLast((c) => c.kind !== 'text'); const g = s.geometry; const p = g.points?.[0] ?? (s.kind === 'ellipse' ? { x: g.cx, y: g.cy } : { x: g.x + g.width / 2, y: g.y + g.height / 2 }); return p;`);
    await click(page, target.x, target.y);
    const after = await nodes(page);
    expect(after).toHaveLength(1);
    expect(after[0].graph.data).toBe(next);
  });
}
