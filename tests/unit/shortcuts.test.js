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
