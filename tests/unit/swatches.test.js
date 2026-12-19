import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSwatch, normalizeSwatches, libraryToSwatches, serializeLibrary, parseLibrary, groupSwatches } from '../../src/core/swatches.js';

test('normalizeSwatch validates and upgrades legacy items', () => {
  const s = normalizeSwatch({ name: 'A', color: '#ABCDEF' });
  assert.equal(s.color, '#abcdef'); assert.equal(s.global, false); assert.equal(s.group, ''); assert.ok(s.id);
  assert.equal(normalizeSwatch({ name: 'x', color: 'red' }), null);
  assert.equal(normalizeSwatches('no').length, 0);
});
test('libraries, export and import round-trip', () => {
  const sw = libraryToSwatches('Pastel');
  assert.ok(sw.length >= 5 && sw.every((s) => s.group === 'Pastel'));
  const back = parseLibrary(serializeLibrary(sw));
  assert.deepEqual(back.map((s) => s.color), sw.map((s) => s.color));
  assert.ok(back.every((s) => s.global === false));
  assert.throws(() => parseLibrary('{"a":1}'));
  assert.throws(() => parseLibrary('nope'));
});
test('groupSwatches keeps ungrouped first', () => {
  const g = groupSwatches([{ name: 'b', color: '#000000', group: 'Z' }, { name: 'a', color: '#000000', group: '' }]);
  assert.deepEqual(g.map(([k]) => k), ['', 'Z']);
});
