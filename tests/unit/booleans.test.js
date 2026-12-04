import test from 'node:test';
import assert from 'node:assert/strict';

import { shapeToRings, booleanOp, combineRings, pointInRings, flattenPathPoints, divideTwo, divideOperands, ringComponents, trimOperands, cropOperands, outlineSegments, interiorProbePoint } from '../../src/core/booleans.js';
import { createRect, createEllipse, createPath, createCompound } from '../../src/core/document.js';

const square = (x, y, size) => [[
  { x, y }, { x: x + size, y }, { x: x + size, y: y + size }, { x, y: y + size },
]];
const rectRings = (x, y, w, h) => [[
  { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
]];

test('shapeToRings flattens primitives and rejects unsupported geometry', () => {
  const rect = shapeToRings(createRect(0, 0, 10, 10));
  assert.equal(rect.ok, true);
  assert.equal(rect.rings.length, 1);
  assert.equal(rect.rings[0].length, 4);

  const ellipse = shapeToRings(createEllipse({ x: 0, y: 0, width: 20, height: 10 }));
  assert.equal(ellipse.ok, true);
  assert.ok(ellipse.rings[0].length >= 32, 'ellipse is sampled into a dense ring');

  const open = createPath([{ x: 0, y: 0 }, { x: 10, y: 10 }], { closed: false });
  const rejected = shapeToRings(open);
  assert.equal(rejected.ok, false);
  assert.match(rejected.reason, /open paths/i);

  const closedPath = createPath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], { closed: true });
  assert.equal(shapeToRings(closedPath).ok, true);

  const compound = createCompound([{ points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }] }]);
  const compoundRings = shapeToRings(compound);
  assert.equal(compoundRings.ok, true);
  assert.equal(compoundRings.rings.length, 1);
});

test('flattenPathPoints samples cubic handles deterministically', () => {
  const points = [
    { x: 0, y: 0, outHandle: { x: 10, y: 20 } },
    { x: 40, y: 0, inHandle: { x: 30, y: 20 } },
  ];
  const flat = flattenPathPoints(points, 8);
  // The requested step count is a floor: a segment whose handles stray far from
  // the chord is subdivided further so the polyline stays within tolerance.
  assert.ok(flat.length > 9, 'adaptive sampling refines a curvy segment');
  assert.deepEqual(flat[0], { x: 0, y: 0 });
  assert.deepEqual(flat.at(-1), { x: 40, y: 0 });
  // The curve must bulge above the straight line.
  assert.ok(flat.some((p) => p.y > 5));

  const gentle = [
    { x: 0, y: 0, outHandle: { x: 10, y: 0.02 } },
    { x: 40, y: 0, inHandle: { x: 30, y: 0.02 } },
  ];
  assert.equal(flattenPathPoints(gentle, 8).length, 9, 'near-straight segments keep the floor');
});

test('ellipse flattening tightens with the radius so big circles stay smooth', () => {
  const small = shapeToRings(createEllipse({ x: 0, y: 0, width: 6, height: 6 }));
  const large = shapeToRings(createEllipse({ x: 0, y: 0, width: 640, height: 640 }));
  assert.equal(small.ok, true);
  assert.equal(large.ok, true);
  assert.ok(large.rings[0].length > small.rings[0].length, 'larger radius gets more anchors');

  // Every sampled edge must stay close to the true circle (chord sagitta).
  const r = 320;
  const rim = large.rings[0];
  for (let i = 0; i < rim.length; i += 1) {
    const a = rim[i];
    const b = rim[(i + 1) % rim.length];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const sagitta = r - Math.hypot(mid.x - 320, mid.y - 320);
    assert.ok(sagitta <= 0.25, `sagitta ${sagitta} stays within tolerance`);
  }
});

test('unite merges two overlapping squares into one octagonal ring', () => {
  const rings = booleanOp('unite', square(0, 0, 2), square(1, 1, 2));
  assert.equal(rings.length, 1);
  assert.equal(rings[0].length, 8);
  assert.equal(pointInRings({ x: 0.5, y: 0.5 }, rings), true);
  assert.equal(pointInRings({ x: 2.5, y: 2.5 }, rings), true);
  assert.equal(pointInRings({ x: 0.5, y: 2.5 }, rings), false);
});

test('minus subtracts the front operand and keeps holes as a second ring', () => {
  const rings = booleanOp('minus', square(0, 0, 4), square(1, 1, 2));
  assert.equal(rings.length, 2, 'outer boundary plus hole');
  assert.equal(pointInRings({ x: 0.5, y: 0.5 }, rings), true);
  assert.equal(pointInRings({ x: 2, y: 2 }, rings), false, 'hole is excluded');
  assert.equal(pointInRings({ x: 5, y: 5 }, rings), false);
});

test('intersect keeps only the overlapping lens', () => {
  const rings = booleanOp('intersect', rectRings(0, 0, 4, 4), rectRings(2, 1, 4, 2));
  assert.equal(rings.length, 1);
  assert.equal(pointInRings({ x: 3, y: 2 }, rings), true);
  assert.equal(pointInRings({ x: 1, y: 2 }, rings), false);
  assert.equal(pointInRings({ x: 5, y: 2 }, rings), false);

  assert.deepEqual(booleanOp('intersect', square(0, 0, 1), square(5, 5, 1)), [], 'disjoint operands intersect to nothing');
});

test('exclude keeps the symmetric difference on both sides', () => {
  const rings = booleanOp('exclude', rectRings(0, 0, 4, 4), rectRings(2, 1, 4, 2));
  assert.equal(rings.length, 2);
  assert.equal(pointInRings({ x: 1, y: 2 }, rings), true, 'back-only region kept');
  assert.equal(pointInRings({ x: 5, y: 2 }, rings), true, 'front-only region kept');
  assert.equal(pointInRings({ x: 3, y: 2 }, rings), false, 'overlap removed');
});

test('combineRings folds operations across three operands', () => {
  const united = combineRings('unite', [square(0, 0, 2), square(4, 0, 2), square(8, 0, 2)]);
  assert.equal(united.length, 3, 'three disjoint squares stay three rings');

  // Two vertical cuts slice the back rectangle into three strips.
  const chained = combineRings('minus', [rectRings(0, 0, 6, 4), rectRings(1, -1, 1, 6), rectRings(3, -1, 1, 6)]);
  assert.equal(chained.length, 3);
  assert.equal(pointInRings({ x: 0.5, y: 2 }, chained), true);
  assert.equal(pointInRings({ x: 1.5, y: 2 }, chained), false);
  assert.equal(pointInRings({ x: 2.5, y: 2 }, chained), true);
  assert.equal(pointInRings({ x: 3.5, y: 2 }, chained), false);
  assert.equal(pointInRings({ x: 5, y: 2 }, chained), true);
});

test('Boolean results survive shape factory round-trips', () => {
  // A rounded-looking shape from curves: ellipse minus rectangle keeps validity.
  const ellipseRings = shapeToRings(createEllipse({ x: 0, y: 0, width: 40, height: 40 })).rings;
  const rings = booleanOp('minus', ellipseRings, rectRings(-20, -20, 60, 30));
  assert.ok(rings.length >= 1);
  assert.ok(rings.every((ring) => ring.length >= 3));
  assert.equal(pointInRings({ x: 20, y: 30 }, rings), true, 'bottom half of the disc remains');
  assert.equal(pointInRings({ x: 20, y: 5 }, rings), false, 'top half is cut off');
});


/* Advanced Pathfinder operations */

test('divideTwo splits two overlapping shapes into three regions', () => {
  const parts = divideTwo(square(0, 0, 10), square(5, 5, 10));
  assert.equal(parts.length, 3);
  const sorted = parts.map(areaOfRings).sort((a, b) => a - b);
  assert.deepEqual(sorted, [25, 75, 75], 'shared 5×5 plus two exclusive L-shapes');
});

test('divideOperands partitions N operands and splits connected components', () => {
  const regions = divideOperands([square(0, 0, 10), square(5, 5, 10)]);
  assert.equal(regions.length, 3);
  const total = regions.reduce((sum, part) => sum + areaOfRings(part), 0);
  assert.equal(Math.round(total), 175, 'regions are disjoint and cover the union');

  // One operand holding two disjoint squares divides into two components.
  const separated = divideOperands([square(0, 0, 5).concat(square(20, 0, 5))]);
  assert.equal(separated.length, 2);
});

test('ringComponents separates holes from disjoint pieces', () => {
  const withHole = ringComponents(square(0, 0, 10).concat(square(2, 2, 4)));
  assert.equal(withHole.length, 1);
  assert.equal(withHole[0].length, 2, 'outer ring and its hole stay together');
  const disjoint = ringComponents(square(0, 0, 10).concat(square(20, 0, 10)));
  assert.equal(disjoint.length, 2);
});

test('trimOperands keeps the top shape whole and trims hidden parts below', () => {
  const out = trimOperands([square(0, 0, 10), square(5, 5, 10)]);
  assert.equal(out.length, 2, 'both operands survive');
  assert.equal(Math.round(areaOfRings(out[0])), 75, 'bottom loses the covered 25');
  assert.equal(Math.round(areaOfRings(out[1])), 100, 'top stays whole');
});

test('cropOperands clips the lower artwork with the topmost shape', () => {
  const out = cropOperands([square(0, 0, 10), square(5, 5, 10)]);
  assert.equal(out.length, 1);
  assert.equal(Math.round(areaOfRings(out[0])), 25);
});

test('outlineSegments splits boundaries at intersections into edges', () => {
  const segments = outlineSegments([square(0, 0, 10), square(5, 5, 10)]);
  assert.equal(segments.length, 12, 'two 4-edge squares crossing split into 12 edges');
  const single = outlineSegments([square(0, 0, 10)]);
  assert.equal(single.length, 4);
});

test('interiorProbePoint returns a point inside the ring set', () => {
  const probe = interiorProbePoint(square(0, 0, 10));
  assert.equal(pointInRings(probe, square(0, 0, 10)), true);
});

const areaOfRings = (rings) => rings.reduce((total, ring) => {
  let area = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += a.x * b.y - b.x * a.y;
  }
  return total + Math.abs(area) / 2;
}, 0);
