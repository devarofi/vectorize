import test from 'node:test';
import assert from 'node:assert/strict';
import { validPattern, normalizePattern, patternMarkup } from '../../src/core/patterns.js';

test('pattern validation and normalisation', () => {
  assert.equal(validPattern({ type: 'dots', size: 10, color: '#000' }), true);
  assert.equal(validPattern({ type: 'nope', size: 10, color: '#000' }), false);
  assert.equal(validPattern({ type: 'dots', size: 1, color: '#000' }), false);
  assert.equal(validPattern({ type: 'dots', size: 10, color: 'javascript:' }), false);
  const n = normalizePattern({ type: 'x', size: 9999, color: 'bad' });
  assert.deepEqual([n.type, n.size, n.color], ['dots', 500, '#000000']);
});
test('pattern markup covers every type', () => {
  for (const type of ['dots', 'stripes', 'grid', 'checker', 'crosshatch']) {
    const m = patternMarkup('p', { type, size: 10, color: '#112233', background: '#fff' });
    assert.match(m, /^<pattern id="p"/);
    assert.match(m, /#112233/);
  }
});
