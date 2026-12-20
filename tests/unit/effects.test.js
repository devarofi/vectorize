import test from 'node:test';
import assert from 'node:assert/strict';
import { filterCss, validEffects } from '../../src/core/effects.js';

test('filterCss composes glow, adjustments and grain', () => {
  assert.equal(filterCss({}), '');
  const css = filterCss({ glow: { radius: 10, color: '#ffcc00', opacity: 0.8 }, adjust: { grayscale: 1, hue: 30 }, grain: { amount: 0.4 } });
  assert.match(css, /drop-shadow\(0px 0px 10px rgba\(255,204,0,0\.8\)\)/);
  assert.match(css, /grayscale\(1\)/);
  assert.match(css, /hue-rotate\(30deg\)/);
  assert.match(css, /url\("data:image\/svg\+xml;utf8,<svg/);
  assert.doesNotMatch(css, /brightness/); // neutral values are omitted
});
test('validEffects rejects out-of-range values', () => {
  assert.equal(validEffects({ glow: { radius: 5, color: '#ffffff' }, adjust: { sepia: 0.5 }, grain: { amount: 0.2 } }), true);
  assert.equal(validEffects({ glow: { radius: -1 } }), false);
  assert.equal(validEffects({ adjust: { sepia: 2 } }), false);
  assert.equal(validEffects({ adjust: { nope: 1 } }), false);
  assert.equal(validEffects({ grain: { amount: 5 } }), false);
});

import { outOfCmykGamut } from '../../src/core/colorTools.js';
test('CMYK gamut check flags saturated colours but not greys', () => {
  assert.equal(outOfCmykGamut('#ff0000'), true);
  assert.equal(outOfCmykGamut('#00ff00'), true);
  assert.equal(outOfCmykGamut('#808080'), false);
  assert.equal(outOfCmykGamut('#d8d0c8'), false);
});
