import { rect, ellipse, line, path } from '../helpers/shapeFactory.js';

export function createBasicShapeFixture() {
  return {
    rectangle: rect({ id: 'fixture-rectangle', x: 10, y: 20, width: 120, height: 80 }),
    circle: ellipse({ id: 'fixture-circle', x: 50, y: 30, width: 60, height: 60 }),
    diagonal: line({ id: 'fixture-diagonal', start: { x: 0, y: 0 }, end: { x: 100, y: 100 } }),
    triangle: path({
      id: 'fixture-triangle',
      points: [{ x: 0, y: 100 }, { x: 50, y: 0 }, { x: 100, y: 100 }],
      closed: true,
    }),
  };
}
