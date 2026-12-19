/**
 * Vector PDF export. The exported SVG is mounted off-screen so the browser can resolve every
 * transform; supported shapes become PDF paths, anything else (gradients, patterns, images,
 * masks, filters, blend modes, text) is rasterised and placed in z-order.
 */
import { exportSvg } from '../core/svgExport.js';
import { buildPdf } from '../core/pdf.js';
import { colorOps, ellipseToPdf, fx, parseColor, pathDataToPdf, rectToPdf } from '../core/svgToPdf.js';

const NS = 'http://www.w3.org/2000/svg';
const LEAVES = new Set(['path', 'rect', 'ellipse', 'circle', 'line', 'polyline', 'polygon', 'text', 'image']);
const MAX_RASTER_LEAVES = 12;

const attr = (el, name) => {
  for (let node = el; node && node.nodeType === 1; node = node.parentNode) {
    const v = node.getAttribute?.(name);
    if (v != null && v !== 'inherit') return v;
  }
  return null;
};
const styleOf = (el, prop) => new RegExp(`${prop}\\s*:\\s*([^;]+)`).exec(el.getAttribute('style') || '')?.[1]?.trim() || '';
const ancestors = (el) => { const out = []; for (let n = el.parentNode; n && n.nodeType === 1 && n.tagName !== 'svg'; n = n.parentNode) out.push(n); return out; };
const inDefs = (el) => !!el.closest('defs, clipPath, mask, pattern, marker, symbol');

function unsupportedReason(el) {
  if (el.tagName === 'text' || el.tagName === 'image') return el.tagName;
  for (const node of [el, ...ancestors(el)]) {
    if (node.getAttribute('mask')) return 'mask';
    const css = node.getAttribute('style') || '';
    if (/filter\s*:/.test(css)) return 'filter';
    const blend = /mix-blend-mode\s*:\s*([^;]+)/.exec(css)?.[1]?.trim();
    if (blend && blend !== 'normal') return 'blend';
    const clip = node.getAttribute('clip-path');
    if (clip && !clipShape(node)) return 'clip';
  }
  if (/url\(/.test(attr(el, 'fill') || '') || /url\(/.test(attr(el, 'stroke') || '')) return 'paint';
  if (el.getAttribute('marker-end') || el.getAttribute('marker-start')) return 'marker';
  return null;
}

function clipShape(node) {
  const id = /url\(#([^)]+)\)/.exec(node.getAttribute('clip-path') || '')?.[1];
  const clip = id && node.ownerDocument.getElementById(id);
  if (!clip) return null;
  const kids = [...clip.children].filter((c) => LEAVES.has(c.tagName));
  return kids.length === 1 && !['text', 'image'].includes(kids[0].tagName) ? kids[0] : null;
}

const matrixOps = (m) => `${[m.a, m.b, m.c, m.d, m.e, m.f].map(fx).join(' ')} cm\n`;
const relative = (root, el) => root.getScreenCTM().inverse().multiply(el.getScreenCTM());

function shapeOps(el) {
  const g = (n) => Number(el.getAttribute(n)) || 0;
  switch (el.tagName) {
    case 'path': return pathDataToPdf(el.getAttribute('d'));
    case 'rect': {
      const rx = Math.min(g('rx') || g('ry'), g('width') / 2), ry = Math.min(g('ry') || g('rx'), g('height') / 2);
      if (rx > 0 && ry > 0) return null;
      return rectToPdf(g('x'), g('y'), g('width'), g('height'));
    }
    case 'ellipse': return ellipseToPdf(g('cx'), g('cy'), g('rx'), g('ry'));
    case 'circle': return ellipseToPdf(g('cx'), g('cy'), g('r'), g('r'));
    case 'line': return `${fx(g('x1'))} ${fx(g('y1'))} m\n${fx(g('x2'))} ${fx(g('y2'))} l\n`;
    case 'polyline': case 'polygon': {
      const pts = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
      let out = '';
      for (let i = 0; i + 1 < pts.length; i += 2) out += `${fx(pts[i])} ${fx(pts[i + 1])} ${i ? 'l' : 'm'}\n`;
      return out + (el.tagName === 'polygon' ? 'h\n' : '');
    }
    default: return null;
  }
}

function paintLeaf(root, el, gstates) {
  const ops = shapeOps(el);
  if (ops == null) return null;
  const fillColor = parseColor(attr(el, 'fill') ?? '#000000');
  const strokeColor = parseColor(attr(el, 'stroke'));
  const strokeWidth = Number(attr(el, 'stroke-width') ?? 1);
  let opacity = 1;
  for (const node of [el, ...ancestors(el)]) { const o = node.getAttribute('opacity'); if (o != null) opacity *= Number(o); }
  const fillOpacity = opacity * Number(attr(el, 'fill-opacity') ?? 1), strokeOpacity = opacity * Number(attr(el, 'stroke-opacity') ?? 1);
  const hasFill = fillColor && el.tagName !== 'line' && el.tagName !== 'polyline';
  const hasStroke = strokeColor && strokeWidth > 0;
  if (!hasFill && !hasStroke) return '';
  let out = 'q\n';
  // Clip groups, outermost first, each in its own group's coordinate space.
  for (const node of ancestors(el).reverse()) {
    const shape = node.getAttribute('clip-path') && clipShape(node);
    if (!shape) continue;
    const clipOps = shapeOps(shape);
    if (clipOps == null) return null;
    out += `q\n${matrixOps(relative(root, node))}${clipOps}${shape.getAttribute('clip-rule') === 'evenodd' ? 'W*' : 'W'} n\n`;
  }
  let gsKey = gstates.findIndex((s) => s.fill === fillOpacity && s.stroke === strokeOpacity);
  if (gsKey < 0) { gstates.push({ fill: fillOpacity, stroke: strokeOpacity }); gsKey = gstates.length - 1; }
  out += `${matrixOps(relative(root, el))}/GS${gsKey} gs\n`;
  if (hasFill) out += colorOps(fillColor, false);
  if (hasStroke) {
    out += colorOps(strokeColor, true) + `${fx(strokeWidth)} w\n`;
    out += `${{ round: 1, square: 2 }[attr(el, 'stroke-linecap')] ?? 0} J ${{ round: 1, bevel: 2 }[attr(el, 'stroke-linejoin')] ?? 0} j ${fx(Number(attr(el, 'stroke-miterlimit') ?? 10))} M\n`;
    const dash = attr(el, 'stroke-dasharray');
    if (dash && dash !== 'none') { const parts = dash.split(/[\s,]+/).map(Number).filter((v) => Number.isFinite(v)); if (parts.length) out += `[${parts.map(fx).join(' ')}] 0 d\n`; }
    else out += '[] 0 d\n';
  }
  const evenOdd = attr(el, 'fill-rule') === 'evenodd';
  out += ops;
  out += hasFill && hasStroke ? (evenOdd ? 'B*' : 'B') : hasFill ? (evenOdd ? 'f*' : 'f') : 'S';
  out += '\n';
  // Close one q per clip plus the leaf's own q.
  const clips = ancestors(el).filter((node) => node.getAttribute('clip-path') && clipShape(node)).length;
  return out + 'Q\n'.repeat(clips + 1);
}

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function rasterLeaf(svgEl, leaf, frame, scale) {
  const clone = svgEl.cloneNode(true);
  const all = [...svgEl.querySelectorAll('*')];
  const index = all.indexOf(leaf);
  const cloneAll = [...clone.querySelectorAll('*')];
  cloneAll.forEach((node, i) => { if (LEAVES.has(node.tagName) && !inDefs(node) && i !== index) node.setAttribute('display', 'none'); });
  clone.setAttribute('width', frame.width * scale); clone.setAttribute('height', frame.height * scale);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' }));
  const image = await new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = reject; im.src = url; });
  URL.revokeObjectURL(url);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(frame.width * scale); canvas.height = Math.round(frame.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const rgb = new Uint8Array(canvas.width * canvas.height * 3), alpha = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) { rgb[p * 3] = data[i]; rgb[p * 3 + 1] = data[i + 1]; rgb[p * 3 + 2] = data[i + 2]; alpha[p] = data[i + 3]; }
  return { width: canvas.width, height: canvas.height, rgb: await deflate(rgb), alpha: await deflate(alpha) };
}

/** Build one vector page for an artboard. Returns { page, stats }. */
export async function vectorPage(doc, frame, { rasterScale = 2 } = {}) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-99999px;top:0;width:0;height:0;overflow:hidden';
  host.innerHTML = exportSvg(doc, frame);
  document.body.append(host);
  try {
    const svgEl = host.querySelector('svg');
    const leaves = [...svgEl.querySelectorAll('*')].filter((el) => LEAVES.has(el.tagName) && !inDefs(el) && el.getAttribute('display') !== 'none');
    const gstates = [];
    const steps = leaves.map((el) => {
      if (unsupportedReason(el)) return { el, raster: true };
      let ops = null;
      try { ops = paintLeaf(svgEl, el, gstates); } catch { ops = null; }
      return ops == null ? { el, raster: true } : { el, ops };
    });
    const rasterCount = steps.filter((s) => s.raster).length;
    if (rasterCount > MAX_RASTER_LEAVES) return { page: null, stats: { leaves: leaves.length, rasterised: rasterCount } };
    const images = [];
    let content = `${fx(0.75)} 0 0 ${fx(-0.75)} 0 ${fx(frame.height * 0.75)} cm\n1 0 0 1 ${fx(-frame.x)} ${fx(-frame.y)} cm\n`;
    for (const step of steps) {
      if (!step.raster) { content += step.ops; continue; }
      images.push(await rasterLeaf(svgEl, step.el, frame, rasterScale));
      content += `q ${fx(frame.width)} 0 0 ${fx(-frame.height)} ${fx(frame.x)} ${fx(frame.y + frame.height)} cm /Im${images.length - 1} Do Q\n`;
    }
    if (!gstates.length) gstates.push({ fill: 1, stroke: 1 });
    return { page: { width: frame.width, height: frame.height, content, gstates, images }, stats: { leaves: leaves.length, rasterised: rasterCount } };
  } finally { host.remove(); }
}
