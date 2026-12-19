/**
 * Minimal PDF writer.
 * A page is either a raster page ({jpeg, pxWidth, pxHeight}) or a vector page
 * ({content, gstates, images}) whose content stream is already in PDF operators.
 * Page size is in points (1 px = 0.75 pt).
 */
const enc = new TextEncoder();

/**
 * @param {Array<{width:number,height:number, jpeg?:Uint8Array, pxWidth?:number, pxHeight?:number,
 *   content?:string, gstates?:Array<{fill:number,stroke:number}>,
 *   images?:Array<{width:number,height:number,rgb:Uint8Array,alpha:Uint8Array|null,filter?:string}>}>} pages
 */
export function buildPdf(pages, { title = 'Vectorize' } = {}) {
  if (!Array.isArray(pages) || !pages.length) throw new TypeError('PDF needs at least one page');
  const chunks = [];
  const offsets = [];
  let length = 0;
  const push = (data) => { const bytes = typeof data === 'string' ? enc.encode(data) : data; chunks.push(bytes); length += bytes.length; };
  const object = (num, body) => { offsets[num] = length; push(`${num} 0 obj\n`); if (typeof body === 'string') push(body); else body(); push('\nendobj\n'); };
  const n = (v) => Math.round(v * 100) / 100;
  let nextId = 4 + pages.length;
  const alloc = () => nextId++;

  push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
  const pageIds = pages.map((_, i) => 4 + i);
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((x) => `${x} 0 R`).join(' ')}] >>`);
  const safeTitle = String(title).replace(/[()\\]/g, '').replace(/[^\x20-\x7e]/g, '?');
  object(3, `<< /Title (${safeTitle}) /Producer (Vectorize) >>`);

  pages.forEach((page, i) => {
    const w = n(page.width * 0.75), h = n(page.height * 0.75);
    const id = pageIds[i];
    const contentId = alloc();
    const xobjects = [];
    let imageEntries = [];
    if (page.jpeg) {
      const imageId = alloc();
      xobjects.push(`/Im0 ${imageId} 0 R`);
      imageEntries.push(() => object(imageId, () => {
        push(`<< /Type /XObject /Subtype /Image /Width ${page.pxWidth} /Height ${page.pxHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`);
        push(page.jpeg); push('\nendstream');
      }));
    }
    (page.images || []).forEach((img, k) => {
      const imageId = alloc();
      const maskId = img.alpha ? alloc() : 0;
      xobjects.push(`/Im${k} ${imageId} 0 R`);
      const filter = img.filter || 'FlateDecode';
      if (maskId) imageEntries.push(() => object(maskId, () => {
        push(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /${filter} /Length ${img.alpha.length} >>\nstream\n`);
        push(img.alpha); push('\nendstream');
      }));
      imageEntries.push(() => object(imageId, () => {
        push(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${filter}${maskId ? ` /SMask ${maskId} 0 R` : ''} /Length ${img.rgb.length} >>\nstream\n`);
        push(img.rgb); push('\nendstream');
      }));
    });
    const gs = (page.gstates || []).map((g, k) => `/GS${k} << /ca ${n(g.fill)} /CA ${n(g.stroke)} >>`).join(' ');
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << ${xobjects.join(' ')} >> /ExtGState << ${gs} >> >> /Contents ${contentId} 0 R >>`);
    const content = page.jpeg ? `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q` : String(page.content || '');
    const bytes = enc.encode(content);
    object(contentId, () => { push(`<< /Length ${bytes.length} >>\nstream\n`); push(bytes); push('\nendstream'); });
    imageEntries.forEach((write) => write());
  });

  const count = nextId;
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i += 1) push(`${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
