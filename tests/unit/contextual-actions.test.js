import test from 'node:test';
import assert from 'node:assert/strict';

import { buildContextualActions, selectionDescriptor } from '../../src/engine/contextualActions.js';

const actionOf = (actions, id) => actions.find((action) => action.id === id);

test('empty selection offers select-all and explains unavailable object actions', () => {
  const actions = buildContextualActions({ selectionCount: 0, activeTool: 'select' });
  assert.equal(actionOf(actions, 'select-all').enabled, true);
  const duplicate = actionOf(actions, 'duplicate');
  assert.equal(duplicate.enabled, false);
  assert.match(duplicate.reason, /select/i);
  const del = actionOf(actions, 'delete');
  assert.equal(del.enabled, false);
  assert.match(del.reason, /select/i);
  assert.equal(actionOf(actions, 'group'), undefined);
});

test('single selection gates group behind a two-object prerequisite', () => {
  const actions = buildContextualActions({
    selectionCount: 1,
    selectedKinds: ['rect'],
    canGroup: true,
    activeTool: 'select',
  });
  const group = actionOf(actions, 'group');
  assert.equal(group.enabled, false);
  assert.match(group.reason, /two or more/i);
  assert.equal(actionOf(actions, 'duplicate').enabled, true);
  assert.equal(actionOf(actions, 'align-left'), undefined);
});

test('multi selection groups only when every object shares a parent', () => {
  const shared = buildContextualActions({
    selectionCount: 2,
    selectedKinds: ['rect', 'rect'],
    canGroup: true,
    activeTool: 'select',
  });
  assert.equal(actionOf(shared, 'group').enabled, true);
  assert.equal(actionOf(shared, 'align-left').enabled, true);

  const split = buildContextualActions({
    selectionCount: 2,
    selectedKinds: ['rect', 'rect'],
    canGroup: false,
    activeTool: 'select',
  });
  const group = actionOf(split, 'group');
  assert.equal(group.enabled, false);
  assert.match(group.reason, /parent/i);
});

test('ungroup requires a group selection', () => {
  const grouped = buildContextualActions({
    selectionCount: 1,
    selectedKinds: ['group'],
    canGroup: true,
    activeTool: 'select',
  });
  assert.equal(actionOf(grouped, 'ungroup').enabled, true);

  const plain = buildContextualActions({
    selectionCount: 1,
    selectedKinds: ['path'],
    canGroup: true,
    activeTool: 'select',
  });
  const ungroup = actionOf(plain, 'ungroup');
  assert.equal(ungroup.enabled, false);
  assert.match(ungroup.reason, /group/i);
});

test('smooth appears for path selections and is gated on an open path', () => {
  const openPath = buildContextualActions({
    selectionCount: 1,
    selectedKinds: ['path'],
    canGroup: true,
    hasOpenPath: true,
    activeTool: 'select',
  });
  assert.equal(actionOf(openPath, 'smooth').enabled, true);

  const closedPath = buildContextualActions({
    selectionCount: 1,
    selectedKinds: ['path'],
    canGroup: true,
    hasOpenPath: false,
    activeTool: 'select',
  });
  const smooth = actionOf(closedPath, 'smooth');
  assert.equal(smooth.enabled, false);
  assert.match(smooth.reason, /open path/i);

  const rectOnly = buildContextualActions({
    selectionCount: 1,
    selectedKinds: ['rect'],
    canGroup: true,
    activeTool: 'select',
  });
  assert.equal(actionOf(rectOnly, 'smooth'), undefined);
});

test('navigation tools surface tool-scoped view actions', () => {
  const zoomActions = buildContextualActions({ selectionCount: 0, activeTool: 'zoom' });
  assert.equal(actionOf(zoomActions, 'zoom-in').enabled, true);
  assert.equal(actionOf(zoomActions, 'zoom-out').enabled, true);
  assert.equal(actionOf(zoomActions, 'fit').enabled, true);

  const handActions = buildContextualActions({ selectionCount: 1, selectedKinds: ['rect'], canGroup: true, activeTool: 'hand' });
  assert.equal(actionOf(handActions, 'fit').enabled, true);
  assert.equal(actionOf(handActions, 'zoom-in'), undefined);
});

test('selectionDescriptor names single kinds, groups and mixed selections', () => {
  assert.equal(selectionDescriptor({ selectionCount: 0, selectedKinds: [] }), '');
  assert.equal(selectionDescriptor({ selectionCount: 1, selectedKinds: ['group'] }), 'Group');
  assert.equal(selectionDescriptor({ selectionCount: 1, selectedKinds: ['path'] }), 'Path');
  assert.equal(selectionDescriptor({ selectionCount: 2, selectedKinds: ['rect', 'ellipse'] }), 'Mixed selection');
  assert.equal(selectionDescriptor({ selectionCount: 2, selectedKinds: ['group', 'group'] }), 'Group selection');
  assert.equal(selectionDescriptor({ selectionCount: 2, selectedKinds: ['rect', 'rect'] }), 'Multiple selection');
});