/**
 * Context cursors, drawn as inline SVG so they ship with no assets.
 * Each is a pointer/pen silhouette with a small badge that says what the next
 * click will do (as the tool cursors in Illustrator do). Two-tone (white outline
 * round a dark body) so they read on any artwork.
 */
const ARROW = 'M2 1V17L6 13L8.8 19L11 18L8.3 12.2H13.5Z';
const PEN = 'M3 2L3 12L7 16L17 14L13 5Z';

const svg = (body, hotspot, fallback) => {
  const data = `<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'>${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(data)}") ${hotspot[0]} ${hotspot[1]}, ${fallback}`;
};
const arrow = (fill, badge = '') => `<path d='${ARROW}' fill='${fill}' stroke='${fill === '#fff' ? '#000' : '#fff'}' stroke-width='1.4' stroke-linejoin='round'/>${badge}`;
const pen = (badge = '') => `<path d='${PEN}' fill='#111' stroke='#fff' stroke-width='1.4' stroke-linejoin='round'/><path d='M3 2L9 8' stroke='#fff' stroke-width='1.2'/>${badge}`;
const mark = (shape) => `<g stroke='#fff' stroke-width='3.2' stroke-linecap='round' fill='none'>${shape}</g><g stroke='#000' stroke-width='1.5' stroke-linecap='round' fill='none'>${shape}</g>`;
const PLUS = mark("<path d='M20 19H26M23 16V22'/>");
const MINUS = mark("<path d='M20 19H26'/>");
const CIRCLE = mark("<circle cx='23' cy='19' r='2.6'/>");
const SLASH = mark("<path d='M20.5 22L25.5 16'/>");
const SQUARE = `<rect x='20' y='15' width='6' height='6' fill='#000' stroke='#fff' stroke-width='1.2'/>`;
const DOT = `<rect x='20' y='15' width='6' height='6' fill='#fff' stroke='#000' stroke-width='1.4'/>`;
const BAR = mark("<path d='M20 22L26 16'/>");

export const CURSORS = {
  select: 'default',
  selectHover: svg(arrow('#000', SQUARE), [2, 1], 'move'),
  direct: svg(arrow('#fff'), [2, 1], 'default'),
  directAnchor: svg(arrow('#fff', DOT), [2, 1], 'default'),
  directSegment: svg(arrow('#fff', BAR), [2, 1], 'default'),
  penAdd: svg(pen(PLUS), [3, 2], 'crosshair'),
  penDelete: svg(pen(MINUS), [3, 2], 'crosshair'),
  penClose: svg(pen(CIRCLE), [3, 2], 'crosshair'),
  penContinue: svg(pen(SLASH), [3, 2], 'crosshair'),
};
