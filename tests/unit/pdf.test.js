import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPdf } from '../../src/core/pdf.js';

test('buildPdf writes a structurally valid multi-page PDF', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pdf = buildPdf([{ width: 800, height: 600, pxWidth: 800, pxHeight: 600, jpeg }, { width: 100, height: 100, pxWidth: 100, pxHeight: 100, jpeg }], { title: 'My (doc)' });
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.match(text, /\/Count 2/);
  assert.match(text, /\/MediaBox \[0 0 600 450\]/);
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  const xrefAt = Number(/startxref\n(\d+)/.exec(text)[1]);
  assert.ok(text.slice(xrefAt).startsWith('xref'));
  // every xref entry points at "N 0 obj"
  const entries = [...text.slice(xrefAt).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
  entries.forEach((offset, i) => assert.ok(text.slice(offset).startsWith(`${i + 1} 0 obj`)));
  assert.doesNotMatch(text, /\(My \(doc\)\)/);
});
test('buildPdf rejects empty input', () => assert.throws(() => buildPdf([])));

test('buildPdf writes vector pages with graphics states and soft-masked images', () => {
  const pdf = buildPdf([{ width: 200, height: 100, content: '1 0 0 rg 0 0 10 10 re f', gstates: [{ fill: 0.5, stroke: 1 }],
    images: [{ width: 1, height: 1, rgb: new Uint8Array([1, 2, 3]), alpha: new Uint8Array([255]) }] }]);
  const text = Buffer.from(pdf).toString('latin1');
  assert.match(text, /\/ca 0\.5 \/CA 1/);
  assert.match(text, /\/SMask \d+ 0 R/);
  assert.match(text, /1 0 0 rg 0 0 10 10 re f/);
  const xrefAt = Number(/startxref\n(\d+)/.exec(text)[1]);
  const entries = [...text.slice(xrefAt).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
  entries.forEach((offset, i) => assert.ok(text.slice(offset).startsWith(`${i + 1} 0 obj`)));
});
