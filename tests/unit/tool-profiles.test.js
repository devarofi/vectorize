import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_PROFILES, getToolProfile, listToolProfiles } from '../../src/engine/toolProfiles.js';

test('tool profiles cover every currently active interaction route', () => {
  const activeTools = [
    'select', 'directSelect', 'anchor', 'addAnchor', 'deleteAnchor', 'magicWand', 'lasso', 'pen', 'pencil', 'smooth',
    'rect', 'roundRect', 'ellipse', 'polygon', 'star', 'line',
    'arc', 'spiral', 'rectGrid', 'polarGrid', 'brush', 'eyedropper',
    'eraser', 'hand', 'zoom',
  ];
  for (const id of activeTools) {
    assert.equal(TOOL_PROFILES[id]?.availability, 'active', `missing active profile: ${id}`);
  }
});

test('drag-created geometry declares realtime preview and pointer-up commit', () => {
  for (const id of ['rect', 'roundRect', 'ellipse', 'polygon', 'star', 'line', 'arc', 'spiral', 'rectGrid', 'polarGrid']) {
    const item = getToolProfile(id);
    assert.equal(item.gesture, 'drag');
    assert.equal(item.preview.realtime, true);
    assert.equal(item.commit, 'pointerup');
    assert.equal(item.snapping, true);
  }
});

test('pen and direct path editing declare anchor-oriented feedback', () => {
  assert.equal(getToolProfile('pen').preview.anchors, 'created');
  assert.equal(getToolProfile('pen').preview.handles, false);
  assert.equal(getToolProfile('directSelect').preview.anchors, 'all');
  assert.equal(getToolProfile('directSelect').preview.handles, 'bezier');
});

test('anchor dots are reserved for anchor-based tools, not freehand selection paths', () => {
  assert.equal(getToolProfile('pen').preview.anchors, 'created');
  for (const id of ['lasso', 'pencil', 'brush', 'rect', 'ellipse', 'line']) {
    assert.equal(getToolProfile(id).preview.anchors, false, `${id} should not display anchor dots`);
  }
  assert.equal(getToolProfile('select').preview.handles, 'bounds+rotation');
});

test('click-only utilities do not request realtime ghost feedback', () => {
  for (const id of ['magicWand', 'eyedropper', 'smooth', 'eraser']) {
    const item = getToolProfile(id);
    assert.equal(item.preview.realtime, false);
    assert.ok(!['geometry', 'line', 'stroke'].includes(item.preview.kind));
    assert.equal(item.commit, 'immediate');
  }
});

test('planned tools remain discoverable without being marked active', () => {
  const planned = listToolProfiles({ availability: 'planned' });
  assert.ok(planned.some((item) => item.id === 'gradient'));
  assert.ok(!planned.some((item) => item.id === 'directSelect'));
  assert.ok(!planned.some((item) => item.id === 'anchor'));
  assert.ok(!planned.some((item) => item.id === 'addAnchor'));
  assert.ok(!planned.some((item) => item.id === 'deleteAnchor'));
  assert.ok(planned.every((item) => item.availability === 'planned'));
});

test('unknown tools receive a safe no-feedback profile', () => {
  const item = getToolProfile('not-a-tool');
  assert.equal(item.preview.kind, 'none');
  assert.equal(item.preview.realtime, false);
  assert.equal(item.availability, 'planned');
});
