import test from 'node:test';
import assert from 'node:assert/strict';

import { InteractionController } from '../../src/engine/interactions.js';
import { worldToScreen } from '../../src/core/viewport.js';
import { rotationHandleAnchor } from '../../src/core/hitTest.js';
import { shapeBounds } from '../../src/core/document.js';
import { createEditorTestContext } from '../helpers/editorTestContext.js';
import { rect, path as fixturePath } from '../helpers/shapeFactory.js';

class FakeEventTarget {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, callback) {
    const list = this.listeners.get(type) || [];
    list.push(callback);
    this.listeners.set(type, list);
  }
  removeEventListener(type, callback) {
    this.listeners.set(type, (this.listeners.get(type) || []).filter((item) => item !== callback));
  }
  dispatch(type, values = {}) {
    const event = {
      type,
      button: 0,
      detail: 1,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      code: '',
      key: '',
      deltaY: 0,
      target: null,
      preventDefault() { this.defaultPrevented = true; },
      ...values,
    };
    for (const callback of this.listeners.get(type) || []) callback(event);
    return event;
  }
}

function createHarness(t) {
  const context = createEditorTestContext();
  const previousWindow = globalThis.window;
  const win = new FakeEventTarget();
  const svg = new FakeEventTarget();
  svg.style = {};
  svg.getBoundingClientRect = () => ({ left: 10, top: 20, width: 800, height: 600 });

  const calls = [];
  const renderer = Object.fromEntries([
    'render', 'showGhost', 'showLineGhost', 'hideGhost',
    'showMarquee', 'hideMarquee', 'showPenPreview', 'hidePenPreview',
  ].map((name) => [name, (...args) => calls.push({ name, args })]));

  globalThis.window = win;
  const frames = [];
  const controller = new InteractionController({
    svg,
    renderer,
    requestFrame: (callback) => frames.push(callback),
  });

  t.after(() => {
    controller.dispose();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });

  const client = (world) => {
    const screen = worldToScreen(context.store.viewport.peek(), world);
    return { clientX: screen.x + 10, clientY: screen.y + 20 };
  };
  const down = (world, values = {}) => svg.dispatch('pointerdown', { ...client(world), ...values });
  const move = (world, values = {}) => win.dispatch('pointermove', { ...client(world), ...values });
  const up = (world, values = {}) => win.dispatch('pointerup', { ...client(world), ...values });
  const key = (type, values = {}) => win.dispatch(type, values);
  const useTool = (tool) => { context.store.activeTool.value = tool; };
  const shapes = () => context.document.layers.flatMap((layer) => layer.shapes);

  return { context, win, svg, calls, frames, down, move, up, key, useTool, shapes };
}

test('toolbar: rectangle drag creates normalized geometry and shows a ghost preview', (t) => {
  const h = createHarness(t);
  h.useTool('rect');
  h.down({ x: 220, y: 190 });
  h.move({ x: 100, y: 80 });
  assert.ok(h.calls.some((call) => call.name === 'showGhost' && call.args[1] === 'rect'));
  h.up({ x: 100, y: 80 });
  const shape = h.shapes()[0];
  assert.equal(shape.kind, 'rect');
  assert.deepEqual(shape.geometry, { x: 100, y: 80, width: 120, height: 110 });
  assert.ok(h.calls.some((call) => call.name === 'hideGhost'));
});

test('toolbar: rounded rectangle stores a proportional corner radius', (t) => {
  const h = createHarness(t);
  h.useTool('roundRect');
  h.down({ x: 100, y: 100 });
  h.move({ x: 200, y: 160 });
  h.up({ x: 200, y: 160 });
  const shape = h.shapes()[0];
  assert.equal(shape.name, 'Rounded Rectangle');
  assert.ok(Math.abs(shape.geometry.rx - 7.2) < 1e-9);
  assert.ok(Math.abs(shape.geometry.ry - 7.2) < 1e-9);
});

test('toolbar: ellipse drag creates the expected center and radii', (t) => {
  const h = createHarness(t);
  h.useTool('ellipse');
  h.down({ x: 100, y: 120 });
  h.move({ x: 220, y: 200 });
  h.up({ x: 220, y: 200 });
  assert.deepEqual(h.shapes()[0].geometry, { cx: 160, cy: 160, rx: 60, ry: 40, rotation: 0 });
});

test('toolbar: line uses a line-specific ghost and creates a line segment', (t) => {
  const h = createHarness(t);
  h.useTool('line');
  h.down({ x: 100, y: 100 });
  h.move({ x: 180, y: 150 });
  assert.ok(h.calls.some((call) => call.name === 'showLineGhost'));
  h.up({ x: 180, y: 150 });
  assert.equal(h.shapes()[0].kind, 'line');
  assert.deepEqual(h.shapes()[0].geometry.points, [{ x: 100, y: 100 }, { x: 180, y: 150 }]);
});

test('toolbar: polygon and star create closed paths with expected vertex counts', async (t) => {
  await t.test('polygon has six vertices', (st) => {
    const h = createHarness(st);
    h.useTool('polygon');
    h.down({ x: 100, y: 100 });
    h.move({ x: 200, y: 180 });
    h.up({ x: 200, y: 180 });
    assert.equal(h.shapes()[0].kind, 'path');
    assert.equal(h.shapes()[0].geometry.closed, true);
    assert.equal(h.shapes()[0].geometry.points.length, 6);
    // Drawn from the centre: every vertex sits one drag length away from it.
    const radius = Math.hypot(100, 80);
    for (const p of h.shapes()[0].geometry.points) assert.ok(Math.abs(Math.hypot(p.x - 100, p.y - 100) - radius) < 0.01);
  });
  await t.test('star has ten alternating vertices', (st) => {
    const h = createHarness(st);
    h.useTool('star');
    h.down({ x: 100, y: 100 });
    h.move({ x: 200, y: 180 });
    h.up({ x: 200, y: 180 });
    const shape = h.shapes()[0];
    assert.equal(shape.name, 'Star');
    assert.equal(shape.geometry.closed, true);
    assert.equal(shape.geometry.points.length, 10);
    assert.equal(shape.style.fill, '#4f8ef7');
  });
});

test('toolbar: arc and spiral generate sampled open paths', async (t) => {
  await t.test('arc is a quarter ellipse between the drag points', (st) => {
    const h = createHarness(st);
    h.useTool('arc');
    h.down({ x: 100, y: 100 });
    h.move({ x: 200, y: 160 });
    h.up({ x: 200, y: 160 });
    const shape = h.shapes()[0];
    assert.equal(shape.name, 'Arc');
    assert.equal(shape.geometry.closed, false);
    assert.equal(shape.geometry.points.length, 2);
    assert.ok(shape.geometry.points[0].outHandle && shape.geometry.points[1].inHandle);
  });
  await t.test('spiral is a 97-point open path', (st) => {
    const h = createHarness(st);
    h.useTool('spiral');
    h.down({ x: 100, y: 100 });
    h.move({ x: 200, y: 160 });
    h.up({ x: 200, y: 160 });
    const shape = h.shapes()[0];
    assert.equal(shape.name, 'Spiral');
    assert.equal(shape.geometry.closed, false);
    assert.equal(shape.geometry.points.length, 97);
  });
});

test('toolbar: rectangular grid creates five rows and five columns as line objects', (t) => {
  const h = createHarness(t);
  h.useTool('rectGrid');
  h.down({ x: 100, y: 100 });
  h.move({ x: 200, y: 180 });
  h.up({ x: 200, y: 180 });
  assert.equal(h.shapes().length, 1);
  assert.equal(h.shapes()[0].kind, 'group');
  const lines = h.shapes()[0].children;
  assert.equal(lines.length, 10);
  assert.ok(lines.every((shape) => shape.kind === 'line' && shape.style.fill === null));
});

test('toolbar: polar grid creates four rings and twelve radial lines', (t) => {
  const h = createHarness(t);
  h.useTool('polarGrid');
  h.down({ x: 100, y: 100 });
  h.move({ x: 200, y: 180 });
  h.up({ x: 200, y: 180 });
  assert.equal(h.shapes().length, 1);
  const parts = h.shapes()[0].children;
  assert.equal(parts.filter((shape) => shape.kind === 'ellipse').length, 4);
  assert.equal(parts.filter((shape) => shape.kind === 'line').length, 12);
});

test('toolbar: pencil and brush create freehand paths with distinct stroke widths', async (t) => {
  await t.test('pencil records sampled pointer points', (st) => {
    const h = createHarness(st);
    h.useTool('pencil');
    h.down({ x: 100, y: 100 });
    h.move({ x: 120, y: 120 });
    h.move({ x: 145, y: 130 });
    h.up({ x: 145, y: 130 });
    const shape = h.shapes()[0];
    assert.equal(shape.name, 'Pencil path');
    assert.equal(shape.kind, 'path');
    assert.equal(shape.style.strokeWidth, 2);
    assert.equal(shape.geometry.points.length, 3);
  });
  await t.test('brush creates a thicker freehand stroke', (st) => {
    const h = createHarness(st);
    h.useTool('brush');
    h.down({ x: 100, y: 100 });
    h.move({ x: 120, y: 120 });
    h.up({ x: 120, y: 120 });
    assert.equal(h.shapes()[0].name, 'Brush stroke');
    assert.equal(h.shapes()[0].style.strokeWidth, 5);
  });
});

test('toolbar: pen commits on Enter and Escape cancels without creating artwork', async (t) => {
  await t.test('Enter commits a two-point path', (st) => {
    const h = createHarness(st);
    h.useTool('pen');
    h.down({ x: 100, y: 100 });
    h.down({ x: 160, y: 140 });
    const preview = h.calls.find((call) => call.name === 'showPenPreview');
    assert.equal(preview.args[2].showAnchors, true);
    assert.equal(preview.args[2].showCursor, true);
    h.key('keydown', { key: 'Enter' });
    assert.equal(h.shapes().length, 1);
    assert.deepEqual(h.shapes()[0].geometry.points, [{ x: 100, y: 100 }, { x: 160, y: 140 }]);
    assert.equal(h.shapes()[0].geometry.closed, false);
  });
  await t.test('Escape discards unfinished pen points', (st) => {
    const h = createHarness(st);
    h.useTool('pen');
    h.down({ x: 100, y: 100 });
    h.down({ x: 160, y: 140 });
    h.key('keydown', { key: 'Escape' });
    assert.equal(h.shapes().length, 0);
    assert.ok(h.calls.some((call) => call.name === 'hidePenPreview'));
  });
});

test('toolbar: pen closes a path for real when the first anchor is clicked again', (t) => {
  const h = createHarness(t);
  h.useTool('pen');
  h.down({ x: 100, y: 100 });
  h.down({ x: 160, y: 140 });
  h.down({ x: 140, y: 200 });
  h.down({ x: 100, y: 100 }); // click the first anchor → closes the polygon
  h.up({ x: 100, y: 100 });
  assert.equal(h.shapes().length, 1);
  assert.equal(h.shapes()[0].geometry.closed, true, 'closed flag set (Boolean-ready polygon)');
  assert.equal(h.shapes()[0].geometry.points.length, 3, 'no duplicated closing vertex');
  assert.deepEqual(h.shapes()[0].geometry.points[0], { x: 100, y: 100 });
});

test('toolbar: lasso selects objects whose centers fall inside the freeform polygon', (t) => {
  const h = createHarness(t);
  const inside = rect({ id: 'lasso-inside', x: 120, y: 120, width: 20, height: 20 });
  const outside = rect({ id: 'lasso-outside', x: 250, y: 250, width: 20, height: 20 });
  h.context.addShapes([inside, outside]);
  h.useTool('lasso');
  h.down({ x: 90, y: 90 });
  h.move({ x: 190, y: 90 });
  const preview = h.calls.find((call) => call.name === 'showPenPreview');
  assert.equal(preview.args[2].showAnchors, false);
  assert.equal(preview.args[2].showCursor, false);
  h.move({ x: 190, y: 190 });
  h.move({ x: 90, y: 190 });
  h.up({ x: 90, y: 90 });
  assert.deepEqual(h.context.selection, [inside.id]);
});

test('toolbar: magic wand selects all objects with matching appearance', (t) => {
  const h = createHarness(t);
  const style = { fill: '#ff0000', stroke: '#111111', strokeWidth: 3, opacity: 0.8 };
  const first = rect({ id: 'wand-first', x: 100, y: 100, width: 40, height: 40, style });
  const second = rect({ id: 'wand-second', x: 180, y: 100, width: 40, height: 40, style });
  const different = rect({ id: 'wand-different', x: 260, y: 100, width: 40, height: 40 });
  h.context.addShapes([first, second, different]);
  h.useTool('magicWand');
  h.down({ x: 120, y: 120 });
  assert.deepEqual(h.context.selection, [first.id, second.id]);
});

test('toolbar: eyedropper applies sampled appearance to the current selection', (t) => {
  const h = createHarness(t);
  const source = rect({ id: 'drop-source', x: 100, y: 100, width: 40, height: 40, style: { fill: '#00aa88', stroke: '#123456', strokeWidth: 6, opacity: 0.5 } });
  const target = rect({ id: 'drop-target', x: 200, y: 100, width: 40, height: 40 });
  h.context.addShapes([source, target]);
  h.context.select(target.id);
  h.useTool('eyedropper');
  h.down({ x: 120, y: 120 });
  const updated = h.shapes().find((shape) => shape.id === target.id);
  assert.equal(updated.style.fill, '#00aa88');
  assert.equal(updated.style.stroke, '#123456');
  assert.equal(updated.style.strokeWidth, 6);
  assert.equal(updated.style.opacity, 0.5);
});

test('toolbar: eraser removes only the area it passes over', (t) => {
  const h = createHarness(t);
  const lower = rect({ id: 'erase-lower', x: 100, y: 100, width: 60, height: 60 });
  const upper = rect({ id: 'erase-upper', x: 100, y: 100, width: 60, height: 60 });
  h.context.addShapes([lower, upper]);
  h.useTool('eraser');
  h.context.select(upper.id);
  h.down({ x: 90, y: 130 });
  h.move({ x: 170, y: 130 });
  h.up({ x: 170, y: 130 });
  assert.equal(h.shapes()[0].id, lower.id, 'unselected artwork is untouched');
  assert.equal(h.shapes().length, 3, 'the selected rectangle is cut in two');
  assert.ok(h.shapes().slice(1).every((shape) => shapeBounds(shape).height < 25));
});

test('toolbar: smooth applies one history-tracked pass to a selected path', (t) => {
  const h = createHarness(t);
  const shape = fixturePath({ id: 'smooth-path', points: [{ x: 100, y: 100 }, { x: 140, y: 160 }, { x: 180, y: 100 }] });
  h.context.addShape(shape);
  h.context.select(shape.id);
  h.useTool('smooth');
  h.down({ x: 120, y: 130 });
  h.up({ x: 120, y: 130 });
  const smoothed = h.shapes()[0].geometry.points;
  assert.equal(smoothed.length, 3);
  assert.ok(smoothed[1].inHandle && smoothed[1].outHandle);
  h.context.undo();
  assert.equal(h.shapes()[0].geometry.points.length, 3);
});

test('toolbar: hand tool and Space-drag pan the viewport without changing artwork', async (t) => {
  await t.test('hand tool pans', (st) => {
    const h = createHarness(st);
    const before = h.context.snapshot();
    const viewportBefore = { ...h.context.store.viewport.peek() };
    const start = worldToScreen(viewportBefore, { x: 100, y: 100 });
    h.useTool('hand');
    h.svg.dispatch('pointerdown', { clientX: start.x + 10, clientY: start.y + 20 });
    h.win.dispatch('pointermove', { clientX: start.x + 40, clientY: start.y + 65 });
    h.win.dispatch('pointerup', { clientX: start.x + 40, clientY: start.y + 65 });
    assert.equal(h.context.store.viewport.peek().x, viewportBefore.x + 30);
    assert.equal(h.context.store.viewport.peek().y, viewportBefore.y + 45);
    assert.deepEqual(h.context.snapshot(), before);
  });
  await t.test('Space temporarily enables pan while Select is active', (st) => {
    const h = createHarness(st);
    const viewportBefore = { ...h.context.store.viewport.peek() };
    const start = worldToScreen(viewportBefore, { x: 100, y: 100 });
    h.key('keydown', { code: 'Space' });
    h.svg.dispatch('pointerdown', { clientX: start.x + 10, clientY: start.y + 20 });
    h.win.dispatch('pointermove', { clientX: start.x + 25, clientY: start.y + 45 });
    h.win.dispatch('pointerup', { clientX: start.x + 25, clientY: start.y + 45 });
    h.key('keyup', { code: 'Space' });
    assert.equal(h.context.store.viewport.peek().x, viewportBefore.x + 15);
    assert.equal(h.context.store.viewport.peek().y, viewportBefore.y + 25);
  });
});

test('toolbar: zoom tool and wheel zoom update scale around the pointer', async (t) => {
  await t.test('zoom click increases scale', (st) => {
    const h = createHarness(st);
    const before = h.context.store.viewport.peek().scale;
    h.useTool('zoom');
    h.down({ x: 300, y: 220 });
    h.up({ x: 300, y: 220 });
    assert.equal(h.context.store.viewport.peek().scale, before * 1.25);
  });
  await t.test('wheel zoom prevents page scrolling and changes scale', (st) => {
    const h = createHarness(st);
    const before = h.context.store.viewport.peek().scale;
    const event = h.svg.dispatch('wheel', { ...(() => {
      const p = worldToScreen(h.context.store.viewport.peek(), { x: 300, y: 220 });
      return { clientX: p.x + 10, clientY: p.y + 20 };
    })(), deltaY: -100, ctrlKey: true });
    assert.equal(event.defaultPrevented, true);
    assert.ok(h.context.store.viewport.peek().scale > before);
  });
});

test('toolbar: marquee selection and object move are committed through pointer gestures', async (t) => {
  await t.test('marquee selects intersecting shapes', (st) => {
    const h = createHarness(st);
    const selected = rect({ id: 'marquee-target', x: 120, y: 120, width: 30, height: 30 });
    const ignored = rect({ id: 'marquee-ignored', x: 300, y: 300, width: 30, height: 30 });
    h.context.addShapes([selected, ignored]);
    h.down({ x: 90, y: 90 });
    h.move({ x: 180, y: 180 });
    h.up({ x: 180, y: 180 });
    assert.deepEqual(h.context.selection, [selected.id]);
  });
  await t.test('move gesture changes geometry once and can be undone', (st) => {
    const h = createHarness(st);
    const shape = rect({ id: 'move-target', x: 100, y: 100, width: 40, height: 40 });
    h.context.addShape(shape);
    h.down({ x: 120, y: 120 });
    h.move({ x: 150, y: 145 });
    h.up({ x: 150, y: 145 });
    assert.ok(Math.abs(h.shapes()[0].geometry.x - 130) < 1e-9);
    assert.ok(Math.abs(h.shapes()[0].geometry.y - 125) < 1e-9);
    h.context.undo();
    assert.equal(h.shapes()[0].geometry.x, 100);
    assert.equal(h.shapes()[0].geometry.y, 100);
  });
});

test('toolbar: pointer cancellation discards an unfinished move gesture', (t) => {
  const h = createHarness(t);
  const shape = rect({ id: 'cancel-move', x: 100, y: 100, width: 40, height: 40 });
  h.context.addShape(shape);
  h.down({ x: 120, y: 120 });
  h.move({ x: 150, y: 150 });
  h.win.dispatch('pointercancel');
  assert.equal(h.shapes()[0].geometry.x, 100);
  assert.equal(h.shapes()[0].geometry.y, 100);
  assert.equal(h.context.store.isGesturing.peek(), false);
});

test('toolbar: Escape cancels an active transform and clears transient feedback', (t) => {
  const h = createHarness(t);
  const shape = rect({ id: 'escape-cancel-transform', x: 100, y: 100, width: 40, height: 40 });
  h.context.addShape(shape);
  h.down({ x: 120, y: 120 });
  h.move({ x: 150, y: 150 });
  assert.equal(h.context.store.isGesturing.peek(), true);
  h.key('keydown', { key: 'Escape' });
  assert.equal(h.shapes()[0].geometry.x, 100);
  assert.equal(h.shapes()[0].geometry.y, 100);
  assert.equal(h.context.store.isGesturing.peek(), false);
  assert.equal(h.context.selection.length, 0);
  assert.ok(h.calls.some((call) => call.name === 'hideGhost'));
  assert.ok(h.calls.some((call) => call.name === 'hideMarquee'));
  assert.ok(h.calls.some((call) => call.name === 'hidePenPreview'));
});

test('toolbar: keyboard shortcuts select supported tools and ignore typing targets', (t) => {
  const h = createHarness(t);
  h.key('keydown', { key: 'm' });
  assert.equal(h.context.store.activeTool.peek(), 'rect');
  h.key('keydown', { key: 'e', shiftKey: true });
  assert.equal(h.context.store.activeTool.peek(), 'eraser');
  h.key('keydown', { key: 'v', target: { tagName: 'INPUT' } });
  assert.equal(h.context.store.activeTool.peek(), 'eraser');
});


test('toolbar: selection resize commits aggregate bounds and supports undo', (t) => {
  const h = createHarness(t);
  const shape = rect({ id: 'resize-target', x: 100, y: 100, width: 40, height: 40 });
  h.context.addShape(shape);
  h.context.select(shape.id);
  h.down({ x: 140, y: 140 });
  h.move({ x: 160, y: 170 });
  assert.ok(h.context.store.resizePreview.peek());
  h.up({ x: 160, y: 170 });
  assert.ok(Math.abs(h.shapes()[0].geometry.width - 60) < 1e-9);
  assert.ok(Math.abs(h.shapes()[0].geometry.height - 70) < 1e-9);
  assert.equal(h.context.store.resizePreview.peek(), null);
  h.context.undo();
  assert.equal(h.shapes()[0].geometry.width, 40);
  assert.equal(h.shapes()[0].geometry.height, 40);
});

test('toolbar: accidental micro-drags and cancelled creation do not add shapes', async (t) => {
  await t.test('micro-drag below the minimum size is ignored', (st) => {
    const h = createHarness(st);
    h.useTool('rect');
    h.down({ x: 100, y: 100 });
    h.move({ x: 101, y: 101 });
    h.up({ x: 101, y: 101 });
    assert.equal(h.shapes().length, 0);
  });
  await t.test('pointer cancellation hides preview and discards creation', (st) => {
    const h = createHarness(st);
    h.useTool('ellipse');
    h.down({ x: 100, y: 100 });
    h.move({ x: 180, y: 160 });
    h.win.dispatch('pointercancel');
    assert.equal(h.shapes().length, 0);
    assert.ok(h.calls.some((call) => call.name === 'hideGhost'));
  });
});

test('toolbar: Shift-click toggles an object in the current selection', (t) => {
  const h = createHarness(t);
  const first = rect({ id: 'toggle-first', x: 100, y: 100, width: 40, height: 40 });
  const second = rect({ id: 'toggle-second', x: 180, y: 100, width: 40, height: 40 });
  h.context.addShapes([first, second]);
  h.context.clearSelection();
  h.down({ x: 120, y: 120 });
  h.up({ x: 120, y: 120 });
  assert.deepEqual(h.context.selection, [first.id]);
  h.down({ x: 200, y: 120 }, { shiftKey: true });
  h.up({ x: 200, y: 120 }, { shiftKey: true });
  assert.deepEqual(h.context.selection, [first.id, second.id]);
  h.down({ x: 200, y: 120 }, { shiftKey: true });
  h.up({ x: 200, y: 120 }, { shiftKey: true });
  assert.deepEqual(h.context.selection, [first.id]);
});


test('selection: rotation handle previews a snapped group rotation and commits one undoable change', (t) => {
  const h = createHarness(t);
  const shape = rect({ id: 'rotate-handle-target', x: 100, y: 100, width: 80, height: 40 });
  h.context.addShapes([shape]);
  const viewport = h.context.store.viewport.peek();
  const box = { x: 100, y: 100, width: 80, height: 40 };
  const center = { x: 140, y: 120 };
  const handle = rotationHandleAnchor(box, viewport.scale);

  h.down(handle);
  h.move({ x: center.x + 50, y: center.y }, { shiftKey: true });
  assert.equal(h.context.store.rotationPreview.peek().angle, 90);
  assert.equal(h.shapes()[0].kind, 'rect', 'preview must not mutate document geometry');

  h.up({ x: center.x + 50, y: center.y }, { shiftKey: true });
  const rotated = h.shapes()[0];
  assert.equal(rotated.kind, 'path');
  assert.equal(rotated.rotation, 90);
  const rotatedBounds = shapeBounds(rotated);
  assert.ok(Math.abs(rotatedBounds.x - 120) < 1e-8);
  assert.ok(Math.abs(rotatedBounds.y - 80) < 1e-8);
  assert.ok(Math.abs(rotatedBounds.width - 40) < 1e-8);
  assert.ok(Math.abs(rotatedBounds.height - 80) < 1e-8);
  assert.equal(h.context.store.rotationPreview.peek(), null);

  h.context.store.undo();
  assert.equal(h.shapes()[0].kind, 'rect');
  assert.deepEqual(h.shapes()[0].geometry, { x: 100, y: 100, width: 80, height: 40 });
  h.context.store.redo();
  assert.equal(h.shapes()[0].rotation, 90);
});


test('selection: cancelling a rotation gesture discards its live preview', (t) => {
  const h = createHarness(t);
  h.context.addShapes([rect({ id: 'rotate-cancel-target', x: 100, y: 100, width: 80, height: 40 })]);
  const box = { x: 100, y: 100, width: 80, height: 40 };
  const center = { x: 140, y: 120 };
  const handle = rotationHandleAnchor(box, h.context.store.viewport.peek().scale);

  h.down(handle);
  h.move({ x: center.x + 50, y: center.y });
  assert.ok(h.context.store.rotationPreview.peek());
  h.key('pointercancel');
  assert.equal(h.context.store.rotationPreview.peek(), null);
  assert.equal(h.shapes()[0].kind, 'rect');
  assert.equal(h.shapes()[0].rotation || 0, 0);
  assert.equal(h.context.store.history.canUndo, true, 'only the original creation remains in history');
  h.context.store.undo();
  assert.equal(h.shapes().length, 0);
});
