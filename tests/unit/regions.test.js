import test from 'node:test';
import assert from 'node:assert/strict';

import { detectRegions, regionKeyOf, regionsFromSegments } from '../../src/core/regions.js';

const square = (x, y, size) => [
  { x, y }, { x: x + size, y }, { x: x + size, y: y + size }, { x, y: y + size },
];

const ringArea = (ring) => {
  let area = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
};

/** Even-odd area of a face ring set (outer minus holes). */
const faceArea = (rings) => {
  const sorted = [...rings].sort((a, b) => ringArea(b) - ringArea(a));
  return sorted.reduce((total, ring, index) => total + (index === 0 ? ringArea(ring) : -ringArea(ring)), 0);
};

test('detectRegions finds the three faces of two overlapping shapes', () => {
  const faces = detectRegions([[square(0, 0, 10)], [square(5, 5, 10)]]);
  assert.equal(faces.length, 3);
  const areas = faces.map(faceArea).sort((a, b) => a - b);
  assert.deepEqual(areas.map(Math.round), [25, 75, 75]);
});

test('detectRegions keeps disjoint shapes as separate faces', () => {
  const faces = detectRegions([[square(0, 0, 10)], [square(20, 0, 10)]]);
  assert.equal(faces.length, 2);
});

test('detectRegions models a nested square as an annulus face with a hole', () => {
  const faces = detectRegions([[square(0, 0, 10), square(2, 2, 4)]]);
  assert.equal(faces.length, 2, 'annulus face plus the inner face');
  const areas = faces.map(faceArea).sort((a, b) => a - b);
  assert.deepEqual(areas.map(Math.round), [16, 84], 'inner 4×4 and annulus 100−16');
  const annulus = faces.find((face) => face.length === 2);
  assert.ok(annulus, 'the annulus face has an outer ring and a hole ring');
});

test('detectRegions closes faces around T-vertices where shapes only touch', () => {
  // L-shape (square minus notch) beside a square filling the notch.
  const lShape = [
    { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 },
    { x: 5, y: 5 }, { x: 5, y: 10 }, { x: 0, y: 10 },
  ];
  const faces = detectRegions([[lShape], [square(5, 5, 10)]]);
  assert.equal(faces.length, 2);
  const areas = faces.map(faceArea).sort((a, b) => a - b);
  assert.deepEqual(areas.map(Math.round), [75, 100]);
});

test('ignore sliver faces and unbounded outer cycles', () => {
  const faces = detectRegions([[square(0, 0, 10)]]);
  assert.equal(faces.length, 1, 'a single shape has exactly one bounded face');
  assert.equal(faces[0].length, 1);
});

test('raw segments without crossings produce one face per closed outline', () => {
  const faces = regionsFromSegments([
    [{ x: 0, y: 0 }, { x: 4, y: 0 }],
    [{ x: 4, y: 0 }, { x: 4, y: 4 }],
    [{ x: 4, y: 4 }, { x: 0, y: 4 }],
    [{ x: 0, y: 4 }, { x: 0, y: 0 }],
  ]);
  assert.equal(faces.length, 1);
  assert.equal(faceArea(faces[0]), 16);
});

test('regionKeyOf is stable under rotation and ring order', () => {
  const face = [square(0, 0, 10), square(2, 2, 4)];
  const rotated = [[...face[0].slice(2), ...face[0].slice(0, 2)], face[1]];
  const reordered = [face[1], face[0]];
  assert.equal(regionKeyOf(face), regionKeyOf(rotated));
  assert.equal(regionKeyOf(face), regionKeyOf(reordered));
  assert.notEqual(regionKeyOf(face), regionKeyOf([square(0, 0, 10)]));
});