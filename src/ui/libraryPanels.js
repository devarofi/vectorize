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

  return { section: (id, title, hint, body) => section(host, id, title, hint, body), esc };
}
