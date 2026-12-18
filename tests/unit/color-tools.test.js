import test from 'node:test';
import assert from 'node:assert/strict';
import { adjustColor, collectColors, harmony, hexToHsl, hslToHex, mapColors } from '../../src/core/colorTools.js';

test('hsl round trip', () => {
  for (const hex of ['#ff0000', '#00ff00', '#3366cc', '#808080', '#ffffff', '#000000']) assert.equal(hslToHex(hexToHsl(hex)), hex);
});
test('hue shift and lightness', () => {
  assert.equal(adjustColor('#ff0000', { hue: 120 }), '#00ff00');
  assert.equal(adjustColor('#808080', { lightness: 100 }), '#ffffff');
  assert.equal(adjustColor('#808080', { lightness: -100 }), '#000000');
  assert.equal(adjustColor('notacolor', { hue: 10 }), 'notacolor');
});
test('harmony rules', () => {
  assert.deepEqual(harmony('#ff0000', 'complementary'), ['#ff0000', '#00ffff']);
  assert.equal(harmony('#ff0000', 'triadic').length, 3);
  assert.equal(harmony('#336699', 'monochromatic').length, 5);
});
test('collect and map colours through groups and gradients', () => {
  const nodes = [{ style: { fill: '#FF0000', stroke: '#000000' } }, { kind: 'group', children: [{ style: { fill: '#ff0000', fillGradient: { stops: [{ color: '#112233' }, { color: '#ffffff' }] } } }] }];
  assert.deepEqual(collectColors(nodes).sort(), ['#000000', '#112233', '#ff0000', '#ffffff']);
  mapColors(nodes, (c) => (c === '#ff0000' ? '#00ff00' : c));
  assert.equal(nodes[0].style.fill, '#00ff00');
  assert.equal(nodes[1].children[0].style.fill, '#00ff00');
});

import { rgbToCmyk } from '../../src/core/colorTools.js';
test('rgbToCmyk readout', () => {
  assert.deepEqual(rgbToCmyk('#000000'), { c: 0, m: 0, y: 0, k: 100 });
  assert.deepEqual(rgbToCmyk('#ffffff'), { c: 0, m: 0, y: 0, k: 0 });
  assert.deepEqual(rgbToCmyk('#ff0000'), { c: 0, m: 100, y: 100, k: 0 });
  assert.equal(rgbToCmyk('nope'), null);
});
