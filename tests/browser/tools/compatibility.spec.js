import { test, expect } from '@playwright/test';
import { open, editor, select } from '../helpers.js';

/** The older panel, handle and menu commands must also work on the new kinds of artwork. */
const KINDS = {
  text: "model.createText({x:200,y:200}, {content:'Hello'})",
  areaText: "Object.assign(model.createText({x:200,y:200}, {content:'Hello there'}), {}, {})",
  mesh: "{ id: 'mesh-t', kind: 'mesh', name: 'Mesh', visible: true, style: { fill: null, stroke: null, strokeWidth: 1, opacity: 1 }, geometry: { rows: 1, cols: 1, colors: ['#ff0000','#00ff00','#0000ff','#ffffff'], points: [{x:200,y:200},{x:300,y:200},{x:200,y:260},{x:300,y:260}], clip: [{x:200,y:200},{x:300,y:200},{x:300,y:260},{x:200,y:260}] } }",
  profiled: "(() => { const s = model.createPath([{x:200,y:200},{x:300,y:260}]); s.geometry.widths = [{t:0.5,width:20}]; return s; })()",
  symbolSet: "{ id: 'set-t', kind: 'group', name: 'Symbol set', visible: true, locked: false, symbolSet: true, children: [model.createRect(200,200,100,60), model.createText({x:200,y:300}, {content:'x'})] }",
};

const COMMANDS = {
  rotate: 'store.rotateSelectedBy(30)',
  absoluteRotation: 'store.setSelectedRotation(45)',
  reflect: "store.reflectSelected('horizontal')",
  shear: 'store.setSelectedShear(15)',
  resize: 'store.setSelectionBounds({ x: 100, y: 100, width: 300, height: 200 })',
  nudge: 'store.nudgeSelected(10, 5)',
  duplicate: 'store.duplicateSelected()',
  copyPaste: 'store.copySelected(); store.pasteClipboard()',
  swap: 'store.swapSelectedFillStroke()',
  again: 'store.rotateSelectedBy(10); store.transformAgain()',
  each: 'store.transformEach({ scale: 1.2, rotate: 10 })',
  erase: 'store.eraseAlong([{x:250,y:100},{x:250,y:400}], 5)',
  pathfinder: "store.pathfinderOp('unite')",
  smooth: 'store.smoothSelectedPaths()',
  outline: 'store.outlineSelectedStroke()',
  offset: 'store.offsetSelectedPathBy(5)',
  join: 'store.joinSelectedPaths()',
};

for (const [kind, expression] of Object.entries(KINDS)) {
  test(`panel commands work on ${kind}`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await open(page);
    for (const [name, command] of Object.entries(COMMANDS)) {
      const problem = await editor(page, `
        const shape = ${expression};
        if (arg.kind === 'areaText') shape.geometry.flow = { type: 'area', width: 150, height: 100 };
        store.newDocument(); store.addShape(shape); store.select([shape.id]);
        try {
          const before = JSON.stringify(store.doc.peek().layers[0].shapes);
          ${command};
          window.dispatchEvent(new Event('resize'));
          model.validateDocument(JSON.parse(JSON.stringify(store.doc.peek())));
          const after = JSON.stringify(store.doc.peek().layers[0].shapes);
          const moves = ['rotate', 'absoluteRotation', 'reflect', 'shear', 'resize', 'nudge', 'duplicate', 'copyPaste', 'each'];
          if (moves.includes(arg.name) && before === after) return 'did nothing';
          return /null|NaN/.test(after.replace(/"(fill|stroke|fillGradient)":null/g, '')) ? 'bad numbers' : null;
        } catch (error) { return error.message; }`, { kind, name });
      expect.soft(problem, `${name} on ${kind}`).toBeNull();
    }
    await select(page, []);
    expect(errors).toEqual([]);
  });
}

test('every catalog shortcut selects its tool', async ({ page }) => {
  await open(page);
  const tools = await page.evaluate(async () => (await import('/src/engine/toolCatalog.js')).toolFamilies.flatMap((f) => f.tools).filter((t) => t.shortcut));
  const wrong = [];
  for (const tool of tools) {
    await editor(page, "store.setActiveTool('hand');");
    const key = tool.shortcut === 'Shift+~' ? 'Shift+Backquote' : tool.shortcut === 'H' ? null : tool.shortcut.replace(/\+([A-Z])$/, '+$1').replace(/^([A-Z])$/, (c) => c.toLowerCase());
    if (!key) continue;
    await page.keyboard.press(key);
    const active = await editor(page, 'return store.activeTool.peek();');
    if (active !== tool.id) wrong.push(`${tool.shortcut} -> ${active}, wanted ${tool.id}`);
  }
  expect(wrong).toEqual([]);
});

test('the longest flyout can reach its last tool', async ({ page }) => {
  await open(page);
  await page.locator('.tool-family[data-family="symbols"] .tool-flyout-trigger').click();
  await page.screenshot({ path: 'test-results/flyout.png' });
  await page.locator('[data-flyout-item="symbolStyler"]').click();
  expect(await editor(page, 'return store.activeTool.peek();')).toBe('symbolStyler');
});
