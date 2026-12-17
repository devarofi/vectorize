import test from 'node:test';
import assert from 'node:assert/strict';
import { filterCss, validEffects } from '../../src/core/effects.js';

test('filterCss builds blur and drop shadow filters', () => {
  assert.equal(filterCss({}), '');
  assert.equal(filterCss({ blur: 6 }), 'filter:blur(6px);');
  assert.match(filterCss({ shadow: { dx: 4, dy: 8, blur: 10, color: '#ff0000', opacity: 0.5 } }), /drop-shadow\(4px 8px 10px rgba\(255,0,0,0.5\)\)/);
  assert.match(filterCss({ blur: 2, shadow: { dx: 1, dy: 1, blur: 0 } }), /blur\(2px\) drop-shadow/);
});
test('validEffects rejects nonsense', () => {
  assert.equal(validEffects({ blur: -1 }), false);
  assert.equal(validEffects({ shadow: { dx: 'x' } }), false);
  assert.equal(validEffects({ blur: 4, shadow: { dx: 1, dy: 2, blur: 3, color: '#000000', opacity: 1 } }), true);
});
