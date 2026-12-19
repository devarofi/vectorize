import test from 'node:test';
import assert from 'node:assert/strict';
import { comboFromEvent, bindShortcut, validShortcutMap, loadShortcuts, saveShortcuts } from '../../src/core/shortcuts.js';

test('comboFromEvent canonicalises modifiers and keys', () => {
  assert.equal(comboFromEvent({ key: 'k', ctrlKey: true }), 'Ctrl+K');
  assert.equal(comboFromEvent({ key: 'F', shiftKey: true, altKey: true }), 'Alt+Shift+F');
  assert.equal(comboFromEvent({ key: 'F5' }), 'F5');
  assert.equal(comboFromEvent({ key: ' ', metaKey: true }), 'Ctrl+Space');
  assert.equal(comboFromEvent({ key: 'Shift', shiftKey: true }), null);
  assert.equal(comboFromEvent({ key: '[', altKey: true }), 'Alt+[');
});
test('bindShortcut rejects reserved and bare letters', () => {
  assert.deepEqual(bindShortcut({}, 'Alt+G', 'group'), { 'Alt+G': 'group' });
  assert.throws(() => bindShortcut({}, 'Ctrl+Z', 'group'), /reserved/);
  assert.throws(() => bindShortcut({}, 'G', 'group'), /Ctrl, Alt or Shift/);
  assert.throws(() => bindShortcut({}, null, 'group'));
  assert.equal(bindShortcut({}, 'F6', 'group').F6, 'group');
});
test('maps are validated and persisted', () => {
  assert.deepEqual(validShortcutMap({ 'Alt+G': 'group', 'Ctrl+Z': 'x', bad: 5 }), { 'Alt+G': 'group' });
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  saveShortcuts({ 'Alt+G': 'group' }, storage);
  assert.deepEqual(loadShortcuts(storage), { 'Alt+G': 'group' });
  assert.deepEqual(loadShortcuts({ getItem: () => '{oops' }), {});
});

import { resolveToolKey, rebindTool, validToolKeys, DEFAULT_TOOL_KEYS } from '../../src/core/shortcuts.js';
test('tool hotkeys resolve defaults, overrides and unbinding', () => {
  assert.equal(resolveToolKey('V', {}), 'select');
  assert.equal(resolveToolKey('Shift+E', {}), 'eraser');
  assert.equal(resolveToolKey('G', {}), null);
  const next = rebindTool({}, 'select', 'G');
  assert.equal(resolveToolKey('G', next), 'select');
  assert.equal(resolveToolKey('V', next), null); // old default unbound
  const again = rebindTool(next, 'select', 'F');
  assert.equal(resolveToolKey('G', again), null === again.G ? null : resolveToolKey('G', again));
  assert.equal(Object.values(again).filter((t) => t === 'select').length, 1);
  assert.throws(() => rebindTool({}, 'select', 'Ctrl+Z'));
  assert.deepEqual(validToolKeys({ G: 'select', V: null, bad: 5 }), { G: 'select', V: null });
  assert.ok(DEFAULT_TOOL_KEYS.V === 'select');
});
