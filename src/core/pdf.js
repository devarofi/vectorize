/**
 * Minimal PDF writer: one page per artboard, each a full-page JPEG image (raster-in-PDF).
 * Page size is in points (1 px = 0.75 pt).
 */
const enc = new TextEncoder();

export function buildPdf(pages, { title = 'Vectorize' } = {}) {
  if (!Array.isArray(pages) || !pages.length) throw new TypeError('PDF needs at least one page');
  const chunks = [];
  const offsets = [];
  let length = 0;
  const push = (data) => { const bytes = typeof data === 'string' ? enc.encode(data) : data; chunks.push(bytes); length += bytes.length; };
  const object = (num, body) => { offsets[num] = length; push(`${num} 0 obj\n`); if (typeof body === 'string') push(body); else body(); push('\nendobj\n'); };
  const n = (v) => Math.round(v * 100) / 100;

  push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
  // Object layout: 1 catalog, 2 pages, 3 info, then per page: page, content, image.
  const pageNums = pages.map((_, i) => 4 + i * 3);
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pageNums.map((x) => `${x} 0 R`).join(' ')}] >>`);
  const safeTitle = String(title).replace(/[()\\]/g, '').replace(/[^\x20-\x7e]/g, '?');
  object(3, `<< /Title (${safeTitle}) /Producer (Vectorize) >>`);
  pages.forEach((page, i) => {
    const w = n(page.width * 0.75), h = n(page.height * 0.75);
    const base = 4 + i * 3;
    object(base, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${base + 2} 0 R >> >> /Contents ${base + 1} 0 R >>`);
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    object(base + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    object(base + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${page.pxWidth} /Height ${page.pxHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`);
      push(page.jpeg);
      push('\nendstream');
    });
  });
  const count = 4 + pages.length * 3;
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i += 1) push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
