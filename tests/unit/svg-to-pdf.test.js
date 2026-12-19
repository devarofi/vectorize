import test from 'node:test';
import assert from 'node:assert/strict';
import { pathDataToPdf, ellipseToPdf, parseColor } from '../../src/core/svgToPdf.js';

test('pathDataToPdf converts absolute, relative and implicit commands', () => {
  assert.equal(pathDataToPdf('M0 0 L10 0 L10 10 Z'), '0 0 m\n10 0 l\n10 10 l\nh\n');
  assert.equal(pathDataToPdf('m1 1 l2 0 0 2'), '1 1 m\n3 1 l\n3 3 l\n');
  assert.match(pathDataToPdf('M0 0 C1 1 2 2 3 3'), /1 1 2 2 3 3 c/);
  assert.match(pathDataToPdf('M0 0 Q3 0 3 3'), / c\n$/);
  assert.equal(pathDataToPdf('M0 0 A5 5 0 0 1 10 10'), null);
  assert.equal(pathDataToPdf(''), '');
});
test('ellipse and colour helpers', () => {
  assert.equal(ellipseToPdf(0, 0, 5, 5).split('\n').filter((l) => l.endsWith(' c')).length, 4);
  assert.deepEqual(parseColor('#ff0000'), [1, 0, 0]);
  assert.deepEqual(parseColor('#f00'), [1, 0, 0]);
  assert.equal(parseColor('none'), null);
  assert.equal(parseColor('url(#x)'), null);
});
