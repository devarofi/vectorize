import {
  createRect,
  createEllipse,
  createLine,
  createPath,
} from '../../src/core/document.js';

let fixtureSequence = 0;

function fixtureId(kind, supplied) {
  fixtureSequence += 1;
  return supplied || `fixture-${kind}-${fixtureSequence}`;
}

export function resetFixtureSequence() {
  fixtureSequence = 0;
}

export function rect({
  id,
  name = 'Fixture Rectangle',
  x = 0,
  y = 0,
  width = 100,
  height = 80,
  rx,
  ry,
  style,
} = {}) {
  const shape = createRect(x, y, width, height, style);
  shape.id = fixtureId('rect', id);
  shape.name = name;
  if (rx != null) shape.geometry.rx = rx;
  if (ry != null) shape.geometry.ry = ry;
  return shape;
}

export function ellipse({
  id,
  name = 'Fixture Ellipse',
  x = 0,
  y = 0,
  width = 100,
  height = 100,
  style,
} = {}) {
  const shape = createEllipse({ x, y, width, height }, style);
  shape.id = fixtureId('ellipse', id);
  shape.name = name;
  return shape;
}

export function line({
  id,
  name = 'Fixture Line',
  start = { x: 0, y: 0 },
  end = { x: 100, y: 100 },
  style,
} = {}) {
  const shape = createLine(start, end, style);
  shape.id = fixtureId('line', id);
  shape.name = name;
  return shape;
}

export function path({
  id,
  name = 'Fixture Path',
  points = [{ x: 0, y: 0 }, { x: 50, y: 80 }, { x: 100, y: 0 }],
  closed = false,
  style,
} = {}) {
  const shape = createPath(points, { closed }, style);
  shape.id = fixtureId('path', id);
  shape.name = name;
  return shape;
}
