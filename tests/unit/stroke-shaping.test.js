import test from 'node:test';
import assert from 'node:assert/strict';
import { lazyFollow, relax, taperFactor, pressureFactor, widthStopsFor, outlineStroke, shadeRings } from '../../src/core/strokeShaping.js';
import { createPath, createEllipse } from '../../src/core/document.js';

test('lazyFollow trails the pointer by the radius and stays put inside it', () => {
  assert.deepEqual(lazyFollow({ x: 0, y: 0 }, { x: 3, y: 4 }, 10), { x: 0, y: 0 });
  const p = lazyFollow({ x: 0, y: 0 }, { x: 30, y: 40 }, 10);
  assert.ok(Math.abs(Math.hypot(30 - p.x, 40 - p.y) - 10) < 1e-9);
});

test('relax keeps end points and smooths a zig-zag', () => {
  const zig = Array.from({ length: 9 }, (_, i) => ({ x: i * 10, y: i % 2 ? 10 : 0 }));
  const out = relax(zig, 3);
  assert.deepEqual([out[0].x, out[0].y, out.at(-1).x, out.at(-1).y], [0, 0, 80, 0]);
  const swing = (list) => Math.max(...list.map((p) => p.y)) - Math.min(...list.map((p) => p.y));
  assert.ok(swing(out.slice(1, -1)) < swing(zig));
});

test('taperFactor is thin at tapered ends and full in the middle', () => {
  assert.ok(taperFactor(0, 'both') < 0.1);
  assert.ok(taperFactor(1, 'both') < 0.1);
  assert.equal(taperFactor(0.5, 'both', 0.3), 1);
  assert.equal(taperFactor(0, 'end'), 1);
  assert.ok(taperFactor(1, 'end') < 0.1);
  assert.equal(taperFactor(0.1, 'none'), 1);
});

test('pressure maps 0.5 to the nominal width', () => {
  assert.equal(pressureFactor(0.5), 1);
  assert.ok(pressureFactor(1) > pressureFactor(0.2));
});

test('widthStopsFor returns null for a plain stroke and stops for taper or pressure', () => {
  const flat = [0, 1, 2, 3].map((x) => ({ x: x * 30, y: 0, pressure: 0.5 }));
  assert.equal(widthStopsFor({ samples: flat, base: 6 }), null);
  assert.equal(widthStopsFor({ samples: flat, base: 6, usePressure: true }), null); // constant pressure (mouse)
  const tapered = widthStopsFor({ samples: flat, base: 6, taper: 'both' });
  assert.ok(tapered[0].width < 1 && tapered.at(-1).width < 1);
  assert.equal(Math.max(...tapered.map((s) => s.width)), 6);
  const pen = flat.map((p, i) => ({ ...p, pressure: i / 3 }));
  const stops = widthStopsFor({ samples: pen, base: 6, usePressure: true });
  assert.ok(stops.at(-1).width > stops[0].width);
});

test('short strokes keep a visible tip when tapered', () => {
  const short = [0, 1, 2, 3].map((x) => ({ x: x * 4, y: 0, pressure: 0.5 }));
  const stops = widthStopsFor({ samples: short, base: 6, taper: 'both' });
  assert.ok(stops[0].width >= 1.5);
});

test('outlineStroke makes a filled shape from a tapered stroke', () => {
  const path = createPath([{ x: 0, y: 0 }, { x: 100, y: 0 }], {}, { stroke: '#112233', strokeWidth: 10 });
  path.geometry.widths = [{ t: 0, width: 0.4 }, { t: 0.5, width: 10 }, { t: 1, width: 0.4 }];
  const filled = outlineStroke(path);
  assert.equal(filled.kind, 'path');
  assert.equal(filled.style.fill, '#112233');
  assert.equal(filled.style.stroke, null);
  const ys = filled.geometry.points.map((p) => p.y);
  assert.ok(Math.max(...ys) > 4 && Math.max(...ys) < 5.5);
});

test('outlineStroke of a closed path leaves a hole', () => {
  const ring = createPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], { closed: true }, { stroke: '#000', strokeWidth: 6 });
  assert.equal(outlineStroke(ring).kind, 'compound');
});

test('shadeRings gives a crescent inside the original', () => {
  const disc = createEllipse({ x: 0, y: 0, width: 100, height: 100 }, { fill: '#fff' });
  const rings = shadeRings(disc, 25, 0);
  assert.ok(rings && rings.length >= 1);
  const xs = rings.flat().map((p) => p.x);
  assert.ok(Math.min(...xs) >= -0.5 && Math.max(...xs) < 64);
});
