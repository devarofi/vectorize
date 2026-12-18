/**
 * SVG serialization of a document snapshot.
 *
 * Pure module (no DOM access) so both the editor's export command and the
 * Node integration tests serialize exactly the same artwork. Hidden layers and
 * hidden shapes are omitted; gradients become shared <defs> entries and
 * compound paths serialize with the export-wide even-odd fill rule.
 */

import { renderableShape } from './freeform.js';
import { arrowheadsOf, arrowMarkerMarkup } from './arrowheads.js';
import { escapeHtml } from '../utils/html.js';
import { widthOutline } from './widthProfile.js';
import { filterCss } from './effects.js';
import { meshFacets } from './mesh.js';
import { layoutText, needsLayout } from './textLayout.js';

export function exportSvg(doc, frame = doc.artboards?.[0] || { x: 0, y: 0, width: doc.width, height: doc.height }) {
  const collect = (nodes) => nodes.flatMap((node) => node.kind === 'group' ? collect(node.children || []) : [node]);
  const shapes = doc.layers.filter((layer) => layer.visible && !layer.template).flatMap((layer) => collect(layer.shapes).filter((shape) => shape.visible));
  const gradientId = (shape) => `vectorize-gradient-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const defs = shapes.filter((shape) => shape.style?.fillGradient).map((shape) => {
    const gradient = shape.style.fillGradient;
    const id = gradientId(shape);
    if (gradient.type === 'freeform') {
      const pointDefs = gradient.points.map((point, index) => {
        const pid = id + '-point-' + index;
        return '<radialGradient id="' + pid + '" gradientUnits="objectBoundingBox" cx="' + point.x + '" cy="' + point.y + '" r="' + point.radius + '"><stop offset="0" stop-color="' + escapeHtml(point.color) + '" stop-opacity="' + (point.opacity ?? 1) + '"/><stop offset="1" stop-color="' + escapeHtml(point.color) + '" stop-opacity="0"/></radialGradient>';
      }).join('');
      const circles = gradient.points.map((point, index) => '<circle cx="' + point.x + '" cy="' + point.y + '" r="' + point.radius + '" fill="url(#' + id + '-point-' + index + ')"/>').join('');
      const background = gradient.background ? '<rect x="0" y="0" width="1" height="1" fill="' + escapeHtml(gradient.background) + '"/>' : '';
      return '<pattern id="' + id + '" patternUnits="objectBoundingBox" patternContentUnits="objectBoundingBox" width="1" height="1">' + background + '<defs>' + pointDefs + '</defs>' + circles + '</pattern>';
    }
    const stops = gradient.stops.map((stop) =>
      `<stop offset="${stop.offset * 100}%" stop-color="${escapeHtml(stop.color)}" stop-opacity="${stop.opacity ?? 1}"/>`
    ).join('');
    const { from, to } = gradient;
    if (from && to && gradient.type === 'radial') return `<radialGradient id="${id}" cx="${from.x * 100}%" cy="${from.y * 100}%" r="${Math.hypot(to.x - from.x, to.y - from.y) * 100}%">${stops}</radialGradient>`;
    if (from && to) return `<linearGradient id="${id}" x1="${from.x * 100}%" y1="${from.y * 100}%" x2="${to.x * 100}%" y2="${to.y * 100}%">${stops}</linearGradient>`;
    if (gradient.type === 'radial') return `<radialGradient id="${id}" cx="50%" cy="50%" r="50%">${stops}</radialGradient>`;
    const angle = (gradient.angle || 0) * Math.PI / 180;
    const x1 = 50 - Math.cos(angle) * 50, y1 = 50 - Math.sin(angle) * 50;
    const x2 = 50 + Math.cos(angle) * 50, y2 = 50 + Math.sin(angle) * 50;
    return `<linearGradient id="${id}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">${stops}</linearGradient>`;
  }).join('');
  const opacityMaskId = (shape) => `vectorize-opacity-mask-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const opacityMaskDefs = shapes.filter((shape) => shape.style?.opacityMask).map((shape) => {
    const mask = shape.style.opacityMask, id = opacityMaskId(shape), gid = id + '-gradient';
    const stops = mask.stops.map((stop) => `<stop offset="${stop.offset * 100}%" stop-color="#fff" stop-opacity="${stop.opacity}"/>`).join('');
    const angle = (Number(mask.angle) || 0) * Math.PI / 180, dx = Math.cos(angle) * 50, dy = Math.sin(angle) * 50;
    const gradient = mask.type === 'radial' ? `<radialGradient id="${gid}" cx="50%" cy="50%" r="70%">${stops}</radialGradient>` : `<linearGradient id="${gid}" x1="${50 - dx}%" y1="${50 - dy}%" x2="${50 + dx}%" y2="${50 + dy}%">${stops}</linearGradient>`;
    return `<mask id="${id}" maskUnits="objectBoundingBox" maskContentUnits="objectBoundingBox">${gradient}<rect width="1" height="1" fill="url(#${gid})"/></mask>`;
  }).join('');
  const imageId = (shape) => `vectorize-image-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const imageDefs = shapes.filter((shape) => shape.style?.fillImage).map((shape) => {
    const im = shape.style.fillImage;
    const par = im.fit === 'stretch' ? 'none' : im.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice';
    return `<pattern id="${imageId(shape)}" patternUnits="objectBoundingBox" width="1" height="1" viewBox="0 0 ${im.width} ${im.height}" preserveAspectRatio="${par}"><image href="${escapeHtml(im.href)}" width="${im.width}" height="${im.height}"/></pattern>`;
  }).join('');
  const renderNode = (rawNode) => {
    const node = renderableShape(rawNode);
    if (!node.visible) return '';
    if (node.kind === 'group') {
      const children = node.children || [];
      const id = escapeHtml(node.id);
      const label = escapeHtml(node.name);
      if (node.clip === true && children.length >= 2) {
        const clipId = `vectorize-clip-${String(node.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        const mask = children[children.length - 1];
        return `<g id="${id}" aria-label="${label}" clip-path="url(#${clipId})"><clipPath id="${clipId}">${renderNode({ ...mask, visible: true })}</clipPath>${children.slice(0, -1).map(renderNode).join('')}</g>`;
      }
      const gs = node.style || {};
      const groupCss = `${gs.blendMode && gs.blendMode !== 'normal' ? `mix-blend-mode:${gs.blendMode};` : ''}${gs.isolateBlending ? 'isolation:isolate;' : ''}${filterCss(gs)}`;
      const groupAttrs = `${Number.isFinite(gs.opacity) && gs.opacity !== 1 ? ` opacity="${gs.opacity}"` : ''}${groupCss ? ` style="${groupCss}"` : ''}`;
      return `<g id="${id}" aria-label="${label}"${groupAttrs}>${children.map(renderNode).join('')}</g>`;
    }
    const s = node.style || {};
    const patternId = (shape) => `vectorize-pattern-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const patternDefs = shapes.filter((shape) => shape.style?.fillPattern).map((shape) => {
    const p = shape.style.fillPattern, size = Math.max(4, Math.min(256, Number(p.size) || 16));
    const bg = p.background ? `<rect width="${size}" height="${size}" fill="${escapeHtml(p.background)}"/>` : '';
    const color = escapeHtml(p.color || '#1e3a8a');
    const mark = p.type === 'dots' ? `<circle cx="${size / 2}" cy="${size / 2}" r="${Math.max(1, size * 0.12)}" fill="${color}"/>` : p.type === 'checker' ? `<path d="M0 0H${size/2}V${size/2}H0ZM${size/2} ${size/2}H${size}V${size}H${size/2}Z" fill="${color}"/>` : p.type === 'crosshatch' ? `<path d="M0 0L${size} ${size}M${size} 0L0 ${size}" stroke="${color}" stroke-width="${Math.max(1,size*.07)}" fill="none"/>` : `<path d="M0 0L${size} ${size}" stroke="${color}" stroke-width="${Math.max(1,size*.12)}" fill="none"/>`;
    return `<pattern id="${patternId(shape)}" patternUnits="userSpaceOnUse" width="${size}" height="${size}" patternTransform="rotate(${Number(p.angle) || 0})">${bg}${mark}</pattern>`;
  }).join('');
  const maskAttr = s.opacityMask ? ` mask="url(#${opacityMaskId(node)})"` : '';
  const fill = s.fillImage ? `url(#${imageId(node)})` : s.fillPattern ? `url(#${patternId(node)})` : s.fillGradient ? `url(#${gradientId(node)})` : (s.fill || 'none');
    const paint = `fill="${escapeHtml(fill)}"${maskAttr} stroke="${escapeHtml(s.stroke || 'none')}" stroke-width="${Number(s.strokeWidth) || 0}" stroke-linecap="${s.strokeLinecap || 'butt'}" stroke-linejoin="${s.strokeLinejoin || 'miter'}" stroke-miterlimit="${Number(s.strokeMiterLimit ?? 10)}" stroke-dasharray="${s.strokeDasharray || 'none'}" opacity="${Number.isFinite(s.opacity) ? s.opacity : 1}" style="mix-blend-mode:${s.blendMode || 'normal'};${filterCss(s)}"`;
    const g = node.geometry;
    // Inside/outside stroke: a doubled stroke kept to one side by a clip or mask.
    const aligned = (draw, closed = true) => {
      const mode = s.strokeAlign;
      const width = Number(s.strokeWidth) || 0;
      if ((mode !== 'inside' && mode !== 'outside') || !closed || !s.stroke || width <= 0) return draw(paint);
      const id = `vectorize-align-${String(node.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const doubled = paint.replace(/stroke-width="[^"]*"/, `stroke-width="${width * 2}"`);
      if (mode === 'inside') return `<clipPath id="${id}">${draw('clip-rule="evenodd"')}</clipPath>${draw(`${doubled} clip-path="url(#${id})"`)}`;
      const opacity = Number.isFinite(s.opacity) ? s.opacity : 1;
      const strokeOnly = `fill="none" stroke="${escapeHtml(s.stroke)}" stroke-width="${width * 2}" stroke-linecap="${s.strokeLinecap || 'butt'}" stroke-linejoin="${s.strokeLinejoin || 'miter'}" stroke-miterlimit="${Number(s.strokeMiterLimit ?? 10)}" stroke-dasharray="${s.strokeDasharray || 'none'}" mask="url(#${id})"`;
      return `<mask id="${id}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000"><rect x="-100000" y="-100000" width="200000" height="200000" fill="#fff"/>${draw('fill="#000" stroke="none"')}</mask><g opacity="${opacity}" style="mix-blend-mode:${s.blendMode || 'normal'};${filterCss(s)}">${draw(`fill="${escapeHtml(fill)}" stroke="none"`)}${draw(strokeOnly)}</g>`;
    };
    if (node.kind === 'rect') return aligned((p) => `<rect x="${g.x}" y="${g.y}" width="${g.width}" height="${g.height}" rx="${g.rx || 0}" ry="${g.ry || 0}" ${p}/>`);
    if (node.kind === 'ellipse') {
      const rotation = Number(g.rotation || 0);
      const rotate = Math.abs(rotation) > 1e-9 ? ` transform="rotate(${rotation} ${g.cx} ${g.cy})"` : '';
      return aligned((p) => `<ellipse cx="${g.cx}" cy="${g.cy}" rx="${g.rx}" ry="${g.ry}"${rotate} ${p}/>`);
    }
    const heads = arrowheadsOf(node);
    const headAttrs = heads.map((h) => ` marker-${h.end}="url(#${h.id})"`).join('');
    const headDefs = heads.map(arrowMarkerMarkup).join('');
    if (node.kind === 'line') return `${headDefs}<line x1="${g.points[0].x}" y1="${g.points[0].y}" x2="${g.points[1].x}" y2="${g.points[1].y}" ${paint}${headAttrs}/>`;
    if (node.kind === 'path') {
      let d = g.points.length ? `M ${g.points[0].x} ${g.points[0].y}` : '';
      const append = (from, to) => {
        const c1 = from.outHandle || from, c2 = to.inHandle || to;
        d += from.outHandle || to.inHandle
          ? ` C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${to.x} ${to.y}`
          : ` L ${to.x} ${to.y}`;
      };
      for (let i = 1; i < g.points.length; i++) append(g.points[i - 1], g.points[i]);
      if (g.closed && g.points.length > 1) { append(g.points.at(-1), g.points[0]); d += ' Z'; }
      if (g.widths?.length) {
        return `<g opacity="${Number.isFinite(s.opacity) ? s.opacity : 1}" style="mix-blend-mode:${s.blendMode || 'normal'};${filterCss(s)}"><path d="${d}" fill="${escapeHtml(fill)}" stroke="none"/><path d="${widthOutline(node)}" fill="${escapeHtml(s.stroke || 'none')}" stroke="none"/></g>`;
      }
      return headDefs + aligned((p) => `<path d="${d}" ${p}${headAttrs}/>`, Boolean(g.closed));
    }
    if (node.kind === 'text') {
      const anchor = g.anchor === 'middle' ? 'middle' : g.anchor === 'end' ? 'end' : 'start';
      const transform = g.matrix ? ` transform="matrix(${g.matrix.join(' ')})"` : '';
      if (needsLayout(g)) {
        const spans = layoutText(g).map((glyph) => `<tspan x="${glyph.x}" y="${glyph.y}" rotate="${glyph.rotate}" font-size="${glyph.size}">${escapeHtml(glyph.ch)}</tspan>`).join('');
        return `<text xml:space="preserve" font-family="${escapeHtml(g.fontFamily || 'Arial, Helvetica, sans-serif')}" font-weight="${g.fontWeight || 400}"${transform} ${paint}>${spans}</text>`;
      }
      return `<text${transform} x="${g.x}" y="${g.y}" font-family="${escapeHtml(g.fontFamily || 'Arial, Helvetica, sans-serif')}" font-size="${g.fontSize || 16}" font-weight="${g.fontWeight || 400}"${g.fontStyle === 'italic' ? ' font-style="italic"' : ''}${g.textDecoration === 'underline' || g.textDecoration === 'line-through' ? ` text-decoration="${g.textDecoration}"` : ''} letter-spacing="${g.letterSpacing || 0}" text-anchor="${anchor}" ${paint}>${escapeHtml(g.text || '')}</text>`;
    }
    if (node.kind === 'mesh') {
      const clipId = `vectorize-mesh-${String(node.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const clip = g.clip;
      let d = `M ${clip[0].x} ${clip[0].y}`;
      for (let i = 1; i <= clip.length; i += 1) {
        const from = clip[i - 1], to = clip[i % clip.length];
        const c1 = from.outHandle || from, c2 = to.inHandle || to;
        d += from.outHandle || to.inHandle ? ` C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${to.x} ${to.y}` : ` L ${to.x} ${to.y}`;
      }
      const facets = meshFacets(g).map((facet) => `<path d="M ${facet.points.map((p) => `${p.x} ${p.y}`).join(' L ')} Z" fill="${facet.color}" stroke="${facet.color}" stroke-width="0.5"/>`).join('');
      return `<g opacity="${Number.isFinite(s.opacity) ? s.opacity : 1}"><clipPath id="${clipId}"><path d="${d} Z"/></clipPath><g clip-path="url(#${clipId})">${facets}</g><path d="${d} Z" fill="none" stroke="${escapeHtml(s.stroke || 'none')}" stroke-width="${Number(s.strokeWidth) || 0}"/></g>`;
    }
    if (node.kind === 'compound') {
      let d = '';
      for (const ring of g.subpaths || []) {
        const pts = ring.points;
        if (pts.length < 2) continue;
        d += `M ${pts[0].x} ${pts[0].y}`;
        for (let i = 1; i < pts.length; i += 1) d += ` L ${pts[i].x} ${pts[i].y}`;
        if (ring.closed !== false) d += ' Z';
      }
      return aligned((p) => `<path d="${d}" fill-rule="evenodd" ${p}/>`);
    }
    return '';
  };
  const nodes = doc.layers.filter((layer) => layer.visible).flatMap((layer) => layer.shapes).map(renderNode).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" viewBox="${frame.x} ${frame.y} ${frame.width} ${frame.height}"><defs>${defs}${imageDefs}${patternDefs}${opacityMaskDefs}</defs>${nodes}</svg>`;
}
