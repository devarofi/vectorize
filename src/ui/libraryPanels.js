/**
 * Library panels shown on the Assets tab: Graphic Styles and Symbols (and later
 * Brushes, Patterns, Recolor). Libraries persist in localStorage; this module is
 * the only place that touches storage so the store stays pure.
 */
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function load(key, write) {
  try { write(JSON.parse(localStorage.getItem(key) || '[]')); } catch { write([]); }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: session only */ }
}

import { rgbToCmyk } from '../core/colorTools.js';
const cmykText = (hex) => { const k = rgbToCmyk(hex); return k ? `C${k.c} M${k.m} Y${k.y} K${k.k}` : ''; };

function section(host, id, title, hint, body) {
  const el = document.createElement('div');
  el.className = 'panel-section library-section';
  el.id = id;
  el.innerHTML = `<div class="section-heading"><h3>${title}</h3><span class="muted">${hint}</span></div>${body}`;
  host.append(el);
  return el;
}

export function mountLibraryPanels({ store, host, onChange }) {
  load('vectorize.graphicStyles', store.setGraphicStyles);
  load('vectorize.symbols', store.setSymbols);
  const saveStyles = () => save('vectorize.graphicStyles', store.graphicStyles.peek());
  const saveSymbols = () => save('vectorize.symbols', store.symbols.peek());

  // ---- Graphic styles -------------------------------------------------
  const gs = section(host, 'graphic-styles-panel', 'Graphic Styles', 'Click to apply',
    `<div class="custom-swatch-create"><input id="gstyle-name" type="text" maxlength="32" placeholder="Style name" aria-label="Graphic style name" /><button type="button" class="ui-button" id="gstyle-add">Save</button></div><div id="gstyle-list" class="library-grid"></div>`);
  const renderStyles = () => {
    gs.querySelector('#gstyle-list').innerHTML = store.graphicStyles.peek().map((item) => {
      const s = item.style;
      const fill = s.fillGradient ? `linear-gradient(${(s.fillGradient.angle || 0) + 90}deg, ${s.fillGradient.stops.map((t) => t.color).join(',')})` : (s.fill || 'transparent');
      return `<div class="library-item" data-id="${esc(item.id)}"><button type="button" class="library-thumb" data-apply="${esc(item.id)}" title="${esc(item.name)}" style="background:${esc(fill)};border:${Math.min(4, Math.max(1, s.strokeWidth || 1))}px solid ${esc(s.stroke || 'transparent')};opacity:${s.opacity ?? 1}"></button><span class="library-name">${esc(item.name)}</span><button type="button" class="mini-icon-button" data-remove="${esc(item.id)}" aria-label="Delete ${esc(item.name)}">×</button></div>`;
    }).join('') || '<p class="muted">Select an object and press Save.</p>';
  };
  gs.addEventListener('click', (event) => {
    const apply = event.target.closest('[data-apply]'), remove = event.target.closest('[data-remove]');
    if (apply) { store.applyGraphicStyle(apply.dataset.apply); onChange(); }
    if (remove) store.removeGraphicStyle(remove.dataset.remove);
    if (event.target.id === 'gstyle-add') { store.addGraphicStyleFromSelection(gs.querySelector('#gstyle-name').value); gs.querySelector('#gstyle-name').value = ''; }
    saveStyles(); renderStyles();
  });
  renderStyles();

  // ---- Text styles ----------------------------------------------------
  load('vectorize.textStyles', store.setTextStyles);
  const ts = section(host, 'text-styles-panel', 'Character / Paragraph Styles', 'Click to apply to selected text',
    `<div class="custom-swatch-create"><input id="tstyle-name" type="text" maxlength="32" placeholder="Style name" aria-label="Text style name" /><button type="button" class="ui-button" id="tstyle-add" title="Save the selected text's formatting">Save</button></div><div id="tstyle-list" class="library-grid"></div>`);
  const renderTextStyles = () => {
    ts.querySelector('#tstyle-list').innerHTML = store.textStyles.peek().map((item) => {
      const g = item.geometry;
      return `<div class="library-item" data-id="${esc(item.id)}"><button type="button" class="library-thumb text-style-thumb" data-apply-text="${esc(item.id)}" title="${esc(item.name)} · ${esc(g.fontFamily || '')} ${g.fontSize || ''}px" style="font-family:${esc(g.fontFamily || 'inherit')};font-weight:${g.fontWeight || 400};font-style:${g.fontStyle === 'italic' ? 'italic' : 'normal'};color:${esc(item.fill || 'inherit')}">Aa</button><span class="library-name">${esc(item.name)}</span><button type="button" class="mini-icon-button" data-redefine-text="${esc(item.id)}" title="Redefine from selection" aria-label="Redefine ${esc(item.name)}">↻</button><button type="button" class="mini-icon-button" data-remove-text="${esc(item.id)}" aria-label="Delete ${esc(item.name)}">×</button></div>`;
    }).join('') || '<p class="muted">Select a text object and press Save.</p>';
  };
  ts.addEventListener('click', (event) => {
    const apply = event.target.closest('[data-apply-text]'), redefine = event.target.closest('[data-redefine-text]'), remove = event.target.closest('[data-remove-text]');
    if (apply) store.applyTextStyle(apply.dataset.applyText);
    if (redefine) store.redefineTextStyle(redefine.dataset.redefineText);
    if (remove) store.removeTextStyle(remove.dataset.removeText);
    if (event.target.id === 'tstyle-add') { store.addTextStyleFromSelection(ts.querySelector('#tstyle-name').value); ts.querySelector('#tstyle-name').value = ''; }
    save('vectorize.textStyles', store.textStyles.peek()); renderTextStyles(); onChange();
  });
  renderTextStyles();

  // ---- Symbols --------------------------------------------------------
  const sy = section(host, 'symbols-panel', 'Symbols', 'Reusable art',
    `<div class="custom-swatch-create"><input id="symbol-name" type="text" maxlength="32" placeholder="Symbol name" aria-label="Symbol name" /><button type="button" class="ui-button" id="symbol-add" title="Make a symbol from the selection">New</button></div><div id="symbol-list" class="library-grid"></div><div class="property-row"><button type="button" class="ui-button" id="symbol-break">Break link</button></div>`);
  const renderSymbols = () => {
    sy.querySelector('#symbol-list').innerHTML = store.symbols.peek().map((item) =>
      `<div class="library-item" data-id="${esc(item.id)}"><button type="button" class="library-thumb symbol-thumb" data-place="${esc(item.id)}" title="Place ${esc(item.name)}">◆</button><span class="library-name">${esc(item.name)}</span><button type="button" class="mini-icon-button" data-redefine="${esc(item.id)}" title="Redefine from selection" aria-label="Redefine ${esc(item.name)}">↻</button><button type="button" class="mini-icon-button" data-remove-symbol="${esc(item.id)}" aria-label="Delete ${esc(item.name)}">×</button></div>`).join('') || '<p class="muted">Select artwork and press New.</p>';
  };
  sy.addEventListener('click', (event) => {
    const place = event.target.closest('[data-place]'), redefine = event.target.closest('[data-redefine]'), remove = event.target.closest('[data-remove-symbol]');
    if (place) store.placeSymbol(place.dataset.place);
    if (redefine) store.redefineSymbol(redefine.dataset.redefine);
    if (remove) store.removeSymbol(remove.dataset.removeSymbol);
    if (event.target.id === 'symbol-add') { store.makeSymbol(sy.querySelector('#symbol-name').value); sy.querySelector('#symbol-name').value = ''; }
    if (event.target.id === 'symbol-break') store.breakSymbolLink();
    saveSymbols(); renderSymbols(); onChange();
  });
  renderSymbols();

  // ---- Recolor Artwork + Color Guide ---------------------------------
  const rc = section(host, 'recolor-panel', 'Recolor Artwork', 'Selection or whole document',
    `<div id="recolor-list" class="recolor-list"></div>
     <div class="transform-grid fur-grid"><label class="property-field"><span>Hue</span><input id="recolor-hue" type="range" min="-180" max="180" value="0" /></label>
     <label class="property-field"><span>Sat</span><input id="recolor-sat" type="range" min="-100" max="100" value="0" /></label>
     <label class="property-field"><span>Light</span><input id="recolor-light" type="range" min="-100" max="100" value="0" /></label></div>
     <div class="property-row"><button type="button" class="ui-button" id="recolor-refresh">Refresh colours</button><button type="button" class="ui-button" id="recolor-apply">Apply</button></div>
     <div class="section-heading"><h3>Color Guide</h3><select id="guide-rule" class="compact-select"><option>complementary</option><option>analogous</option><option>triadic</option><option>split-complementary</option><option>tetradic</option><option>monochromatic</option></select></div>
     <div id="guide-swatches" class="guide-swatches"></div>`);
  const initial = new Map();
  const renderRecolor = () => {
    const colors = store.artworkColors();
    initial.clear();
    colors.forEach((c) => initial.set(c, c));
    rc.querySelector('#recolor-list').innerHTML = colors.map((c, i) => `<label class="recolor-row"><span class="recolor-from" style="background:${esc(c)}"></span>→<input type="color" data-from="${esc(c)}" value="${esc(c)}" aria-label="Replace ${esc(c)}" /></label>`).join('') || '<p class="muted">No colours found.</p>';
    const base = store.currentStyle.peek().fill || colors[0] || '#4f8ef7';
    rc.querySelector('#guide-swatches').innerHTML = store.colorGuide(base, rc.querySelector('#guide-rule').value).map((c) => `<button type="button" class="guide-swatch" data-guide="${esc(c)}" style="background:${esc(c)}" title="${esc(c)} · ${cmykText(c)}" aria-label="Use ${esc(c)}"></button>`).join('');
  };
  rc.addEventListener('click', (event) => {
    if (event.target.id === 'recolor-refresh') renderRecolor();
    if (event.target.id === 'recolor-apply') {
      const map = {};
      rc.querySelectorAll('[data-from]').forEach((input) => { if (input.value.toLowerCase() !== input.dataset.from.toLowerCase()) map[input.dataset.from] = input.value; });
      store.recolorArtwork({ map, hue: Number(rc.querySelector('#recolor-hue').value), saturation: Number(rc.querySelector('#recolor-sat').value), lightness: Number(rc.querySelector('#recolor-light').value) });
      ['#recolor-hue', '#recolor-sat', '#recolor-light'].forEach((q) => { rc.querySelector(q).value = 0; });
      onChange(); renderRecolor();
    }
    const guide = event.target.closest('[data-guide]');
    if (guide) { store.patchSelectedStyle({ fill: guide.dataset.guide }); onChange(); }
  });
  rc.querySelector('#guide-rule').addEventListener('change', renderRecolor);
  renderRecolor();

  // ---- Patterns -------------------------------------------------------
  const pt = section(host, 'patterns-panel', 'Patterns', 'Fill the selection',
    `<div class="library-grid" id="pattern-presets">${['dots', 'stripes', 'grid', 'checker', 'crosshatch'].map((t) => `<button type="button" class="library-item" data-pattern="${t}"><span class="library-thumb pattern-thumb">${t}</span></button>`).join('')}</div>
     <div class="transform-grid fur-grid"><label class="property-field"><span>Size</span><input id="pattern-size" type="number" min="2" max="500" value="14" /></label>
     <label class="property-field"><span>Angle</span><input id="pattern-angle" type="number" min="-180" max="180" value="0" /></label>
     <label class="property-field"><span>Weight</span><input id="pattern-weight" type="number" min="0.05" max="1" step="0.05" value="0.3" /></label>
     <label class="property-field"><span>Ink</span><input id="pattern-color" type="color" value="#1f2937" /></label>
     <label class="property-field"><span>Paper</span><input id="pattern-bg" type="color" value="#ffffff" /></label></div>
     <div class="property-row"><button type="button" class="ui-button" id="pattern-make">Make pattern from selection</button><button type="button" class="ui-button" id="pattern-remove">Remove pattern</button></div>`);
  pt.addEventListener('click', (event) => {
    const preset = event.target.closest('[data-pattern]');
    if (preset) {
      store.setPatternFill({ type: preset.dataset.pattern, size: Number(pt.querySelector('#pattern-size').value), angle: Number(pt.querySelector('#pattern-angle').value),
        thickness: Number(pt.querySelector('#pattern-weight').value), color: pt.querySelector('#pattern-color').value, background: pt.querySelector('#pattern-bg').value });
      onChange();
    }
    if (event.target.id === 'pattern-make') { store.makePatternFromSelection(); onChange(); return; }
    if (event.target.id === 'pattern-remove') { store.setPatternFill(null); onChange(); }
  });

  // ---- Brushes ----------------------------------------------------------
  const br = section(host, 'brushes-panel', 'Brushes', 'Paintbrush / Pencil presets',
    `<div class="library-grid" id="brush-presets">${store.BRUSH_PRESETS.map((b) => `<button type="button" class="library-item" data-brush="${b.id}" title="${esc(b.name)}"><span class="library-thumb brush-thumb">${esc(b.name)}</span></button>`).join('')}</div>
     <div class="transform-grid fur-grid"><label class="property-field"><span>Spacing</span><input id="scatter-spacing" type="number" min="2" max="500" value="24" /></label>
     <label class="property-field"><span>Size</span><input id="scatter-size" type="number" min="1" max="500" value="8" /></label>
     <label class="property-field"><span>Jitter</span><input id="scatter-jitter" type="number" min="0" max="1" step="0.1" value="0.4" /></label></div>
     <div class="property-row"><button type="button" class="ui-button" id="scatter-apply" title="Select a path (and optionally a stamp shape)">Scatter along path</button></div>
     <div class="transform-grid fur-grid"><label class="property-field"><span>Bristles</span><input id="bristle-count" type="number" min="2" max="120" value="24" /></label>
     <label class="property-field"><span>Width</span><input id="bristle-width" type="number" min="2" max="400" value="24" /></label>
     <label class="property-field"><span>Dry</span><input id="bristle-dry" type="number" min="0" max="1" step="0.1" value="0.3" /></label></div>
     <div class="property-row"><button type="button" class="ui-button" id="bristle-apply" title="Select an open path">Bristle brush</button></div>
     <div class="transform-grid fur-grid"><label class="property-field"><span>Tile</span><input id="art-tile" type="number" min="4" max="500" value="60" /></label>
     <label class="property-field"><span>Thickness</span><input id="art-thickness" type="number" min="0.1" max="5" step="0.1" value="1" /></label></div>
     <div class="property-row"><button type="button" class="ui-button" id="art-stretch" title="Select an open path and an artwork shape">Art brush</button><button type="button" class="ui-button" id="art-tile-apply">Pattern brush</button></div>`);
  br.addEventListener('click', (event) => {
    const brush = event.target.closest('[data-brush]');
    if (brush) { store.applyBrush(brush.dataset.brush); onChange(); }
    if (event.target.id === 'art-stretch' || event.target.id === 'art-tile-apply') {
      store.brushAlongPath({ mode: event.target.id === 'art-stretch' ? 'stretch' : 'tile', tileLength: Number(br.querySelector('#art-tile').value), thickness: Number(br.querySelector('#art-thickness').value) });
      onChange();
    }
    if (event.target.id === 'bristle-apply') {
      store.bristleBrushSelected({ bristles: Number(br.querySelector('#bristle-count').value), width: Number(br.querySelector('#bristle-width').value), dryness: Number(br.querySelector('#bristle-dry').value), seed: Math.floor(Math.random() * 1e6) });
      onChange();
    }
    if (event.target.id === 'scatter-apply') {
      store.scatterAlongPath({ spacing: Number(br.querySelector('#scatter-spacing').value), size: Number(br.querySelector('#scatter-size').value), sizeJitter: Number(br.querySelector('#scatter-jitter').value) });
      onChange();
    }
  });

  // ---- Freeform gradient -------------------------------------------------
  const spots = [[0.2, 0.2, '#ff7a59'], [0.8, 0.25, '#ffd166'], [0.25, 0.8, '#4f8ef7'], [0.8, 0.8, '#7b5cff']];
  const fg = section(host, 'freeform-panel', 'Freeform Gradient', 'Four colour points over the selected shape',
    `<div class="property-row">${spots.map(([, , c], i) => `<input type="color" class="ff-color" data-i="${i}" value="${c}" aria-label="Colour point ${i + 1}" />`).join('')}</div>
     <div class="property-row"><button type="button" class="ui-button" id="freeform-apply">Apply</button></div>`);
  fg.addEventListener('click', (event) => {
    if (event.target.id !== 'freeform-apply') return;
    store.freeformGradientSelected(spots.map(([x, y], i) => ({ x, y, color: fg.querySelector(`.ff-color[data-i="${i}"]`).value })));
    onChange();
  });

  // ---- Distort & Shaper ------------------------------------------------------
  const ds = section(host, 'distort-panel', 'Distort & Shaper', 'Envelope presets, rough-to-clean shapes',
    `<div class="property-row"><select id="envelope-type" class="compact-select">${['arc', 'arch', 'bulge', 'wave', 'flag', 'twist', 'squeeze'].map((t) => `<option>${t}</option>`).join('')}</select>
     <input id="envelope-amount" type="number" min="-1" max="1" step="0.1" value="0.5" aria-label="Bend" /></div>
     <div class="property-row"><label class="property-row"><span>Mesh grid</span><input id="mesh-grid" type="number" min="1" max="8" value="3" aria-label="Mesh grid cells" /></label><button type="button" class="ui-button" id="mesh-tool" title="Switch to the Envelope Mesh tool, then drag grid points">Mesh tool</button></div>
     <div class="property-row"><button type="button" class="ui-button" id="envelope-apply">Envelope distort</button><button type="button" class="ui-button" id="envelope-release">Release</button><button type="button" class="ui-button" id="envelope-expand">Expand</button><button type="button" class="ui-button" id="shaper-apply" title="Turn rough strokes into clean shapes">Shaper</button></div>`);
  ds.addEventListener('click', (event) => {
    if (event.target.id === 'envelope-apply') { store.envelopeDistortSelected(ds.querySelector('#envelope-type').value, Number(ds.querySelector('#envelope-amount').value)); onChange(); }
    if (event.target.id === 'mesh-tool') { store.setMeshGrid(Number(ds.querySelector('#mesh-grid').value)); store.setActiveTool('envelopeMesh'); onChange(); }
    if (event.target.id === 'envelope-release') { store.releaseEnvelopeSelected(); onChange(); }
    if (event.target.id === 'envelope-expand') { store.expandEnvelopeSelected(); onChange(); }
    if (event.target.id === 'shaper-apply') { store.shaperConvertSelected(); onChange(); }
  });

  // ---- Effects ---------------------------------------------------------------
  const fx = section(host, 'effects-panel', 'Effects', 'Glow, colour adjust, grain',
    `<div class="transform-grid fur-grid"><label class="property-field"><span>Glow</span><input id="fx-glow-radius" type="number" min="0" max="200" value="12" /></label>
     <label class="property-field"><span>Glow ink</span><input id="fx-glow-color" type="color" value="#ffd24a" /></label>
     <label class="property-field"><span>Grain</span><input id="fx-grain" type="number" min="0" max="1" step="0.05" value="0.3" /></label>
     <label class="property-field"><span>Gray</span><input id="fx-gray" type="number" min="0" max="1" step="0.1" value="0" /></label>
     <label class="property-field"><span>Sepia</span><input id="fx-sepia" type="number" min="0" max="1" step="0.1" value="0" /></label>
     <label class="property-field"><span>Bright</span><input id="fx-bright" type="number" min="0" max="3" step="0.1" value="1" /></label>
     <label class="property-field"><span>Contrast</span><input id="fx-contrast" type="number" min="0" max="3" step="0.1" value="1" /></label>
     <label class="property-field"><span>Satur.</span><input id="fx-sat" type="number" min="0" max="4" step="0.1" value="1" /></label>
     <label class="property-field"><span>Hue</span><input id="fx-hue" type="number" min="-360" max="360" step="5" value="0" /></label></div>
     <div class="property-row"><button type="button" class="ui-button" id="fx-glow-apply">Glow</button><button type="button" class="ui-button" id="fx-grain-apply">Grain</button><button type="button" class="ui-button" id="fx-adjust-apply">Colour adjust</button><button type="button" class="ui-button" id="fx-clear">Clear effects</button></div>`);
  fx.addEventListener('click', (event) => {
    const n = (sel) => Number(fx.querySelector(sel).value);
    const id = event.target.id;
    if (id === 'fx-glow-apply') store.setEffect('glow', { radius: n('#fx-glow-radius'), color: fx.querySelector('#fx-glow-color').value, opacity: 0.85 });
    else if (id === 'fx-grain-apply') store.setEffect('grain', { amount: n('#fx-grain'), size: 1 });
    else if (id === 'fx-adjust-apply') store.setEffect('adjust', { grayscale: n('#fx-gray'), sepia: n('#fx-sepia'), brightness: n('#fx-bright'), contrast: n('#fx-contrast'), saturate: n('#fx-sat'), hue: n('#fx-hue') });
    else if (id === 'fx-clear') { for (const name of ['glow', 'grain', 'adjust']) store.setEffect(name, null); }
    else return;
    onChange();
  });

  return { refreshRecolor: renderRecolor, section: (id, title, hint, body) => section(host, id, title, hint, body), esc };
}
