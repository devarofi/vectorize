/** Shared helpers for driving the editor in the browser tests. */

export async function open(page) {
  await page.goto('/editor');
  await page.locator('#editor-canvas g.scene').waitFor({ state: 'attached' });
}

export async function at(page, x, y) {
  return page.evaluate(([px, py]) => {
    const scene = document.querySelector('#editor-canvas g.scene');
    const point = new DOMPoint(px, py).matrixTransform(scene.getScreenCTM());
    return [point.x, point.y];
  }, [x, y]);
}

/** Run code against the live store and document modules. */
export async function editor(page, body, arg) {
  return page.evaluate(async ([source, value]) => {
    const store = await import('/src/store/editorStore.js');
    const model = await import('/src/core/document.js');
    return new (Object.getPrototypeOf(async () => {}).constructor)('store', 'model', 'arg', source)(store, model, value);
  }, [body, arg]);
}

export const shapes = (page) => editor(page, 'return model.allShapes(store.doc.peek());');
export const nodes = (page) => editor(page, 'return store.doc.peek().layers.flatMap((layer) => layer.shapes);');
export const useTool = (page, id) => editor(page, 'store.setActiveTool(arg); window.dispatchEvent(new Event("resize"));', id);

/** Add a shape built by `expression` (with `model` in scope) and leave it unselected. */
export async function add(page, expression, { select = false } = {}) {
  return editor(page, `const shape = ${expression}; store.addShape(shape); ${select ? '' : 'store.clearSelection();'}
    window.dispatchEvent(new Event('resize')); return shape.id;`);
}

export const select = (page, ids) => editor(page, 'store.select(arg); window.dispatchEvent(new Event("resize"));', ids);

export async function click(page, x, y, modifiers = []) {
  for (const key of modifiers) await page.keyboard.down(key);
  await page.mouse.click(...await at(page, x, y));
  for (const key of modifiers) await page.keyboard.up(key);
}

export async function drag(page, from, ...path) {
  await page.mouse.move(...await at(page, ...from));
  await page.mouse.down();
  for (const point of path) await page.mouse.move(...await at(page, ...point), { steps: 6 });
  await page.mouse.up();
}
