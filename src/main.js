import * as store from './store/editorStore.js';
import { SvgRenderer } from './engine/renderer.js';
import { InteractionController } from './engine/interactions.js';
import { createRouter } from './app/router.js';
import { createDocument, createRect, createEllipse, createLine, createPath } from './core/document.js';
import { nextId } from './core/id.js';
import { toolFamilies, findTool, currentToolOfFamily, toolFamilyOf } from './engine/toolCatalog.js';
import { buildContextualActions, selectionDescriptor } from './engine/contextualActions.js';
import './styles.css';

const app = document.querySelector('#app');
let renderer;
let interactions;
let resizeObserver;
let renderQueued = false;

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (renderer) renderer.render();
    updatePanels();
  });
}

/* Render-scoped listeners are tracked so re-entering the editor route      */
/* never stacks duplicate document/window handlers.                        */
let renderDisposers = [];
function addRenderListener(target, type, fn, opts) {
  target.addEventListener(type, fn, opts);
  renderDisposers.push(() => target.removeEventListener(type, fn, opts));
}
function removeRenderListeners() {
  renderDisposers.forEach((dispose) => dispose());
  renderDisposers = [];
}

/* DOM-content signatures so updatePanels rebuilds taskbar/layer rows only    */
/* when their model changed (stable nodes keep in-flight clicks and focus).   */
let lastLayerListHtml = '';
let lastTaskbarHtml = '';

/* Open flyout entries of the current editor render (module scope so        */
/* updatePanels can keep menu content in sync with the current tool).       */
let flyoutMenus = [];

/**
 * Rebind each family's current-tool button to the tool it represents
 * (active tool, then the remembered subtool) and refresh its flyout menu.
 * Runs synchronously on tool activation so the DOM never shows two buttons
 * for the same tool.
 */
function syncFamilyTools() {
  const activeTool = store.activeTool.peek();
  for (const family of toolFamilies) {
    const button = document.querySelector(`[data-family-current="${family.id}"]`);
    const currentId = currentToolOfFamily(family, activeTool, toolMemory[family.id]);
    if (button && button.dataset.toolId !== currentId) {
      button.outerHTML = currentToolButtonHtml(family, findTool(currentId));
      const entry = flyoutMenus.find((item) => item.family.id === family.id);
      if (entry?.menu.hidden) entry.rebuild();
    }
    const flyout = document.querySelector(`[data-family-flyout="${family.id}"]`);
    if (flyout) flyout.classList.toggle('family-active', toolFamilyOf(activeTool) === family);
  }
}

/* ------------------------------------------------------------------ */
/* Compact tool rail                                                    */
/*                                                                     */
/* One "current tool" button per family plus an accessible flyout with  */
/* the remaining tools. Planned tools are disabled flyout entries with  */
/* an explanation. The last tool chosen from a flyout is remembered for */
/* the editor session (sessionStorage — per browser tab, survives       */
/* reload, cleared when the tab closes).                                */
/* ------------------------------------------------------------------ */

const TOOL_MEMORY_KEY = 'vectorize.tool-memory';

function loadToolMemory() {
  try { return JSON.parse(sessionStorage.getItem(TOOL_MEMORY_KEY)) || {}; } catch { return {}; }
}
function saveToolMemory(memory) {
  try { sessionStorage.setItem(TOOL_MEMORY_KEY, JSON.stringify(memory)); } catch { /* storage unavailable */ }
}

const toolMemory = loadToolMemory();

function currentToolButtonHtml(family, tool) {
  const planned = tool.status !== 'ready';
  const shortcut = tool.shortcut && !planned ? `<small>${escapeHtml(tool.shortcut)}</small>` : '';
  const title = planned ? `${tool.label} — not implemented yet` : `${tool.label}${tool.shortcut ? ` (${tool.shortcut})` : ''}`;
  const data = planned ? 'data-feature-tool' : `data-tool="${tool.id}"`;
  return `<button class="tool-button" type="button" ${data} data-family-current="${family.id}" data-tool-id="${tool.id}" ${planned ? 'disabled aria-disabled="true"' : ''} title="${escapeHtml(title)}" aria-label="${escapeHtml(tool.label)}"><span class="tool-glyph">${escapeHtml(tool.glyph)}</span>${shortcut}</button>`;
}

function flyoutItemHtml(tool, activeToolId) {
  if (tool.status !== 'ready') {
    return `<button type="button" class="tool-flyout-item planned" data-feature-tool data-flyout-item="${tool.id}" role="menuitem" aria-disabled="true" title="${escapeHtml(tool.label)} — not implemented yet"><span class="tool-flyout-glyph">${escapeHtml(tool.glyph)}</span><span>${escapeHtml(tool.label)}</span><span class="tool-flyout-note">planned</span></button>`;
  }
  return `<button type="button" class="tool-flyout-item" data-tool="${tool.id}" data-flyout-item="${tool.id}" role="menuitemradio" aria-checked="${String(tool.id === activeToolId)}" title="${escapeHtml(tool.label)}${tool.shortcut ? ` (${escapeHtml(tool.shortcut)})` : ''}"><span class="tool-flyout-glyph">${escapeHtml(tool.glyph)}</span><span>${escapeHtml(tool.label)}</span><kbd>${escapeHtml(tool.shortcut)}</kbd></button>`;
}

function toolFamilyHtml(family) {
  const currentId = currentToolOfFamily(family, store.activeTool.peek(), toolMemory[family.id]);
  const current = findTool(currentId) || family.tools[0];
  const trigger = family.tools.length > 1
    ? `<div class="tool-flyout-container" data-family-flyout="${family.id}">
        <button type="button" class="tool-flyout-trigger" data-family-trigger="${family.id}" aria-haspopup="menu" aria-expanded="false" aria-label="More ${escapeHtml(family.label)} tools" title="More ${escapeHtml(family.label)} tools">···</button>
        <div class="tool-flyout-menu" role="menu" aria-label="${escapeHtml(family.label)} tools" data-family-menu="${family.id}" hidden></div>
      </div>`
    : '';
  return `<div class="tool-family" data-family="${family.id}">
      <div class="tool-group" aria-label="${escapeHtml(family.label)} tools">${currentToolButtonHtml(family, current)}</div>${trigger}
    </div>`;
}

function toolRailHtml() {
  return toolFamilies.map((family, index) =>
    `${index ? '<div class="tool-divider"></div>' : ''}${toolFamilyHtml(family)}`
  ).join('');
}

function renderEditor() {
  interactions?.dispose();
  resizeObserver?.disconnect();
  removeRenderListeners();
    app.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <a class="brand" href="/editor" aria-label="Vectorize home"><span class="brand-mark">V</span><span>Vectorize</span></a>
        <div class="document-name">Untitled document <span class="unsaved-dot" title="Unsaved changes"></span></div>
        <nav class="main-menu" aria-label="Main menu">
          <button type="button" data-menu="File">File</button><button type="button" data-menu="Edit">Edit</button><button type="button" data-menu="Object">Object</button>
          <button type="button" data-menu="Type">Type</button><button type="button" data-menu="Select">Select</button><button type="button" data-menu="Effect">Effect</button>
          <button type="button" data-menu="View">View</button><button type="button" data-menu="Window">Window</button><button type="button" data-menu="Help">Help</button>
          <div id="menu-popover" class="menu-popover" hidden></div>
        </nav>
        <div class="top-actions">
          <button class="ui-button" id="undo" title="Undo (Ctrl+Z)">↶ <span>Undo</span></button>
          <button class="ui-button" id="redo" title="Redo (Ctrl+Y)">↷ <span>Redo</span></button>
          <button class="ui-button primary" id="fit">Fit canvas</button>
        </div>
      </header>
      <main class="workspace">
        <aside class="tool-rail" aria-label="Illustration tools">
          ${toolRailHtml()}
          <div class="tool-footer">
            <button type="button" class="color-swatch-button" data-action="none-fill" title="Set fill to none"><span class="swatch-fill"></span><span class="swatch-stroke"></span></button>
            <button type="button" class="tool-button tool-footer-button" data-action="default-colors" title="Default fill and stroke">↺</button>
            <button type="button" class="tool-button tool-footer-button" data-action="swap-colors" title="Swap fill and stroke">⇄</button>
          </div>
        </aside>        </aside>
        <input id="open-document-input" type="file" accept=".json,.vectorize.json,application/json" hidden />
        <input id="open-svg-input" type="file" accept=".svg,image/svg+xml" hidden />
        <section class="canvas-area" aria-label="Drawing canvas">
          <div class="canvas-meta"><span>ARTBOARD · 1280 × 800</span><span id="zoom-label">100%</span></div>
          <section class="contextual-taskbar" id="contextual-taskbar" aria-label="Contextual actions">
            <div class="contextual-summary" id="contextual-summary" aria-live="polite">Selection Tool · Choose an object to see actions</div>
            <div class="contextual-actions" id="contextual-actions"></div>
          </section>
          <div class="canvas-wrap"><svg id="editor-canvas" role="img" aria-label="Vector artwork canvas"></svg></div>
          <footer class="statusbar"><span id="status-text">Ready</span><span id="object-count">0 objects</span></footer>
        </section>
        <aside class="inspector" aria-label="Properties and document panels">
          <div class="inspector-tabs" role="tablist" aria-label="Right panels">
            <button type="button" class="inspector-tab active" role="tab" aria-selected="true" data-panel-tab="properties">Properties</button>
            <button type="button" class="inspector-tab" role="tab" aria-selected="false" data-panel-tab="layers">Layers</button>
            <button type="button" class="inspector-tab" role="tab" aria-selected="false" data-panel-tab="assets">Assets</button>
          </div>
          <div class="inspector-scroll">
            <section class="panel-section selection-summary">
              <div class="section-heading"><h2>Properties</h2><span class="context-pill" id="selection-kind">Document</span></div>
              <p class="muted" id="selection-hint">No selection. Select an object to inspect its properties.</p>
            </section>

            <section class="panel-section selection-properties" id="object-properties">
              <div class="section-heading"><h3>Transform</h3><button class="panel-more" type="button" title="More transform options" disabled>···</button></div>
              <div class="transform-grid">
                <label class="property-field"><span>X</span><input id="prop-x" data-transform="x" type="number" step="any" value="—" disabled /></label>
                <label class="property-field"><span>Y</span><input id="prop-y" data-transform="y" type="number" step="any" value="—" disabled /></label>
                <label class="property-field"><span>W</span><input id="prop-width" data-transform="width" type="number" min="0" step="any" value="—" disabled /></label>
                <label class="property-field"><span>H</span><input id="prop-height" data-transform="height" type="number" min="0" step="any" value="—" disabled /></label>
              </div>
              <div class="property-row"><label for="prop-rotation">Rotation</label><input id="prop-rotation" class="compact-number" type="number" step="any" value="0" /></div>
              <div class="icon-action-grid transform-actions"><button type="button" data-reflect="horizontal" title="Flip horizontal">⇋</button><button type="button" data-reflect="vertical" title="Flip vertical">⇵</button></div>
              <div class="property-inline-row"><button type="button" class="mini-icon-button" title="Constrain proportions (not implemented)" disabled>↔</button><span class="muted">Constrain proportions</span><button type="button" class="mini-icon-button" title="More transform options (not implemented)" disabled>⌗</button></div>
              <div class="property-row" id="corner-radius-row" hidden><label for="prop-corner-radius">Corner radius</label><input id="prop-corner-radius" class="compact-number" type="number" min="0" step="any" value="0" /></div>
            </section>

            <section class="panel-section selection-properties" id="appearance-properties">
              <div class="section-heading"><h3>Appearance</h3><button class="panel-more" type="button" title="More appearance options" disabled>···</button></div>
              <div class="appearance-row">
                <label class="appearance-label" for="fill-color"><span class="appearance-chip fill-chip">F</span>Fill</label>
                <div class="appearance-control color-field"><input id="fill-color" type="color" value="#4f8ef7" /><span id="fill-value">#4F8EF7</span></div>
              </div>
              <div class="appearance-row">
                <label class="appearance-label" for="stroke-color"><span class="appearance-chip stroke-chip">S</span>Stroke</label>
                <div class="appearance-control color-field"><input id="stroke-color" type="color" value="#1e3a8a" /><span id="stroke-value">#1E3A8A</span></div>
              </div>
              <div class="appearance-row">
                <label class="appearance-label" for="prop-opacity">Opacity</label>
                <div class="appearance-control"><input id="prop-opacity" class="compact-number" type="number" min="0" max="100" step="1" value="100" /><span class="muted">%</span></div>
              </div>
            </section>

            <section class="panel-section selection-properties" id="stroke-properties">
              <div class="section-heading"><h3>Stroke</h3><button class="panel-more" type="button" title="More stroke options" disabled>···</button></div>
              <div class="property-row"><label for="prop-stroke-width">Weight</label><input id="prop-stroke-width" class="compact-number" type="number" min="0" step="any" value="2" /></div>
              <div class="property-row"><label for="prop-linecap">Cap</label><select id="prop-linecap" class="compact-select"><option value="butt">Butt</option><option value="round">Round</option><option value="square">Projecting</option><option value="mixed" disabled>Mixed</option></select></div>
              <div class="property-row"><label for="prop-linejoin">Join</label><select id="prop-linejoin" class="compact-select"><option value="miter">Miter</option><option value="round">Round</option><option value="bevel">Bevel</option><option value="mixed" disabled>Mixed</option></select></div>
              <div class="property-row"><label for="prop-dash">Dash</label><input id="prop-dash" class="compact-number" type="text" placeholder="e.g. 8 4" /></div>
              <div class="property-row"><span>Profile</span><span class="muted">Uniform</span></div>
            </section>

            <section class="panel-section selection-properties" id="align-properties">
              <div class="section-heading"><h3>Align</h3><button class="panel-more" type="button" title="More alignment options" disabled>···</button></div>
              <div class="icon-action-grid">
                <button type="button" data-align="left" title="Align left">⇤</button><button type="button" data-align="center-x" title="Horizontal center">↔</button><button type="button" data-align="right" title="Align right">⇥</button>
                <button type="button" data-align="top" title="Align top">⇡</button><button type="button" data-align="center-y" title="Vertical center">↕</button><button type="button" data-align="bottom" title="Align bottom">⇣</button>
              </div>
              <div class="property-row"><span>Align to</span><span class="muted">Selection bounds</span></div>
              <div class="icon-action-grid distribute-grid">
                <button type="button" data-distribute="x" title="Distribute horizontal spacing">⇹</button><button type="button" data-distribute="y" title="Distribute vertical spacing">⇳</button><button type="button" data-distribute="x" title="Distribute horizontal spacing">☷</button>
              </div>
            </section>

            <section class="panel-section selection-properties" id="pathfinder-properties">
              <div class="section-heading"><h3>Pathfinder</h3><button class="panel-more" type="button" title="More pathfinder options" disabled>···</button></div>
              <div class="icon-action-grid pathfinder-grid">
                <button type="button" title="Unite — Boolean path engine pending" disabled>◧</button><button type="button" title="Minus front — Boolean path engine pending" disabled>◩</button><button type="button" title="Intersect — Boolean path engine pending" disabled>◪</button><button type="button" title="Exclude — Boolean path engine pending" disabled>▧</button>
              </div>
            </section>

            <section class="panel-section selection-properties" id="color-properties">
              <div class="section-heading"><h3>Color</h3><button class="panel-more" type="button" title="More color options" disabled>···</button></div>
              <div class="color-spectrum" aria-label="Color spectrum preview"></div>
              <div class="property-row"><span>Color mode</span><span class="muted">RGB · HEX input</span></div>
            </section>

            <section class="panel-section selection-properties" id="gradient-properties">
              <div class="section-heading"><h3>Gradient</h3><button class="panel-more" type="button" title="More gradient options" disabled>···</button></div>
              <div class="gradient-preview" id="gradient-preview"></div>
              <div class="property-row"><label for="prop-gradient-type">Type</label><select id="prop-gradient-type" class="compact-select"><option value="solid">Solid</option><option value="linear">Linear</option><option value="radial">Radial</option><option value="mixed" disabled>Mixed</option></select></div>
              <div class="property-row"><label for="prop-gradient-angle">Angle</label><input id="prop-gradient-angle" class="compact-number" type="number" min="-360" max="360" step="1" value="0" /></div>
            </section>

            <section class="panel-section selection-properties" id="transparency-properties">
              <div class="section-heading"><h3>Transparency</h3></div>
              <div class="property-row"><span>Opacity</span><span id="opacity-summary" class="muted">100%</span></div>
              <div class="property-row"><label for="prop-blend">Blend mode</label><select id="prop-blend" class="compact-select"><option value="normal">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option><option value="overlay">Overlay</option><option value="darken">Darken</option><option value="lighten">Lighten</option><option value="color-dodge">Color Dodge</option><option value="color-burn">Color Burn</option><option value="difference">Difference</option><option value="exclusion">Exclusion</option><option value="mixed" disabled>Mixed</option></select></div>
              <div class="property-row"><span>Isolate blending</span><span class="muted">Off</span></div>
            </section>

            <section class="panel-section selection-properties" id="type-properties">
              <div class="section-heading"><h3>Character &amp; Paragraph</h3><button class="panel-more" type="button" title="More typography options" disabled>···</button></div>
              <div class="fake-select type-family">Arial <span>⌄</span></div>
              <div class="transform-grid type-controls">
                <label class="property-field"><span>Size</span><input type="text" value="12 pt" disabled /></label>
                <label class="property-field"><span>Leading</span><input type="text" value="Auto" disabled /></label>
                <label class="property-field"><span>Tracking</span><input type="text" value="0" disabled /></label>
                <label class="property-field"><span>Kerning</span><input type="text" value="Auto" disabled /></label>
              </div>
              <div class="icon-action-grid"><button type="button" title="Align left">☰</button><button type="button" title="Align center">≡</button><button type="button" title="Align right">☷</button></div>
            </section>

            <section class="panel-section document-properties" id="document-properties">
              <div class="section-heading"><h3>Document</h3><span class="muted">Artboard 1</span></div>
              <div class="property-row"><label for="document-width">Width</label><input id="document-width" class="compact-number" type="number" min="1" max="100000" step="1" value="1280" /></div>
              <div class="property-row"><label for="document-height">Height</label><input id="document-height" class="compact-number" type="number" min="1" max="100000" step="1" value="800" /></div>
              <div class="property-row"><span>Units</span><span class="muted">Pixels</span></div>
            </section>

            <section class="panel-section">
              <div class="section-heading"><h3>Quick Actions</h3></div>
              <div class="quick-action-grid">
                <button type="button" data-action="duplicate">Duplicate</button><button type="button" data-action="front">Bring front</button>
                <button type="button" data-action="back">Send back</button><button type="button" data-action="delete">Delete</button>
              </div>
            </section>
            <section class="inspector-page" id="panel-layers" hidden>
              <div class="panel-section">
                <div class="section-heading"><h3>Layers</h3><button type="button" class="mini-icon-button" id="add-layer" title="Add layer">＋</button></div>
                <div id="layer-list" class="layer-list"></div>
              </div>
            </section>
            <section class="inspector-page" id="panel-assets" hidden>
              <div class="panel-section">
                <div class="section-heading"><h3>Quick Assets</h3><span class="muted">Click to add</span></div>
                <div class="asset-grid">
                  <button type="button" data-asset="rect"><span class="asset-thumb asset-rect"></span>Rectangle</button>
                  <button type="button" data-asset="ellipse"><span class="asset-thumb asset-ellipse"></span>Ellipse</button>
                  <button type="button" data-asset="line"><span class="asset-thumb asset-line"></span>Line</button>
                  <button type="button" data-asset="star"><span class="asset-thumb asset-star">☆</span>Star</button>
                </div>
              </div>
            </section>
          </div>
        </aside>
      </main>
    </div>`;

  const svg = document.querySelector('#editor-canvas');
  renderer = new SvgRenderer({ svg, store });
  interactions = new InteractionController({ svg, renderer });

  /* ---------------------------------------------------------------- */
  /* Compact toolbar: per-family current tool + accessible flyouts.    */
  /* ---------------------------------------------------------------- */

  flyoutMenus = [];
  for (const family of toolFamilies) {
    const menu = document.querySelector(`[data-family-menu="${family.id}"]`);
    const trigger = document.querySelector(`[data-family-trigger="${family.id}"]`);
    if (!menu || !trigger) continue;

    // The menu lists every family tool except the one the rail button
    // currently shows; planned tools appear as disabled entries.
    const rebuild = () => {
      const currentId = currentToolOfFamily(family, store.activeTool.peek(), toolMemory[family.id]);
      menu.innerHTML = family.tools
        .filter((tool) => tool.id !== currentId)
        .map((tool) => flyoutItemHtml(tool, store.activeTool.peek()))
        .join('');
    };

    const close = (restoreFocus = false) => {
      if (menu.hidden) return;
      menu.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      if (restoreFocus) trigger.focus();
    };

    // Place the menu beside its trigger, flipping sides and clamping into the
    // viewport so narrow windows, touch layouts and zoom never clip it.
    const place = () => {
      menu.style.left = '0px';
      menu.style.top = '0px';
      const margin = 8;
      const triggerRect = trigger.getBoundingClientRect();
      const menuRect = menu.getBoundingClientRect();
      let left = triggerRect.right + margin;
      if (left + menuRect.width > window.innerWidth - margin) {
        left = triggerRect.left - menuRect.width - margin;
      }
      left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - menuRect.width - margin));
      const top = Math.min(Math.max(margin, triggerRect.top), Math.max(margin, window.innerHeight - menuRect.height - margin));
      menu.style.left = `${Math.round(left)}px`;
      menu.style.top = `${Math.round(top)}px`;
    };

    const open = () => {
      flyoutMenus.forEach((entry) => entry.close());
      rebuild();
      menu.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      place();
      const remembered = toolMemory[family.id];
      const preferred = menu.querySelector(`[data-flyout-item="${remembered}"]:not([aria-disabled="true"])`)
        || menu.querySelector('[data-flyout-item]:not([aria-disabled="true"])');
      preferred?.focus();
    };

    flyoutMenus.push({ family, menu, rebuild, close, open });
    rebuild();

    trigger.addEventListener('click', () => (menu.hidden ? open() : close()));

    menu.addEventListener('click', (event) => {
      const item = event.target.closest('[data-flyout-item]');
      if (!item || item.getAttribute('aria-disabled') === 'true') return;
      const toolId = item.dataset.tool;
      if (!toolId) return;
      // Remembered subtool: picking from a flyout rebinds the family's
      // current-tool button for the rest of the editor session.
      toolMemory[family.id] = toolId;
      saveToolMemory(toolMemory);
      close(true);
    });

    menu.addEventListener('keydown', (event) => {
      const items = [...menu.querySelectorAll('[data-flyout-item]:not([aria-disabled="true"])')];
      const current = items.indexOf(document.activeElement);
      let next = current;
      if (event.key === 'ArrowDown') next = (current + 1) % items.length;
      else if (event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = items.length - 1;
      else if (event.key === 'Escape') { event.preventDefault(); close(true); return; }
      else if (event.key === 'Tab') { close(); return; }
      else return;
      event.preventDefault();
      items[next]?.focus();
    });

    // Long-press (touch or mouse, 500 ms) on the family's controls toggles the
    // flyout without activating the pressed tool.
    const familyContainer = trigger.closest('.tool-family');
    let pressTimer = null;
    let longPressed = false;
    familyContainer.addEventListener('pointerdown', (event) => {
      const target = event.target.closest('[data-family-current], [data-family-trigger]');
      if (!target || (event.pointerType === 'mouse' && event.button !== 0)) return;
      longPressed = false;
      clearTimeout(pressTimer);
      pressTimer = setTimeout(() => {
        longPressed = true;
        if (menu.hidden) open(); else close();
      }, 500);
    });
    const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; };
    familyContainer.addEventListener('pointerup', cancelPress);
    familyContainer.addEventListener('pointercancel', cancelPress);
    familyContainer.addEventListener('pointerleave', cancelPress);
    familyContainer.addEventListener('click', (event) => {
      if (!longPressed) return;
      longPressed = false;
      event.preventDefault();
      event.stopPropagation();
    }, true);
    familyContainer.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  addRenderListener(document, 'pointerdown', (event) => {
    if (!event.target.closest('.tool-flyout-container')) flyoutMenus.forEach((entry) => entry.close());
  });
  addRenderListener(document, 'keydown', (event) => {
    if (event.key === 'Escape') flyoutMenus.forEach((entry) => entry.close());
  });
  addRenderListener(window, 'resize', () => flyoutMenus.forEach((entry) => entry.close()));
  addRenderListener(window, 'scroll', () => flyoutMenus.forEach((entry) => entry.close()), true);

  const contextualTaskbar = document.querySelector('#contextual-taskbar');
  contextualTaskbar.addEventListener('click', (event) => {
    const action = event.target.closest('[data-context-command]');
    if (action && !action.disabled) runCommand(action.dataset.contextCommand);
  });

  const menuItems = {
    File: [['New', 'new'], ['Open JSON…', 'open'], ['Import SVG…', 'open-svg'], ['Save JSON', 'save'], ['Export SVG', 'svg'], ['Export PNG (1×)', 'png']],
    Edit: [['Undo', 'undo'], ['Redo', 'redo'], ['Select all', 'select-all'], ['Deselect', 'deselect'], ['Duplicate', 'duplicate'], ['Delete', 'delete']],
    Object: [['Group', 'group'], ['Ungroup', 'ungroup'], ['Bring to front', 'front'], ['Send to back', 'back'], ['Rotate 90°', 'rotate-90'], ['Flip horizontal', 'flip-horizontal'], ['Flip vertical', 'flip-vertical'], ['Align left', 'align-left'], ['Center horizontally', 'align-center-x'], ['Align right', 'align-right'], ['Align top', 'align-top'], ['Center vertically', 'align-center-y'], ['Align bottom', 'align-bottom'], ['Distribute horizontally', 'distribute-x'], ['Distribute vertically', 'distribute-y']],
    Type: [['Create text', 'unsupported-type']],
    Select: [['Select all', 'select-all'], ['Deselect', 'deselect']],
    Effect: [['Effects are not available for current geometry model', 'noop']],
    View: [['Fit artboard', 'fit'], ['Zoom in', 'zoom-in'], ['Zoom out', 'zoom-out']],
    Window: [['Properties panel', 'panel-properties'], ['Layers panel', 'panel-layers'], ['Assets panel', 'panel-assets']],
    Help: [['Keyboard shortcuts', 'shortcuts'], ['Feature support', 'support']],
  };
  const menuPopover = document.querySelector('#menu-popover');
  const runCommand = (command) => {
    const doc = store.doc.peek();
    switch (command) {
      case 'new': if (confirm('Create a new document? Unsaved changes will be lost.')) store.newDocument(); break;
      case 'open': document.querySelector('#open-document-input').click(); break;
      case 'open-svg': document.querySelector('#open-svg-input').click(); break;
      case 'save': downloadFile(`${doc.name || 'vectorize'}.vectorize.json`, JSON.stringify({ format: 'vectorize', version: 1, document: doc }, null, 2), 'application/json'); break;
      case 'svg': downloadFile(`${doc.name || 'vectorize'}.svg`, exportSvg(doc), 'image/svg+xml'); break;
      case 'png': exportPng(doc); break;
      case 'undo': store.undo(); break;
      case 'redo': store.redo(); break;
      case 'select-all': store.selectAll(); break;
      case 'deselect': store.clearSelection(); break;
      case 'duplicate': store.duplicateSelected(); break;
      case 'group': store.groupSelected(); break;
      case 'ungroup': store.ungroupSelected(); break;
      case 'smooth': store.smoothSelectedPaths(); break;
      case 'default-colors': store.patchSelectedStyle({ fill: '#4f8ef7', stroke: '#1e3a8a' }); break;
      case 'swap-colors': store.swapSelectedFillStroke(); break;
      case 'none-fill': store.patchSelectedStyle({ fill: null }); break;
      case 'delete': store.deleteSelected(); break;
      case 'front': store.arrangeSelected('front'); break;
      case 'back': store.arrangeSelected('back'); break;
      case 'rotate-90': store.rotateSelectedBy(90); break;
      case 'flip-horizontal': store.reflectSelected('horizontal'); break;
      case 'flip-vertical': store.reflectSelected('vertical'); break;
      case 'align-left': store.alignSelected('left'); break;
      case 'align-center-x': store.alignSelected('center-x'); break;
      case 'align-right': store.alignSelected('right'); break;
      case 'align-top': store.alignSelected('top'); break;
      case 'align-center-y': store.alignSelected('center-y'); break;
      case 'align-bottom': store.alignSelected('bottom'); break;
      case 'distribute-x': store.distributeSelected('x'); break;
      case 'distribute-y': store.distributeSelected('y'); break;
      case 'fit': store.resetView(); break;
      case 'zoom-in': store.zoom(1.25); break;
      case 'zoom-out': store.zoom(0.8); break;
      case 'panel-properties': switchPanel('properties'); break;
      case 'panel-layers': switchPanel('layers'); break;
      case 'panel-assets': switchPanel('assets'); break;
      case 'shortcuts': alert('V Select · A Direct Selection · R Rectangle · O Ellipse · L Line · P Pen · Ctrl/Cmd+G Group · Ctrl/Cmd+Shift+G Ungroup · Ctrl/Cmd+D Duplicate · Ctrl/Cmd+Shift+] Bring to front · Ctrl/Cmd+Shift+[ Send to back · Ctrl/Cmd+Z Undo · Ctrl/Cmd+Y Redo · Delete Remove'); break;
      case 'support': alert('Implemented: selection, primitive drawing, transform, appearance, layer visibility, arrange, alignment and JSON/SVG export. Other tools are marked in the feature progress document.'); break;
      case 'unsupported-type': alert('Text layout is not implemented yet.'); break;
    }
    menuPopover.hidden = true;
    scheduleRender();
  };
  document.querySelectorAll('[data-panel-tab]').forEach((button) => button.addEventListener('click', () => switchPanel(button.dataset.panelTab)));
  document.querySelectorAll('[data-menu]').forEach((button) => {
    button.addEventListener('click', () => {
      const name = button.dataset.menu;
      const items = menuItems[name] || [];
      menuPopover.innerHTML = items.map(([label, command]) =>
        `<button type="button" class="menu-item" data-command="${command}" ${command === 'noop' || command === 'unsupported-type' ? 'disabled' : ''}>${escapeHtml(label)}</button>`
      ).join('');
      menuPopover.hidden = false;
      menuPopover.style.left = `${button.offsetLeft}px`;
      menuPopover.style.top = `${button.offsetTop + button.offsetHeight}px`;
      menuPopover.querySelectorAll('[data-command]').forEach((item) => item.addEventListener('click', () => runCommand(item.dataset.command)));
    });
  });
  addRenderListener(document, 'pointerdown', (event) => {
    if (!event.target.closest('.main-menu')) menuPopover.hidden = true;
  });
    document.querySelector('#open-document-input').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed.format && (parsed.format !== 'vectorize' || parsed.version !== 1)) {
        throw new Error('Unsupported Vectorize document version');
      }
      store.replaceDocument(parsed.document || parsed);
    } catch (error) {
      alert(`Could not open document: ${error.message}`);
    }
    event.target.value = '';
    scheduleRender();
  });
  document.querySelector('#open-svg-input').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const imported = importSvgDocument(await file.text(), file.name);
      store.replaceDocument(imported.document);
      if (imported.skipped) alert(`Imported ${imported.imported} SVG objects; skipped ${imported.skipped} unsupported or unsafe elements.`);
    } catch (error) {
      alert(`Could not import SVG: ${error.message}`);
    }
    event.target.value = '';
    scheduleRender();
  });
  document.querySelector('#add-layer').addEventListener('click', () => {
    store.addLayer();
    scheduleRender();
  });
  document.querySelectorAll('[data-asset]').forEach((button) => button.addEventListener('click', () => {
    const currentDoc = store.doc.peek();
    const x = currentDoc.width / 2 - 50, y = currentDoc.height / 2 - 35;
    const shape = button.dataset.asset === 'ellipse' ? createEllipse({ x, y, width: 90, height: 70 }) :
      button.dataset.asset === 'line' ? createLine({ x, y }, { x: x + 100, y: y + 60 }) :
      createRect(x, y, 100, 70);
    if (button.dataset.asset === 'star') {
      const points = starPoints(x + 50, y + 40, 38, 17, 5);
      const star = createPath(points, { closed: true }, { fill: '#f5b942', stroke: '#7c4a03', strokeWidth: 2 });
      star.name = 'Star';
      store.addShape(star);
    } else store.addShape(shape);
    switchPanel('properties');
    scheduleRender();
  }));
  document.querySelectorAll('[data-action]').forEach((button) => button.addEventListener('click', () => runCommand(button.dataset.action)));
  document.querySelectorAll('[data-align]').forEach((button) => button.addEventListener('click', () => {
    store.alignSelected(button.dataset.align); scheduleRender();
  }));
  document.querySelectorAll('[data-distribute]').forEach((button) => button.addEventListener('click', () => {
    store.distributeSelected(button.dataset.distribute); scheduleRender();
  }));

  // Rail clicks (current-tool buttons and flyout items) are delegated so
  // dynamically rebound family buttons keep working after updates.
  document.querySelector('.tool-rail').addEventListener('click', (event) => {
    const button = event.target.closest('[data-tool]');
    if (!button) return;
    store.activeTool.value = button.dataset.tool;
    syncFamilyTools();
    scheduleRender();
  });
    document.querySelector('#undo').addEventListener('click', () => { store.undo(); scheduleRender(); });
  document.querySelector('#redo').addEventListener('click', () => { store.redo(); scheduleRender(); });
  document.querySelector('#fit').addEventListener('click', () => { store.resetView(); scheduleRender(); });
  // Inspector edits are committed on change (not every keystroke), so each
  // edit produces one clean Undo/Redo entry.
  document.querySelector('#fill-color').addEventListener('change', (event) => {
    const first = store.getSelectedShapes()[0];
    if (first?.style.fillGradient) {
      const stops = first.style.fillGradient.stops.map((stop, index) =>
        index === 0 ? { ...stop, color: event.target.value } : stop
      );
      store.patchSelectedStyle({ fill: event.target.value, fillGradient: { ...first.style.fillGradient, stops } });
    } else {
      store.patchSelectedStyle({ fill: event.target.value });
    }
    scheduleRender();
  });
  document.querySelector('#stroke-color').addEventListener('change', (event) => {
    store.patchSelectedStyle({ stroke: event.target.value });
    scheduleRender();
  });
  document.querySelector('#prop-opacity').addEventListener('change', (event) => {
    if (event.target.value.trim() === '') return;
    const value = Number(event.target.value);
    if (!Number.isFinite(value)) return;
    store.patchSelectedStyle({ opacity: Math.max(0, Math.min(100, value)) / 100 });
    scheduleRender();
  });
  document.querySelector('#prop-rotation').addEventListener('change', (event) => {
    if (event.target.value.trim() === '') return;
    const value = Number(event.target.value);
    if (!Number.isFinite(value)) return;
    store.setSelectedRotation(value);
    scheduleRender();
  });
  document.querySelectorAll('[data-reflect]').forEach((button) => button.addEventListener('click', () => {
    store.reflectSelected(button.dataset.reflect);
    scheduleRender();
  }));
  document.querySelector('#prop-corner-radius').addEventListener('change', (event) => {
    if (event.target.value.trim() === '') return;
    const value = Number(event.target.value);
    if (!Number.isFinite(value)) return;
    store.setSelectedCornerRadius(Math.max(0, value));
    scheduleRender();
  });
  document.querySelector('#prop-stroke-width').addEventListener('change', (event) => {
    if (event.target.value.trim() === '') return;
    const value = Number(event.target.value);
    if (!Number.isFinite(value)) return;
    store.patchSelectedStyle({ strokeWidth: Math.max(0, value) });
    scheduleRender();
  });
  for (const [selector, key] of [['#prop-linecap', 'strokeLinecap'], ['#prop-linejoin', 'strokeLinejoin'], ['#prop-blend', 'blendMode']]) {
    document.querySelector(selector).addEventListener('change', (event) => {
      store.patchSelectedStyle({ [key]: event.target.value });
      scheduleRender();
    });
  }
  document.querySelector('#prop-gradient-type').addEventListener('change', (event) => {
    const type = event.target.value;
    if (type === 'solid') {
      store.patchSelectedStyle({ fillGradient: null });
    } else {
      const first = store.getSelectedShapes()[0];
      const current = first?.style.fillGradient;
      const stops = current?.stops || [
        { offset: 0, color: first?.style.fill || '#4f8ef7', opacity: 1 },
        { offset: 1, color: '#ffffff', opacity: 1 },
      ];
      store.patchSelectedStyle({ fillGradient: { type, angle: current?.angle || 0, stops } });
    }
    scheduleRender();
  });
  document.querySelector('#prop-gradient-angle').addEventListener('change', (event) => {
    if (event.target.value.trim() === '') return;
    const angle = Math.max(-360, Math.min(360, Number(event.target.value)));
    if (!Number.isFinite(angle)) return;
    const first = store.getSelectedShapes()[0];
    const current = first?.style.fillGradient;
    const stops = current?.stops || [
      { offset: 0, color: first?.style.fill || '#4f8ef7', opacity: 1 },
      { offset: 1, color: '#ffffff', opacity: 1 },
    ];
    store.patchSelectedStyle({ fillGradient: { type: current?.type || 'linear', angle, stops } });
    scheduleRender();
  });
  document.querySelector('#prop-dash').addEventListener('change', (event) => {
    const value = event.target.value.trim().replace(/[^0-9., ]/g, '').replace(/,/g, ' ');
    store.patchSelectedStyle({ strokeDasharray: value || null });
    scheduleRender();
  });
  const updateDocumentSize = () => {
    const width = Number(document.querySelector('#document-width').value);
    const height = Number(document.querySelector('#document-height').value);
    if (Number.isFinite(width) && Number.isFinite(height)) {
      store.setDocumentSize(width, height);
      scheduleRender();
    }
  };
  document.querySelector('#document-width').addEventListener('change', updateDocumentSize);
  document.querySelector('#document-height').addEventListener('change', updateDocumentSize);
  document.querySelectorAll('[data-transform]').forEach((input) => {
    input.addEventListener('change', () => {
      if (input.value.trim() === '') return;
      const value = Number(input.value);
      if (!Number.isFinite(value)) return;
      const bounds = store.selectionBounds();
      if (!bounds) return;
      const next = { ...bounds, [input.dataset.transform]: Math.max(
        input.dataset.transform === 'width' || input.dataset.transform === 'height' ? 0 : -Infinity,
        value
      ) };
      store.setSelectionBounds(next);
      scheduleRender();
    });
  });

  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'wheel']) {
    addRenderListener(svg, type, scheduleRender, { passive: type === 'wheel' });
  }
  for (const type of ['pointermove', 'pointerup', 'keydown', 'keyup']) {
    addRenderListener(window, type, scheduleRender);
  }

    resizeObserver = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect;
    if (!rect) return;
    store.setViewportSize(Math.max(1, rect.width), Math.max(1, rect.height));
    scheduleRender();
  });
  resizeObserver.observe(document.querySelector('.canvas-wrap'));

  store.resetView();
  renderer.render();
  updatePanels();
}

function updatePanels() {
  if (!document.querySelector('.app-shell')) return;
  const selected = store.selection.peek();
  const shapes = store.getSelectedShapes();
  const count = store.objectCount.value;
  document.querySelector('#object-count').textContent = `${count} ${count === 1 ? 'object' : 'objects'}`;
  document.querySelector('.document-name').firstChild.textContent = store.doc.peek().name || 'Untitled';
  document.querySelector('.canvas-meta span').textContent = `ARTBOARD · ${store.doc.peek().width} × ${store.doc.peek().height}`;
  const layerList = document.querySelector('#layer-list');
  if (layerList) {
    const documentLayers = store.doc.peek().layers;
    const visibleLayerCount = documentLayers.filter((layer) => layer.visible).length;
    const renderObjectNode = (node, depth = 0) => {
      const isGroup = node.kind === 'group';
      const children = isGroup ? (node.children || []).slice().reverse().map((child) => renderObjectNode(child, depth + 1)).join('') : '';
      return `<div class="layer-object-row" style="--tree-depth:${depth}" data-object-id="${escapeHtml(node.id)}">
        <button type="button" class="layer-object-visibility" data-object-visible="${escapeHtml(node.id)}" aria-label="Toggle ${escapeHtml(node.name)} visibility">${node.visible ? '◉' : '○'}</button>
        <button type="button" class="layer-object-select" data-object-select="${escapeHtml(node.id)}" aria-label="Select ${escapeHtml(node.name)}"><span class="layer-object-kind">${isGroup ? '▱' : '◇'}</span>${escapeHtml(node.name)}</button>
      </div>${children}`;
    };
    const layerHtml = documentLayers.slice().reverse().map((layer) => `
      <div class="layer-list-row ${store.activeLayerId.peek() === layer.id ? 'active' : ''}" data-layer-id="${escapeHtml(layer.id)}">
        <button type="button" class="layer-visibility" data-layer-visible="${escapeHtml(layer.id)}" title="Toggle visibility" ${layer.visible && visibleLayerCount <= 1 ? 'disabled' : ''}>${layer.visible ? '◉' : '○'}</button>
        <button type="button" class="layer-select" data-layer-select="${escapeHtml(layer.id)}" title="Set active layer">${escapeHtml(layer.name)}</button>
        <span class="layer-list-count">${layer.shapes.length}</span>
        <button type="button" class="layer-rename" data-layer-rename="${escapeHtml(layer.id)}" title="Rename layer">✎</button>
        <button type="button" class="layer-delete" data-layer-delete="${escapeHtml(layer.id)}" title="Delete empty layer" ${layer.shapes.length || documentLayers.length <= 1 ? 'disabled' : ''}>×</button>
      </div>
      <div class="layer-object-tree" data-layer-tree="${escapeHtml(layer.id)}">${layer.shapes.slice().reverse().map((node) => renderObjectNode(node)).join('')}</div>`).join('');
    // Rebuild rows only when content changed: rebuilding on every frame
    // swallowed in-flight clicks and destroyed keyboard focus.
    if (layerHtml !== lastLayerListHtml) {
      lastLayerListHtml = layerHtml;
      layerList.innerHTML = layerHtml;
    layerList.querySelectorAll('[data-object-select]').forEach((button) => button.addEventListener('click', () => {
      store.select([button.dataset.objectSelect]); scheduleRender();
    }));
    layerList.querySelectorAll('[data-object-visible]').forEach((button) => button.addEventListener('click', () => {
      store.toggleShapeVisible(button.dataset.objectVisible); scheduleRender();
    }));
    layerList.querySelectorAll('[data-layer-visible]').forEach((button) => button.addEventListener('click', () => {
      store.toggleLayerVisible(button.dataset.layerVisible); scheduleRender();
    }));
    layerList.querySelectorAll('[data-layer-select]').forEach((button) => button.addEventListener('click', () => {
      store.setActiveLayer(button.dataset.layerSelect); scheduleRender();
    }));
    layerList.querySelectorAll('[data-layer-rename]').forEach((button) => button.addEventListener('click', () => {
      const layer = store.doc.peek().layers.find((item) => item.id === button.dataset.layerRename);
      const name = prompt('Layer name', layer?.name || '');
      if (name) store.renameLayer(button.dataset.layerRename, name);
      scheduleRender();
    }));
    layerList.querySelectorAll('[data-layer-delete]').forEach((button) => button.addEventListener('click', () => {
      store.deleteEmptyLayer(button.dataset.layerDelete); scheduleRender();
    }));
    }
  }
    document.querySelector('#status-text').textContent = store.statusText.peek();
  document.querySelector('#zoom-label').textContent = `${Math.round(store.viewport.peek().scale * 100)}%`;
  document.querySelector('#undo').disabled = !store.canUndo.value;
  document.querySelector('#redo').disabled = !store.canRedo.value;
  document.querySelector('#selection-hint').textContent = selected.length
    ? `${selected.length} object(s) selected.`
    : 'No selection. Select an object to inspect its properties.';
  document.querySelector('#selection-kind').textContent = selected.length
    ? (selected.length > 1 ? 'Multiple' : (shapes[0]?.kind || 'Object'))
    : 'Document';

  const activeToolButton = document.querySelector(`[data-tool="${store.activeTool.peek()}"]`);
  const contextualSummary = document.querySelector('#contextual-summary');
  const contextualActions = document.querySelector('#contextual-actions');
  const activeToolName = activeToolButton?.getAttribute('aria-label') || 'Selection Tool';
  const parentCollections = new Map();
  const mapObjectParents = (nodes) => {
    for (const node of nodes) {
      parentCollections.set(node.id, nodes);
      if (node.kind === 'group') mapObjectParents(node.children || []);
    }
  };
  for (const layer of store.doc.peek().layers) mapObjectParents(layer.shapes);
  const canGroupSelection = selected.length > 1 &&
    selected.every((id) => parentCollections.has(id) && parentCollections.get(id) === parentCollections.get(selected[0]));
  const selectedKinds = shapes.map((shape) => shape.kind);
  const actions = buildContextualActions({
    selectionCount: selected.length,
    selectedKinds,
    canGroup: selected.length > 1 && canGroupSelection,
    hasOpenPath: shapes.some((shape) => shape.kind === 'path' && !shape.geometry.closed && shape.geometry.points.length >= 3),
    activeTool: store.activeTool.peek(),
  });
  contextualSummary.textContent = selected.length
    ? `${selected.length} ${selected.length === 1 ? 'object' : 'objects'} selected · ${selectionDescriptor({ selectionCount: selected.length, selectedKinds })}`
    : `${activeToolName} · Select artwork to see object actions`;
  // Rebuild the action strip only when the model changes; rebuilding it on
  // every frame swallowed in-flight clicks and destroyed keyboard focus.
  const actionsHtml = actions.map(({ id, label, enabled, reason }) =>
    `<button type="button" class="contextual-action" data-context-command="${id}" ${enabled ? '' : `disabled title="${escapeHtml(reason)}"`}>${escapeHtml(label)}</button>`
  ).join('');
  if (actionsHtml !== lastTaskbarHtml) {
    lastTaskbarHtml = actionsHtml;
    contextualActions.innerHTML = actionsHtml;
  }
  // Rebind each family's current-tool button (remembered subtool behavior)
  // and mark the active family for its flyout trigger.
  syncFamilyTools();
  document.querySelector('#object-properties').hidden = selected.length === 0;
  document.querySelector('#appearance-properties').hidden = selected.length === 0;
  document.querySelector('#stroke-properties').hidden = selected.length === 0;
  document.querySelector('#align-properties').hidden = selected.length === 0;
  document.querySelector('#pathfinder-properties').hidden = selected.length === 0;
  document.querySelector('#color-properties').hidden = selected.length === 0;
  document.querySelector('#gradient-properties').hidden = selected.length === 0;
  document.querySelector('#transparency-properties').hidden = selected.length === 0;
  document.querySelector('#type-properties').hidden = selected.length === 0 || shapes[0]?.kind !== 'text';
  document.querySelector('#document-properties').hidden = selected.length > 0;
  const hasSelection = selected.length > 0;
  const bounds = store.selectionBounds();
  const cornerRow = document.querySelector('#corner-radius-row');
  const canEditCorners = shapes.length > 0 && shapes.every((shape) => shape.kind === 'rect');
  cornerRow.hidden = !canEditCorners;
  if (canEditCorners) {
    const radii = shapes.map((shape) => shape.geometry.rx || 0);
    const sameRadius = radii.every((value) => value === radii[0]);
    const radiusInput = document.querySelector('#prop-corner-radius');
    radiusInput.disabled = !hasSelection;
    if (document.activeElement !== radiusInput) radiusInput.value = sameRadius ? String(radii[0]) : '';
  }
  const setField = (selector, value) => {
    const input = document.querySelector(selector);
    if (!input) return;
    if (document.activeElement !== input) input.value = value == null ? '' : String(value);
    input.disabled = !hasSelection;
  };
  const numberText = (value) => Number.isFinite(value) ? String(Number(value.toFixed(3))) : '';
  setField('#prop-x', bounds ? numberText(bounds.x) : '');
  setField('#prop-y', bounds ? numberText(bounds.y) : '');
  setField('#prop-width', bounds ? numberText(bounds.width) : '');
  setField('#prop-height', bounds ? numberText(bounds.height) : '');
  const rotations = shapes.map((shape) => shape.rotation || 0);
  const rotationValue = rotations.length && rotations.every((value) => value === rotations[0]) ? rotations[0] : '';
  setField('#prop-rotation', rotationValue);

  const uniform = (key) => {
    if (!shapes.length) return null;
    const values = shapes.map((shape) => shape.style?.[key]);
    return values.every((value) => value === values[0]) ? values[0] : '__mixed__';
  };
  const fill = uniform('fill');
  const stroke = uniform('stroke');
  const opacity = uniform('opacity');
  const strokeWidth = uniform('strokeWidth');
  const fillInput = document.querySelector('#fill-color');
  const strokeInput = document.querySelector('#stroke-color');
  fillInput.disabled = !hasSelection;
  strokeInput.disabled = !hasSelection;
  if (fill !== '__mixed__' && typeof fill === 'string' && /^#[0-9a-f]{6}$/i.test(fill)) fillInput.value = fill;
  if (stroke !== '__mixed__' && typeof stroke === 'string' && /^#[0-9a-f]{6}$/i.test(stroke)) strokeInput.value = stroke;
  document.querySelector('#fill-value').textContent = fill === '__mixed__' ? 'Mixed' : (fill || 'None').toUpperCase();
  document.querySelector('#stroke-value').textContent = stroke === '__mixed__' ? 'Mixed' : (stroke || 'None').toUpperCase();
  setField('#prop-opacity', opacity === '__mixed__' ? '' : opacity == null ? 100 : numberText(opacity * 100));
  document.querySelector('#opacity-summary').textContent = opacity === '__mixed__'
    ? 'Mixed' : `${numberText((opacity == null ? 1 : opacity) * 100)}%`;
  setField('#prop-stroke-width', strokeWidth === '__mixed__' ? '' : strokeWidth == null ? 0 : numberText(strokeWidth));
  const setSelect = (selector, key, fallback) => {
    const value = uniform(key);
    const element = document.querySelector(selector);
    if (!element) return;
    element.disabled = !hasSelection;
    element.value = value === '__mixed__' ? 'mixed' : (value || fallback);
  };
  setSelect('#prop-linecap', 'strokeLinecap', 'butt');
  setSelect('#prop-linejoin', 'strokeLinejoin', 'miter');
  setSelect('#prop-blend', 'blendMode', 'normal');
  const gradients = shapes.map((shape) => shape.style?.fillGradient || null);
  const firstGradient = gradients[0] || null;
  const sameGradient = gradients.every((gradient) => JSON.stringify(gradient) === JSON.stringify(firstGradient));
  const gradientType = !sameGradient ? 'mixed' : firstGradient?.type || 'solid';
  const gradientTypeInput = document.querySelector('#prop-gradient-type');
  gradientTypeInput.disabled = !hasSelection;
  gradientTypeInput.value = gradientType;
  const gradientAngle = document.querySelector('#prop-gradient-angle');
  gradientAngle.disabled = !hasSelection || gradientType === 'solid';
  if (document.activeElement !== gradientAngle) gradientAngle.value = String(firstGradient?.angle || 0);
  const gradientPreview = document.querySelector('#gradient-preview');
  gradientPreview.style.background = gradientType === 'radial'
    ? `radial-gradient(circle, ${firstGradient?.stops?.map((stop) => stop.color).join(', ') || '#4f8ef7, #ffffff'})`
    : `linear-gradient(${firstGradient?.angle || 0}deg, ${firstGradient?.stops?.map((stop) => stop.color).join(', ') || '#4f8ef7, #ffffff'})`;
  setField('#prop-dash', uniform('strokeDasharray') === '__mixed__' ? '' : uniform('strokeDasharray') || '');
  if (document.activeElement !== document.querySelector('#document-width')) {
    document.querySelector('#document-width').value = String(store.doc.peek().width);
  }
  if (document.activeElement !== document.querySelector('#document-height')) {
    document.querySelector('#document-height').value = String(store.doc.peek().height);
  }
  document.querySelectorAll('[data-transform]').forEach((input) => { input.disabled = !hasSelection; });
  document.querySelectorAll('[data-tool]').forEach((button) => {
    const active = button.dataset.tool === store.activeTool.peek();
    button.classList.toggle('active', active);
    if (button.hasAttribute('data-flyout-item')) button.setAttribute('aria-checked', String(active));
  });
}


function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function downloadFile(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function importSvgDocument(source, filename = 'Imported SVG') {
  const xml = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (xml.querySelector('parsererror') || xml.documentElement.localName !== 'svg') {
    throw new Error('Invalid SVG document');
  }
  const root = xml.documentElement;
  const viewBox = (root.getAttribute('viewBox') || '').trim().split(/[ ,]+/).map(Number);
  const width = Number.parseFloat(root.getAttribute('width')) || viewBox[2] || 1280;
  const height = Number.parseFloat(root.getAttribute('height')) || viewBox[3] || 800;
  const documentModel = createDocument({
    name: filename.replace(/\.svg$/i, '') || 'Imported SVG',
    width: Math.min(100000, Math.max(1, width)),
    height: Math.min(100000, Math.max(1, height)),
  });
  const layer = documentModel.layers[0];
  layer.shapes = [];
  let skipped = 0;

  const readStyle = (node, lineOnly = false) => {
    const inline = Object.fromEntries((node.getAttribute('style') || '').split(';')
      .map((part) => part.split(':').map((value) => value.trim()))
      .filter((pair) => pair.length === 2 && pair[0]));
    const get = (name, fallback) => node.getAttribute(name) || inline[name] || fallback;
    const color = (value, fallback) => value === 'none' ? null : (/^#[0-9a-f]{3,8}$/i.test(value) ? value : fallback);
    return {
      fill: lineOnly ? null : color(get('fill', '#4f8ef7'), '#4f8ef7'),
      stroke: color(get('stroke', '#1e3a8a'), '#1e3a8a'),
      strokeWidth: Math.max(0, Number.parseFloat(get('stroke-width', '2')) || 0),
      opacity: Math.max(0, Math.min(1, Number.parseFloat(get('opacity', '1')) || 0)),
      strokeLinecap: ['butt', 'round', 'square'].includes(get('stroke-linecap', 'butt')) ? get('stroke-linecap', 'butt') : 'butt',
      strokeLinejoin: ['miter', 'round', 'bevel'].includes(get('stroke-linejoin', 'miter')) ? get('stroke-linejoin', 'miter') : 'miter',
      strokeDasharray: get('stroke-dasharray', 'none') === 'none' ? null : get('stroke-dasharray', 'none').replace(/[^0-9. ]/g, ''),
    };
  };
  const number = (node, key, fallback = 0) => {
    const value = Number.parseFloat(node.getAttribute(key));
    return Number.isFinite(value) ? value : fallback;
  };
  const parsePoints = (value) => {
    const values = value.trim().split(/[ ,]+/).map(Number);
    if (values.length < 4 || values.length % 2 || values.some((item) => !Number.isFinite(item))) return null;
    return Array.from({ length: values.length / 2 }, (_, index) => ({ x: values[index * 2], y: values[index * 2 + 1] }));
  };
  const parseLinearPath = (value) => {
    const tokens = value.match(/[MLCZmlcz]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g) || [];
    if (tokens.join('').replace(/\s/g, '') !== value.replace(/[\s,]/g, '')) return null;
    const points = [];
    let index = 0, command = '', closed = false, x = 0, y = 0;
    const read = () => Number(tokens[index++]);
    while (index < tokens.length) {
      if (/^[MLCZmlcz]$/.test(tokens[index])) command = tokens[index++];
      const upper = command.toUpperCase();
      const relative = command === command.toLowerCase();
      if (upper === 'Z') { closed = true; command = ''; continue; }
      if (upper === 'C') {
        if (index + 5 >= tokens.length) return null;
        const values = Array.from({ length: 6 }, read);
        if (values.some((item) => !Number.isFinite(item))) return null;
        const [x1, y1, x2, y2, x3, y3] = values;
        const offsetX = relative ? x : 0, offsetY = relative ? y : 0;
        const control1 = { x: x1 + offsetX, y: y1 + offsetY };
        const control2 = { x: x2 + offsetX, y: y2 + offsetY };
        const endpoint = { x: x3 + offsetX, y: y3 + offsetY, inHandle: control2 };
        if (!points.length) return null;
        points.at(-1).outHandle = control1;
        points.push(endpoint);
        x = endpoint.x; y = endpoint.y;
        continue;
      }
      if (!['M', 'L'].includes(upper) || index + 1 >= tokens.length) return null;
      const nx = read(), ny = read();
      if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
      x = relative ? x + nx : nx;
      y = relative ? y + ny : ny;
      points.push({ x, y });
      if (upper === 'M') command = relative ? 'l' : 'L';
    }
    return points.length >= 2 ? { points, closed } : null;
  };

  const visit = (node, output = layer.shapes) => {
    for (const child of node.children) {
      if (child.localName === 'g' && !child.hasAttribute('transform')) {
        const group = {
          id: nextId('group'),
          kind: 'group',
          name: child.getAttribute('aria-label') || child.getAttribute('id') || 'Imported group',
          visible: child.getAttribute('display') !== 'none' && child.getAttribute('visibility') !== 'hidden',
          locked: false,
          children: [],
        };
        output.push(group);
        visit(child, group.children);
        continue;
      }
      if (child.hasAttribute('transform')) { skipped++; continue; }
      let shape = null;
      const tag = child.localName;
      if (tag === 'rect') {
        shape = createRect(number(child, 'x'), number(child, 'y'), number(child, 'width'), number(child, 'height'), readStyle(child));
        shape.geometry.rx = number(child, 'rx');
        shape.geometry.ry = number(child, 'ry');
        shape.name = 'Imported rectangle';
      } else if (tag === 'ellipse') {
        shape = createEllipse({ x: number(child, 'cx') - number(child, 'rx'), y: number(child, 'cy') - number(child, 'ry'), width: number(child, 'rx') * 2, height: number(child, 'ry') * 2 }, readStyle(child));
        shape.name = 'Imported ellipse';
      } else if (tag === 'line') {
        shape = createLine({ x: number(child, 'x1'), y: number(child, 'y1') }, { x: number(child, 'x2'), y: number(child, 'y2') }, readStyle(child, true));
        shape.name = 'Imported line';
      } else if (tag === 'polyline' || tag === 'polygon') {
        const points = parsePoints(child.getAttribute('points') || '');
        if (points) {
          shape = createPath(points, { closed: tag === 'polygon' }, readStyle(child, tag === 'polyline'));
          shape.name = tag === 'polygon' ? 'Imported polygon' : 'Imported polyline';
        }
      } else if (tag === 'path') {
        const parsed = parseLinearPath(child.getAttribute('d') || '');
        if (parsed) {
          shape = createPath(parsed.points, { closed: parsed.closed }, readStyle(child, !parsed.closed));
          shape.name = 'Imported path';
        }
      } else if (!['title', 'desc', 'defs'].includes(tag)) {
        skipped++;
      }
      if (shape) {
        shape.visible = child.getAttribute('display') !== 'none' && child.getAttribute('visibility') !== 'hidden';
        output.push(shape);
      } else if (['rect', 'ellipse', 'line', 'polyline', 'polygon', 'path'].includes(tag)) skipped++;
    }
  };
  visit(root);
  const countImported = (nodes) => nodes.reduce((count, node) => count + (node.kind === 'group' ? countImported(node.children) : 1), 0);
  return { document: documentModel, imported: countImported(layer.shapes), skipped };
}

function exportPng(doc) {
  if (doc.width * doc.height > 64000000 || doc.width > 16384 || doc.height > 16384) {
    alert('PNG export is limited to 64 megapixels and 16384 px per side.');
    return;
  }
  const source = new Blob([exportSvg(doc)], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(source);
  const releaseSource = () => URL.revokeObjectURL(url);
  const fail = () => {
    releaseSource();
    alert('PNG export failed.');
  };
  const image = new Image();
  image.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = doc.width;
      canvas.height = doc.height;
      const context = canvas.getContext('2d');
      if (!context) { fail(); return; }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) { fail(); return; }
        try {
          downloadBlob(`${doc.name || 'vectorize'}.png`, blob);
          releaseSource();
        } catch {
          fail();
        }
      }, 'image/png');
    } catch {
      fail();
    }
  };
  image.onerror = fail;
  image.src = url;
}
function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportSvg(doc) {
  const collect = (nodes) => nodes.flatMap((node) => node.kind === 'group' ? collect(node.children || []) : [node]);
  const shapes = doc.layers.filter((layer) => layer.visible).flatMap((layer) => collect(layer.shapes).filter((shape) => shape.visible));
  const gradientId = (shape) => `vectorize-gradient-${String(shape.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const defs = shapes.filter((shape) => shape.style?.fillGradient).map((shape) => {
    const gradient = shape.style.fillGradient;
    const id = gradientId(shape);
    const stops = gradient.stops.map((stop) =>
      `<stop offset="${stop.offset * 100}%" stop-color="${escapeHtml(stop.color)}" stop-opacity="${stop.opacity ?? 1}"/>`
    ).join('');
    if (gradient.type === 'radial') return `<radialGradient id="${id}" cx="50%" cy="50%" r="50%">${stops}</radialGradient>`;
    const angle = (gradient.angle || 0) * Math.PI / 180;
    const x1 = 50 - Math.cos(angle) * 50, y1 = 50 - Math.sin(angle) * 50;
    const x2 = 50 + Math.cos(angle) * 50, y2 = 50 + Math.sin(angle) * 50;
    return `<linearGradient id="${id}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">${stops}</linearGradient>`;
  }).join('');
  const renderNode = (node) => {
    if (!node.visible) return '';
    if (node.kind === 'group') {
      return `<g id="${escapeHtml(node.id)}" aria-label="${escapeHtml(node.name)}">${(node.children || []).map(renderNode).join('')}</g>`;
    }
    const s = node.style || {};
    const fill = s.fillGradient ? `url(#${gradientId(node)})` : (s.fill || 'none');
    const paint = `fill="${escapeHtml(fill)}" stroke="${escapeHtml(s.stroke || 'none')}" stroke-width="${Number(s.strokeWidth) || 0}" stroke-linecap="${s.strokeLinecap || 'butt'}" stroke-linejoin="${s.strokeLinejoin || 'miter'}" stroke-dasharray="${s.strokeDasharray || 'none'}" opacity="${Number.isFinite(s.opacity) ? s.opacity : 1}" style="mix-blend-mode:${s.blendMode || 'normal'}"`;
    const g = node.geometry;
    if (node.kind === 'rect') return `<rect x="${g.x}" y="${g.y}" width="${g.width}" height="${g.height}" rx="${g.rx || 0}" ry="${g.ry || 0}" ${paint}/>`;
    if (node.kind === 'ellipse') return `<ellipse cx="${g.cx}" cy="${g.cy}" rx="${g.rx}" ry="${g.ry}" ${paint}/>`;
    if (node.kind === 'line') return `<line x1="${g.points[0].x}" y1="${g.points[0].y}" x2="${g.points[1].x}" y2="${g.points[1].y}" ${paint}/>`;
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
      return `<path d="${d}" ${paint}/>`;
    }
    return '';
  };
  const nodes = doc.layers.filter((layer) => layer.visible).flatMap((layer) => layer.shapes).map(renderNode).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${doc.width}" height="${doc.height}" viewBox="0 0 ${doc.width} ${doc.height}"><defs>${defs}</defs>${nodes}</svg>`;
}
function starPoints(cx, cy, outer, inner, count) {
  return Array.from({ length: count * 2 }, (_, index) => {
    const angle = -Math.PI / 2 + index * Math.PI / count;
    const radius = index % 2 ? inner : outer;
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
  });
}
function switchPanel(name) {
  document.querySelectorAll('[data-panel-tab]').forEach((tab) => {
    const active = tab.dataset.panelTab === name;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.inspector-scroll > .panel-section, .inspector-scroll > .inspector-page').forEach((panel) => {
    panel.hidden = name === 'properties' ? panel.id === 'panel-layers' || panel.id === 'panel-assets' : panel.id !== `panel-${name}`;
  });
}

function renderNotFound() {
  app.innerHTML = `<main class="not-found"><div class="brand-mark">V</div><h1>Page not found</h1><p>The page you requested does not exist.</p><a class="ui-button primary" href="/editor">Open editor</a></main>`;
}

const router = createRouter({
  routes: {
    '/': { name: 'home' },
    '/editor': { name: 'editor' },
    '*': { name: 'not-found' },
  },
  outlet: app,
  onRoute(route) {
    if (route.name === 'home') {
      window.history.replaceState({}, '', '/editor');
      renderEditor();
    } else if (route.name === 'editor') {
      renderEditor();
    } else {
      renderNotFound();
    }
  },
});

window.addEventListener('beforeunload', () => {
  removeRenderListeners();
    router.destroy();
  interactions?.dispose();
  resizeObserver?.disconnect();
});
