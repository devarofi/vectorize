/** Raster/PDF exports: per-artboard PNG at several scales, SVG per artboard, and a multi-page PDF. */
import { exportSvg } from '../core/svgExport.js';
import { artboardsOf } from '../core/document.js';
import { buildPdf } from '../core/pdf.js';
import { vectorPage } from './vectorPdf.js';

const MAX_SIDE = 16384, MAX_PIXELS = 64_000_000;

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const safeName = (text) => String(text || 'artboard').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'artboard';

export function rasterize(doc, frame, scale = 1, { type = 'image/png', quality = 0.92, background = null } = {}) {
  const width = Math.round(frame.width * scale), height = Math.round(frame.height * scale);
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) return Promise.reject(new Error('Export is too large'));
  const url = URL.createObjectURL(new Blob([exportSvg(doc, frame)], { type: 'image/svg+xml;charset=utf-8' }));
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, width, height); }
        ctx.drawImage(image, 0, 0, width, height);
        canvas.toBlob((blob) => { URL.revokeObjectURL(url); blob ? resolve(blob) : reject(new Error('Export failed')); }, type, quality);
      } catch (error) { URL.revokeObjectURL(url); reject(error); }
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Export failed')); };
    image.src = url;
  });
}

/** Export every artboard as PNG (selected scales) and optionally SVG. Returns the file names. */
export async function exportForScreens(doc, { scales = [1, 2, 3], svg = true, png = true } = {}) {
  const names = [];
  const boards = artboardsOf(doc);
  for (let i = 0; i < boards.length; i += 1) {
    const board = boards[i];
    const base = safeName(board.name || (boards.length > 1 ? `${doc.name || 'artboard'}-${i + 1}` : doc.name));
    if (svg) { const name = `${base}.svg`; downloadBlob(name, new Blob([exportSvg(doc, board)], { type: 'image/svg+xml' })); names.push(name); }
    if (png) for (const scale of scales) {
      const name = `${base}${scale === 1 ? '' : `@${scale}x`}.png`;
      downloadBlob(name, await rasterize(doc, board, scale)); names.push(name);
    }
  }
  return names;
}

export async function exportPdf(doc, { scale = 2, vector = true } = {}) {
  const pages = [];
  let vectorPages = 0;
  for (const board of artboardsOf(doc)) {
    let page = null;
    if (vector) { try { page = (await vectorPage(doc, board)).page; } catch { page = null; } }
    if (page) { vectorPages += 1; pages.push(page); continue; }
    const blob = await rasterize(doc, board, scale, { type: 'image/jpeg', quality: 0.92, background: '#ffffff' });
    const dims = { pxWidth: Math.round(board.width * scale), pxHeight: Math.round(board.height * scale) };
    pages.push({ width: board.width, height: board.height, ...dims, jpeg: new Uint8Array(await blob.arrayBuffer()) });
  }
  const bytes = buildPdf(pages, { title: doc.name || 'Vectorize' });
  downloadBlob(`${safeName(doc.name || 'vectorize')}.pdf`, new Blob([bytes], { type: 'application/pdf' }));
  exportPdf.lastVectorPages = vectorPages;
  return pages.length;
}
