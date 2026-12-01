import test from 'node:test';
import assert from 'node:assert/strict';
import { InteractionFeedback } from '../../src/engine/interactionFeedback.js';

function createRenderer() {
  const calls = [];
  const renderer = {};
  for (const name of [
    'showGhost', 'showLineGhost', 'showPenPreview', 'showMarquee',
    'showAnchors', 'showGuides', 'showBrushCursor', 'showDimensions',
    'hideGhost', 'hidePenPreview', 'hideMarquee',
    'hideAnchors', 'hideGuides', 'hideBrushCursor', 'hideDimensions',
  ]) renderer[name] = (...args) => calls.push({ name, args });
  return { renderer, calls };
}

test('geometry feedback selects shape-specific renderer preview', () => {
  const { renderer, calls } = createRenderer();
  const feedback = new InteractionFeedback(renderer);
  feedback.showGeometry('rect', { x: 1, y: 2, width: 3, height: 4 }, { x: 1, y: 2 }, { x: 4, y: 6 });
  feedback.showGeometry('line', null, { x: 1, y: 2 }, { x: 4, y: 6 });
  assert.deepEqual(calls.map((call) => call.name), ['showGhost', 'showLineGhost']);
  assert.ok(feedback.active.has('geometry'));
});

test('path, marquee, anchors, guides and brush feedback delegate consistently', () => {
  const { renderer, calls } = createRenderer();
  const feedback = new InteractionFeedback(renderer);
  feedback.showPath([{ x: 0, y: 0 }], { x: 1, y: 1 });
  feedback.showMarquee({ x: 0, y: 0, width: 10, height: 10 });
  feedback.showAnchors([{ x: 1, y: 1 }], { activeIndex: 0 });
  feedback.showGuides([{ start: { x: 0, y: 0 }, end: { x: 10, y: 10 } }]);
  feedback.showBrushCursor({ x: 5, y: 5 }, 4);
  assert.deepEqual(calls.map((call) => call.name), [
    'showPenPreview', 'showMarquee', 'showAnchors', 'showGuides', 'showBrushCursor',
  ]);
});

test('clearTransient hides every overlay and resets active feedback state', () => {
  const { renderer, calls } = createRenderer();
  const feedback = new InteractionFeedback(renderer);
  feedback.showPath([], { x: 0, y: 0 });
  feedback.showMarquee({ x: 0, y: 0, width: 1, height: 1 });
  feedback.showAnchors([]);
  feedback.showGuides([]);
  feedback.showBrushCursor({ x: 0, y: 0 }, 1);
  feedback.clearTransient();
  assert.deepEqual(calls.slice(-7).map((call) => call.name), [
    'hideGhost', 'hideMarquee', 'hidePenPreview', 'hideAnchors', 'hideGuides', 'hideBrushCursor', 'hideDimensions',
  ]);
  assert.equal(feedback.active.size, 0);
});

test('cursor feedback reaches the controller-provided cursor adapter', () => {
  const { renderer } = createRenderer();
  const cursors = [];
  const feedback = new InteractionFeedback(renderer, { setCursor: (cursor) => cursors.push(cursor) });
  feedback.setCursor('crosshair');
  assert.deepEqual(cursors, ['crosshair']);
});

test('geometry profiles can request dimensions and cleanup removes the label', () => {
  const { renderer, calls } = createRenderer();
  const feedback = new InteractionFeedback(renderer);
  const profile = { preview: { realtime: true, dimensions: true } };
  const box = { x: 10, y: 20, width: 30, height: 40 };
  feedback.showGeometry('rect', box, null, null, profile);
  assert.deepEqual(calls.map((call) => call.name), ['showGhost', 'showDimensions']);
  feedback.hideGeometry();
  assert.equal(calls.at(-1).name, 'hideDimensions');
});

test('profile flags gate optional feedback without rendering disabled overlays', () => {
  const { renderer, calls } = createRenderer();
  const feedback = new InteractionFeedback(renderer);
  const noPreview = { preview: { realtime: false, anchors: false, guides: false, brushCursor: false, dimensions: false } };
  assert.equal(feedback.showGeometry('rect', { x: 0, y: 0, width: 10, height: 10 }, null, null, noPreview), false);
  assert.equal(feedback.showAnchors([{ x: 0, y: 0 }], {}, noPreview), false);
  assert.equal(feedback.showGuides([], noPreview), false);
  assert.equal(feedback.showBrushCursor({ x: 0, y: 0 }, 2, noPreview), false);
  assert.equal(feedback.showDimensions({ x: 0, y: 0, width: 1, height: 1 }, null, noPreview), false);
  assert.equal(calls.length, 0);
});
