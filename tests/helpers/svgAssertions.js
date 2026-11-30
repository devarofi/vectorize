import assert from 'node:assert/strict';

/**
 * Lightweight assertions for serialized SVG text. Browser DOM parsing and
 * pixel comparison belong to the later visual-regression phase.
 */
export function assertSvgMarkup(markup) {
  assert.equal(typeof markup, 'string', 'SVG output must be a string');
  assert.match(markup, /<svg(?:\s|>)/i, 'Missing SVG root element');
  assert.match(markup, /<\/svg\s*>/i, 'SVG root element is not closed');
  assert.doesNotMatch(markup, /<script\b/i, 'SVG must not contain script elements');
  assert.doesNotMatch(markup, /\bon[a-z]+\s*=/i, 'SVG must not contain inline event handlers');
  assert.doesNotMatch(markup, /(?:href|xlink:href)\s*=\s*["']\s*(?:https?:|javascript:|data:text\/html)/i,
    'SVG must not contain active/external resource references');
  return markup;
}

export function assertSvgElementCount(markup, tagName, expected) {
  assertSvgMarkup(markup);
  const expression = new RegExp(`<${tagName}(?:\\s|>)`, 'gi');
  assert.equal([...markup.matchAll(expression)].length, expected, `Unexpected <${tagName}> count`);
}
