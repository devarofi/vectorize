import * as store from './store/editorStore.js';
import { SvgRenderer } from './engine/renderer.js';
import { Rulers } from './engine/rulers.js';
import { outOfCmykGamut } from './core/colorTools.js';
import { LIBRARIES, normalizeSwatch, normalizeSwatches, libraryToSwatches, serializeLibrary, parseLibrary, groupSwatches } from './core/swatches.js';
import { screenToWorld } from './core/viewport.js';
import { comboFromEvent, loadShortcuts, saveShortcuts } from './core/shortcuts.js';
import { mountWorkspace } from './ui/workspace.js';
import { mountLibraryPanels } from './ui/libraryPanels.js';
import { InteractionController, defaultToolKeys } from './engine/interactions.js';
import { createRouter } from './app/router.js';
import { createDocument, createRect, createEllipse, createLine, createPath, createCompound, findShape, artboardsOf } from './core/document.js';
import { nextId } from './core/id.js';
import { parseSvgTransform, multiplyMatrix, applyMatrixToShape, IDENTITY_MATRIX } from './core/svgTransform.js';
import { anchorMode } from './core/pathEditing.js';
import { toolFamilies, findTool, currentToolOfFamily, toolFamilyOf, SECTION_STARTS, ADVANCED_ONLY } from './engine/toolCatalog.js';
import { toolIconHtml } from './ui/toolIcons.js';
import { ContextMenu } from './ui/contextMenu.js';
import { buildContextMenu, summarizeSelection } from './core/contextMenus.js';
import { buildContextualActions, selectionDescriptor } from './engine/contextualActions.js';
import { escapeHtml } from './utils/html.js';

/** The first drawable object inside a selection item (groups are looked into). */
let colorTarget = 'fill';
/** Illustrator gives a stroke a 1pt weight when a colour lands on a stroke-less object. */
function withVisibleStroke(patch) {
  if (!patch.stroke) return patch;
  const leaves = store.getSelectedShapes().map(firstLeaf).filter(Boolean);
  const needsWeight = leaves.some((leaf) => !(leaf.style?.strokeWidth > 0) || !leaf.style?.stroke);
  return needsWeight && leaves.some((leaf) => !(leaf.style?.strokeWidth > 0)) ? { ...patch, strokeWidth: 1 } : patch;
}
function syncColorTarget() {
  document.querySelectorAll('[data-color-target]').forEach((button) => {
    button.classList.toggle('active', button.dataset.colorTarget === colorTarget);
    button.setAttribute('aria-pressed', String(button.dataset.colorTarget === colorTarget));
  });
}
function firstLeaf(shape) {
  while (shape?.kind === 'group') shape = shape.children?.[0];
  return shape;
}
import { exportSvg } from './core/svgExport.js';
import { exportForScreens, exportPdf } from './ui/exporter.js';
import {
  getChromeContrast,
  setChromeContrast,
  isHighChromeContrast,
  systemPrefersHighContrast,
} from './ui/chromeContrast.js';
// Late HMR of a module imported only for its side effects re-executes the whole
// import graph (duplicating module state such as the contrast preference), so
// keep this side-effect import first: it is in place before any edit lands.
import './styles.css';
import './illustrator-theme.css';

const app = document.querySelector('#app');
let renderer;
let interactions;
let resizeObserver;
let renderQueued = false;

let rulers = null;
let libraryUi = null;

let workspace = null;
let customShortcuts = loadShortcuts();
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (renderer) renderer.render();
    rulers?.draw();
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
let lastGradientStopsHtml = '';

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

const CUSTOM_SWATCH_KEY = 'vectorize.custom-swatches';
function loadCustomSwatches() {
  try { return normalizeSwatches(JSON.parse(localStorage.getItem(CUSTOM_SWATCH_KEY) || '[]')); } catch { return []; }
}
let customSwatches = loadCustomSwatches();
function saveCustomSwatches() {
  try { localStorage.setItem(CUSTOM_SWATCH_KEY, JSON.stringify(customSwatches)); } catch { /* private mode: session-only swatches */ }
}
function renderCustomSwatches() {
  const host = document.querySelector('#custom-swatch-list');
  if (!host) return;
  const row = (item) => `<div class="custom-swatch-row">
    <button type="button" class="custom-swatch-use" data-custom-swatch-use="${item.index}" title="Apply ${escapeHtml(item.name)}${item.global ? ' (global)' : ''}" aria-label="Apply ${escapeHtml(item.name)}"><span style="background:${item.color}">${item.global ? '<i class="global-dot"></i>' : ''}</span><small>${escapeHtml(item.name)}</small></button>
    ${item.global ? `<input type="color" class="global-swatch-edit" data-global-edit="${item.index}" value="${item.color}" title="Edit global colour" aria-label="Edit ${escapeHtml(item.name)}" />` : ''}
    <button type="button" class="custom-swatch-delete" data-custom-swatch-delete="${item.index}" title="Delete ${escapeHtml(item.name)}" aria-label="Delete ${escapeHtml(item.name)}">×</button>
  </div>`;
  host.innerHTML = customSwatches.length
    ? groupSwatches(customSwatches).map(([group, items]) => `${group ? `<h4 class="swatch-group-title">${escapeHtml(group)}</h4>` : ''}${items.map(row).join('')}`).join('')
    : '<p class="muted">No custom swatches yet.</p>';
}

function currentToolButtonHtml(family, tool) {
  const planned = tool.status !== 'ready';
  const shortcut = tool.shortcut && !planned ? `<small>${escapeHtml(tool.shortcut)}</small>` : '';
  const title = planned ? `${tool.label} — not implemented yet` : `${tool.label}${tool.shortcut ? ` (${tool.shortcut})` : ''}`;
  const data = planned ? 'data-feature-tool' : `data-tool="${tool.id}"`;
  return `<button class="tool-button" type="button" ${data} data-family-current="${family.id}" data-tool-id="${tool.id}" ${planned ? 'disabled aria-disabled="true"' : ''} title="${escapeHtml(title)}" aria-label="${escapeHtml(tool.label)}"><span class="tool-glyph">${toolIconHtml(tool.id) || escapeHtml(tool.glyph)}</span>${shortcut}</button>`;
}

function flyoutItemHtml(tool, activeToolId) {
  if (tool.status !== 'ready') {
    return `<button type="button" class="tool-flyout-item planned" data-feature-tool data-flyout-item="${tool.id}" role="menuitem" aria-disabled="true" title="${escapeHtml(tool.label)} — not implemented yet"><span class="tool-flyout-glyph">${escapeHtml(tool.glyph)}</span><span>${escapeHtml(tool.label)}</span><span class="tool-flyout-note">planned</span></button>`;
  }
  return `<button type="button" class="tool-flyout-item" data-tool="${tool.id}" data-flyout-item="${tool.id}" role="menuitemradio" aria-checked="${String(tool.id === activeToolId)}" title="${escapeHtml(tool.label)}${tool.shortcut ? ` (${escapeHtml(tool.shortcut)})` : ''}"><span class="tool-flyout-glyph">${toolIconHtml(tool.id, 18) || escapeHtml(tool.glyph)}</span><span>${escapeHtml(tool.label)}</span><kbd>${escapeHtml(tool.shortcut)}</kbd></button>`;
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
  const head = `<div class="tool-rail-head"><button type="button" class="toolbar-columns" id="toolbar-columns" title="Toggle single / double column toolbar" aria-label="Toggle single or double column toolbar" aria-pressed="false">«</button></div>`;
  const list = toolFamilies.map((family, index) =>
    `${index && SECTION_STARTS.has(family.id) ? '<div class="tool-divider"></div>' : ''}${toolFamilyHtml(family)}`
  ).join('');
  return `${head}<div class="tool-list" id="tool-list">${list}</div>`;
}

/* ------------------------------------------------------------------ */
/* View preferences shared by the View menu and the command palette.     */
/* ------------------------------------------------------------------ */

/** 'auto' → 'high' → 'normal' → 'auto' … */
function nextChromeContrast() {
  const mode = getChromeContrast();
  return mode === 'auto' ? 'high' : mode === 'high' ? 'normal' : 'auto';
}

/** Apply a contrast mode and repaint right away (no other render is pending). */
function applyChromeContrast(mode) {
  const applied = setChromeContrast(mode);
  renderer?.render();
  updatePanels?.();
  return applied;
}

/** Ask for an artboard colour; empty input keeps the current one. */
function promptArtboardBackground() {
  const current = store.artboardBackground.peek();
  const answer = window.prompt(
    'Artboard background (any CSS colour, or "none" for a transparent artboard):',
    current,
  );
  return answer === null ? current : answer.trim();
}

/** Command palette entries: runnable commands with human labels (Ctrl+K). */
const COMMAND_LIST = [
  ['select-all', 'Select all'],
  ['deselect', 'Deselect all'],
  ['cut', 'Cut selection (Ctrl+X)'],
  ['copy', 'Copy selection (Ctrl+C)'],
  ['paste', 'Paste clipboard (Ctrl+V)'],
  ['duplicate', 'Duplicate selection'],
  ['group', 'Group selection'],
  ['ungroup', 'Ungroup selection'],
  ['delete', 'Delete selection'],
  ['forward', 'Bring forward (Ctrl+])'],
  ['backward', 'Send backward (Ctrl+[)'],
  ['hide', 'Hide selection (Ctrl+3)'],
  ['show-all', 'Show all (Ctrl+Alt+3)'],
  ['paste-front', 'Paste in front (Ctrl+F)'],
  ['paste-back', 'Paste in back (Ctrl+B)'],
  ['paste-place', 'Paste in place (Ctrl+Shift+V)'],
  ['front', 'Bring to front'],
  ['back', 'Send to back'],
  ['rotate-90', 'Rotate 90 degrees'],
  ['flip-horizontal', 'Flip horizontal'],
  ['flip-vertical', 'Flip vertical'],
  ['align-left', 'Align left'],
  ['align-center-x', 'Align horizontal centers'],
  ['align-right', 'Align right'],
  ['align-top', 'Align top'],
  ['align-center-y', 'Align vertical centers'],
  ['align-bottom', 'Align bottom'],
  ['distribute-x', 'Distribute horizontal spacing'],
  ['distribute-y', 'Distribute vertical spacing'],
  ['distribute-left', 'Distribute left edges'],
  ['distribute-center-x', 'Distribute horizontal centers'],
  ['distribute-right', 'Distribute right edges'],
  ['distribute-top', 'Distribute top edges'],
  ['distribute-center-y', 'Distribute vertical centers'],
  ['distribute-bottom', 'Distribute bottom edges'],
  ['pf-unite', 'Pathfinder: Unite'],
  ['pf-minus', 'Pathfinder: Minus front'],
  ['pf-intersect', 'Pathfinder: Intersect'],
  ['pf-exclude', 'Pathfinder: Exclude'],
  ['pf-divide', 'Pathfinder: Divide into regions'],
  ['pf-trim', 'Pathfinder: Trim hidden parts'],
  ['pf-merge', 'Pathfinder: Merge same-style areas'],
  ['pf-crop', 'Pathfinder: Crop with the top object'],
  ['pf-outline', 'Pathfinder: Outline into edges'],
  ['join', 'Join selected paths (Ctrl+J)'],
  ['offset-path', 'Offset Path…'],
  ['outline-stroke', 'Outline Stroke'],
  ['expand-appearance', 'Expand Appearance'],
  ['split-grid', 'Split into Grid…'],
  ['make-pattern', 'Make Pattern'],
  ['reset-ruler-origin', 'Reset Ruler Origin'],
  ['pixel-preview', 'Pixel Preview'],
  ['release-blend', 'Release Blend'],
  ['move-by', 'Move by offset…'],
  ['solid-fill', 'Fill: solid colour'],
  ['gradient-fill', 'Fill: gradient'],
  ['screen-mode', 'Cycle screen mode'],
  ['draw-normal', 'Draw Normal'],
  ['draw-behind', 'Draw Behind'],
  ['cycle-draw-mode', 'Cycle drawing mode'],
  ['toolbar-columns', 'Toggle toolbar columns'],
  ['color-mode-cmyk', 'Document colour mode: CMYK / RGB'],
  ['artboard-rulers', 'Rulers relative to artboard'],
  ['make-compound', 'Make compound path'],
  ['release-compound', 'Release compound path'],
  ['make-clipping', 'Make clipping mask'],
  ['release-clipping', 'Release clipping mask'],
  ['scatter-path', 'Scatter along path'],
  ['release-envelope', 'Release envelope'],
  ['expand-envelope', 'Expand envelope'],
  ['rotate-view-cw', 'Rotate view 15° clockwise'],
  ['rotate-view-ccw', 'Rotate view 15° counter-clockwise'],
  ['rotate-view-reset', 'Reset view rotation'],
  ['bristle-brush', 'Bristle brush along path'],
  ['art-brush', 'Art brush along path'],
  ['pattern-brush', 'Pattern brush along path'],
  ['make-opacity-mask', 'Make opacity mask'],
  ['invert-opacity-mask', 'Invert opacity mask'],
  ['lock', 'Lock selection'],
  ['unlock-all', 'Unlock all objects'],
  ['isolate', 'Isolate selected group'],
  ['exit-isolation', 'Exit isolation mode'],
  ['transform-again', 'Transform again'],
  ['transform-each', 'Transform each'],
  ['smooth', 'Smooth selected paths'],
  ['default-colors', 'Apply default colors'],
  ['swap-colors', 'Swap fill and stroke'],
  ['none-fill', 'Set fill to none'],
  ['undo', 'Undo'],
  ['redo', 'Redo'],
  ['fit', 'Fit canvas in window'],
  ['zoom-in', 'Zoom in'],
  ['zoom-out', 'Zoom out'],
  ['contrast-high', 'View: high-contrast chrome (on)'],
  ['contrast-normal', 'View: high-contrast chrome (off)'],
  ['contrast-auto', 'View: high-contrast chrome (follow system)'],
  ['artboard-background', 'View: artboard background…'],
  ['new', 'New document'],
  ['open', 'Open Vectorize document'],
  ['open-svg', 'Import SVG'],
  ['save', 'Save Vectorize document'],
  ['svg', 'Export SVG'],
  ['png', 'Export PNG'],
  ['restore-autosave', 'Restore autosave'],
  ['view-outline', 'Toggle Outline view'],
  ['soft-proof', 'Toggle CMYK soft proof'],
  ['export-pdf', 'Export PDF'],
  ['export-screens', 'Export for Screens…'],
  ['panel-properties', 'Show Properties panel'],
  ['panel-layers', 'Show Layers panel'],
  ['panel-assets', 'Show Assets panel'],
  ['shortcuts', 'Keyboard shortcuts'],
];

function renderEditor() {
  interactions?.dispose();
  resizeObserver?.disconnect();
  removeRenderListeners();
    app.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <a class="brand" href="/editor" aria-label="Vectorize home"><span class="brand-mark">V</span><span>Vectorize</span></a>
        <nav class="main-menu" aria-label="Main menu">
          <button type="button" data-menu="File">File</button><button type="button" data-menu="Edit">Edit</button><button type="button" data-menu="Object">Object</button>
          <button type="button" data-menu="Type">Type</button><button type="button" data-menu="Select">Select</button><button type="button" data-menu="Effect">Effect</button>
          <button type="button" data-menu="View">View</button><button type="button" data-menu="Window">Window</button><button type="button" data-menu="Help">Help</button>
          <div id="menu-popover" class="menu-popover" hidden></div>
        </nav>
        <div class="top-actions">
          <button class="ui-button" id="undo" title="Undo (Ctrl+Z)">↶ <span>Undo</span></button>
          <button class="ui-button" id="redo" title="Redo (Ctrl+Y)">↷ <span>Redo</span></button>
          <button class="ui-button" id="fit" title="Fit artboard in window (Ctrl+0)">Fit</button>
        </div>
      </header>
      <section class="contextual-taskbar" id="contextual-taskbar" aria-label="Contextual actions">
        <div class="contextual-summary" id="contextual-summary" aria-live="polite">Selection Tool · Choose an object to see actions</div>
        <div class="contextual-actions" id="contextual-actions"></div>
        <div class="anchor-options" id="anchor-options" hidden aria-label="Anchor point type">
          <span class="anchor-options-label">Anchor point</span>
          <button type="button" class="brush-command" data-anchor-mode="corner" title="Corner: no handles, sharp angle">Corner</button>
          <button type="button" class="brush-command" data-anchor-mode="smooth" title="Smooth: handles stay in a line, lengths are independent (curve one side more)">Smooth</button>
          <button type="button" class="brush-command" data-anchor-mode="symmetric" title="Symmetric: handles stay in a line with equal length">Symmetric</button>
          <button type="button" class="brush-command" data-anchor-mode="cusp" title="Break handles so each moves on its own (or hold Alt while dragging a handle)">Break handles</button>
        </div>
        <div class="brush-options" id="brush-options" hidden aria-label="Drawing options">
          <label class="brush-option" id="brush-width-option">Width <input id="opt-width" class="compact-number" type="number" min="0.5" max="200" step="0.5" value="5" /></label>
          <label class="brush-option">Smoothing <input id="opt-smoothing" type="range" min="0" max="100" value="35" /><output id="opt-smoothing-out">35</output></label>
          <label class="brush-option">Taper <select id="opt-taper" class="compact-select"><option value="none">None</option><option value="both">Both ends</option><option value="start">Start</option><option value="end">End</option></select></label>
          <label class="brush-option">Length <input id="opt-taper-length" type="range" min="5" max="50" value="30" /></label>
          <label class="brush-option"><input id="opt-pressure" type="checkbox" checked /> Pen pressure</label>
          <button type="button" class="brush-command" data-brush-command="draw-inside" id="opt-draw-inside" aria-pressed="false">Draw inside</button>
          <button type="button" class="brush-command" data-brush-command="outline-stroke">Outline stroke</button>
          <button type="button" class="brush-command" data-brush-command="shade">Shade</button>
        </div>
      </section>
      <main class="workspace">
        <aside class="tool-rail" aria-label="Illustration tools">
          ${toolRailHtml()}
          <div class="tool-footer">
            <div class="color-swatch-button" role="group" aria-label="Fill and stroke">
              <button type="button" class="footer-swatch footer-fill" id="footer-fill" data-color-target="fill" title="Fill (X). Click to select, click again to edit"><span class="swatch-fill"></span></button>
              <button type="button" class="footer-swatch footer-stroke" id="footer-stroke" data-color-target="stroke" title="Stroke (X). Click to select, click again to edit"><span class="swatch-stroke"></span></button>
              <button type="button" class="footer-corner footer-swap" data-action="swap-colors" title="Swap fill and stroke (Shift+X)" aria-label="Swap fill and stroke">⤨</button>
              <button type="button" class="footer-corner footer-default" data-action="default-colors" title="Default fill and stroke (D)" aria-label="Default fill and stroke"><span class="default-fill"></span><span class="default-stroke"></span></button>
            </div>
            <div class="footer-row" role="group" aria-label="Fill type">
              <button type="button" class="footer-mini" data-action="solid-fill" title="Color (,)" aria-label="Color"><span class="mini-solid"></span></button>
              <button type="button" class="footer-mini" data-action="gradient-fill" title="Gradient (.)" aria-label="Gradient"><span class="mini-gradient"></span></button>
              <button type="button" class="footer-mini footer-nofill" data-action="none-fill" title="None (/)" aria-label="None"><span class="mini-none"></span></button>
            </div>
            <div class="footer-row" role="group" aria-label="Drawing mode">
              <button type="button" class="footer-mini" data-draw-mode="normal" title="Draw Normal (Shift+D cycles)" aria-label="Draw Normal" aria-pressed="true"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2.500" y="2.500" width="9" height="9"/><rect x="5.500" y="5.500" width="8" height="8" fill="currentColor" fill-opacity=".35"/></svg></button>
              <button type="button" class="footer-mini" data-draw-mode="behind" title="Draw Behind" aria-label="Draw Behind" aria-pressed="false"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="5.500" y="5.500" width="8" height="8"/><rect x="2.500" y="2.500" width="9" height="9" fill="currentColor" fill-opacity=".35"/></svg></button>
              <button type="button" class="footer-mini" data-draw-mode="inside" title="Draw Inside" aria-label="Draw Inside" aria-pressed="false"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2.500" y="2.500" width="11" height="11" stroke-dasharray="2 1.500"/><rect x="6" y="6" width="4" height="4" fill="currentColor" fill-opacity=".5"/></svg></button>
            </div>
            <button type="button" class="footer-mini footer-wide" id="screen-mode" data-action="screen-mode" title="Change screen mode (F)" aria-label="Change screen mode"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="1.500" y="3" width="13" height="10" rx="1"/><path d="M1.500 5.500h13"/></svg></button>
            <button type="button" class="footer-mini footer-wide" id="edit-toolbar" title="Edit toolbar" aria-label="Edit toolbar" aria-haspopup="dialog" aria-expanded="false">···</button>
          </div>
          <div class="toolbar-editor" id="toolbar-editor" role="dialog" aria-label="Edit toolbar" hidden></div>
        </aside>
        <input id="open-document-input" type="file" accept=".json,.vectorize.json,application/json" hidden />
        <input id="open-svg-input" type="file" accept=".svg,image/svg+xml" hidden />
        <input id="place-image-input" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" hidden />
        <section class="canvas-area" aria-label="Drawing canvas">
          <div class="canvas-meta doc-tabs" role="tablist" aria-label="Open documents">
            <div class="doc-tab active" role="tab" aria-selected="true"><span class="document-name">Untitled <span class="unsaved-dot" title="Unsaved changes"></span></span><span class="doc-tab-mode">@ <span id="zoom-label">100%</span> (RGB/Preview)</span></div>
          </div>
          <div id="open-docs" class="open-docs"></div>
          <div class="canvas-wrap"><svg id="editor-canvas" role="img" aria-label="Vector artwork canvas"></svg></div>
          <footer class="statusbar"><span class="status-artboard"><button type="button" class="status-nav" id="artboard-prev" aria-label="Previous artboard" title="Previous artboard">◀</button><span id="artboard-size">Artboard 1280 × 800</span><button type="button" class="status-nav" id="artboard-next" aria-label="Next artboard" title="Next artboard">▶</button></span><span id="status-text">Ready</span><span id="object-count">0 objects</span></footer>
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
              <div class="section-heading"><h3>Transform</h3></div>
              <div class="transform-grid">
                <label class="property-field"><span>X</span><input id="prop-x" data-transform="x" type="number" step="any" value="—" disabled /></label>
                <label class="property-field"><span>Y</span><input id="prop-y" data-transform="y" type="number" step="any" value="—" disabled /></label>
                <label class="property-field"><span>W</span><input id="prop-width" data-transform="width" type="number" min="0" step="any" value="—" disabled /></label>
                <label class="property-field"><span>H</span><input id="prop-height" data-transform="height" type="number" min="0" step="any" value="—" disabled /></label>
              </div>
              <div class="property-row"><label for="prop-rotation">Rotation</label><input id="prop-rotation" class="compact-number" type="number" step="any" value="0" /></div>
              <div class="property-row"><label for="prop-shear">Shear</label><input id="prop-shear" class="compact-number" type="number" step="any" value="0" /></div>
              <div class="property-row"><span>Reference point</span><span class="anchor-grid">${[['top-left', '↖'], ['top', '↑'], ['top-right', '↗'], ['left', '←'], ['center', '●'], ['right', '→'], ['bottom-left', '↙'], ['bottom', '↓'], ['bottom-right', '↘']].map(([id, glyph]) => `<button type="button" class="anchor-cell" data-anchor="${id}" title="Reference point ${id}" aria-label="Reference point ${id}">${glyph}</button>`).join('')}</span></div>
              <div class="icon-action-grid transform-actions"><button type="button" data-reflect="horizontal" title="Flip horizontal">⇋</button><button type="button" data-reflect="vertical" title="Flip vertical">⇵</button><button type="button" data-action="transform-again" title="Repeat the last transform (Ctrl+Shift+D)">⟲</button><button type="button" data-action="transform-each" title="Transform each selected object on its own">⧅</button></div>
              <div class="property-inline-row"><button type="button" class="mini-icon-button" id="constrain-proportions" aria-pressed="false" title="Constrain width and height proportions">↔</button><span class="muted">Constrain proportions</span><button type="button" class="mini-icon-button" title="More transform options (not implemented)" disabled>⌗</button></div>
              <div class="property-row" id="corner-radius-row" hidden><label for="prop-corner-radius">Corner radius</label><input id="prop-corner-radius" class="compact-number" type="number" min="0" step="any" value="0" /></div>
              <div class="transform-grid corner-grid" id="corner-radii-row" hidden aria-label="Individual corner radii">${['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((name, i) => `<label class="property-field"><span title="${name}">${['↖', '↗', '↘', '↙'][i]}</span><input id="prop-corner-${i}" data-corner="${i}" type="number" min="0" step="any" value="0" /></label>`).join('')}</div>
            </section>

            <section class="panel-section selection-properties" id="appearance-properties">
              <div class="section-heading"><h3>Appearance</h3></div>
              <div class="appearance-row">
                <label class="appearance-label" for="fill-color"><span class="appearance-chip fill-chip">F</span>Fill</label>
                <div class="appearance-control color-field"><input id="fill-color" type="color" value="#4f8ef7" /><span id="fill-value">#4F8EF7</span></div>
              <div class="swatch-row" aria-label="Color swatches (applied to the active fill or stroke)"><button type="button" class="swatch swatch-none" data-swatch="none" title="None" aria-label="Set none"></button>${['#4f8ef7', '#1e3a8a', '#f5b942', '#e2574c', '#22c55e', '#a855f7', '#0ea5e9', '#111827'].map((color) => `<button type="button" class="swatch" data-swatch="${color}" style="background:${color}" title="${color}" aria-label="Set color ${color}"></button>`).join('')}</div>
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
              <div class="section-heading"><h3>Stroke</h3></div>
              <div class="property-row"><label for="prop-stroke-width">Weight</label><input id="prop-stroke-width" class="compact-number" type="number" min="0" step="any" value="2" /></div>
              <div class="property-row"><label for="prop-linecap">Cap</label><select id="prop-linecap" class="compact-select"><option value="butt">Butt</option><option value="round">Round</option><option value="square">Projecting</option><option value="mixed" disabled>Mixed</option></select></div>
              <div class="property-row"><label for="prop-linejoin">Join</label><select id="prop-linejoin" class="compact-select"><option value="miter">Miter</option><option value="round">Round</option><option value="bevel">Bevel</option><option value="mixed" disabled>Mixed</option></select></div>
              <div class="property-row"><label for="prop-dash">Dash</label><input id="prop-dash" class="compact-number" type="text" placeholder="e.g. 8 4" /></div>
              <div class="transform-grid dash-grid" aria-label="Dash and gap lengths"><label class="property-field"><span>dash</span><input id="prop-dash-1" data-dash-part="0" type="number" min="0" step="any" /></label><label class="property-field"><span>gap</span><input id="prop-gap-1" data-dash-part="1" type="number" min="0" step="any" /></label><label class="property-field"><span>dash</span><input id="prop-dash-2" data-dash-part="2" type="number" min="0" step="any" /></label><label class="property-field"><span>gap</span><input id="prop-gap-2" data-dash-part="3" type="number" min="0" step="any" /></label><label class="property-field"><span>dash</span><input id="prop-dash-3" data-dash-part="4" type="number" min="0" step="any" /></label><label class="property-field"><span>gap</span><input id="prop-gap-3" data-dash-part="5" type="number" min="0" step="any" /></label></div>
              <div class="property-row"><label for="prop-arrow-start">Arrow start</label><select id="prop-arrow-start" class="compact-select"><option value="none">None</option><option value="triangle">Triangle</option><option value="open">Open</option><option value="circle">Circle</option><option value="square">Square</option><option value="diamond">Diamond</option><option value="bar">Bar</option><option value="mixed" disabled>Mixed</option></select></div>
              <div class="property-row"><label for="prop-arrow-end">Arrow end</label><select id="prop-arrow-end" class="compact-select"><option value="none">None</option><option value="triangle">Triangle</option><option value="open">Open</option><option value="circle">Circle</option><option value="square">Square</option><option value="diamond">Diamond</option><option value="bar">Bar</option><option value="mixed" disabled>Mixed</option></select></div>
              <div class="property-row"><label for="prop-arrow-scale">Arrow scale</label><input id="prop-arrow-scale" class="compact-number" type="number" min="1" step="1" value="100" /></div>
              <div class="property-row"><label for="prop-stroke-align">Align</label><select id="prop-stroke-align" class="compact-select"><option value="center">Center</option><option value="inside">Inside</option><option value="outside">Outside</option><option value="mixed" disabled>Mixed</option></select></div>
              <div class="property-row"><label for="prop-miter">Miter limit</label><input id="prop-miter" class="compact-number" type="number" min="1" step="any" value="10" /></div>
              <div class="property-row"><span>Profile</span><span class="muted">Uniform</span></div>
            </section>

            <section class="panel-section selection-properties" id="align-properties">
              <div class="section-heading"><h3>Align</h3></div>
              <div class="icon-action-grid">
                <button type="button" data-align="left" title="Align left">⇤</button><button type="button" data-align="center-x" title="Horizontal center">↔</button><button type="button" data-align="right" title="Align right">⇥</button>
                <button type="button" data-align="top" title="Align top">⇡</button><button type="button" data-align="center-y" title="Vertical center">↕</button><button type="button" data-align="bottom" title="Align bottom">⇣</button>
              </div>
              <div class="property-row"><label for="align-target">Align to</label><select id="align-target" class="compact-select"><option value="selection">Selection bounds</option><option value="keyObject">Key object</option><option value="artboard">Artboard</option></select></div>
              <div class="icon-action-grid distribute-grid">
                <button type="button" data-distribute="x" title="Distribute horizontal spacing">⇹</button><button type="button" data-distribute="y" title="Distribute vertical spacing">⇳</button><button type="button" data-distribute="x" title="Distribute horizontal spacing">☷</button>
              </div>
              <div class="property-row distribute-fixed">
                <input id="distribute-value" type="number" value="16" aria-label="Spacing in px" />
                <button type="button" class="ui-button" id="distribute-fixed-x" title="Distribute horizontally with this exact gap">Space H</button>
                <button type="button" class="ui-button" id="distribute-fixed-y" title="Distribute vertically with this exact gap">Space V</button>
              </div>
            </section>

            <section class="panel-section selection-properties" id="pathfinder-properties">
              <div class="section-heading"><h3>Pathfinder</h3></div>
              <div class="icon-action-grid pathfinder-grid">
                <button type="button" data-action="pf-unite" title="Unite shapes" aria-label="Unite shapes"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.5 2.5h7v4h4v7h-7v-4h-4z" fill="currentColor" fill-opacity=".35" stroke="currentColor" stroke-linejoin="round"/><path d="M2.5 2.5h7v4h4v7h-7v-4h-4z" fill="none" stroke="currentColor" stroke-linejoin="round"/></svg></button>
                <button type="button" data-action="pf-minus" title="Minus front" aria-label="Minus front"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.5 2.5h7v4h-3v3h-4z" fill="currentColor" fill-opacity=".5"/><path d="M2.5 2.5h7v7h-7zM6.5 6.5h7v7h-7z" fill="none" stroke="currentColor" stroke-linejoin="round"/></svg></button>
                <button type="button" data-action="pf-intersect" title="Intersect" aria-label="Intersect"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6.5 6.5h3v3h-3z" fill="currentColor" fill-opacity=".65"/><path d="M2.5 2.5h7v7h-7zM6.5 6.5h7v7h-7z" fill="none" stroke="currentColor" stroke-linejoin="round"/></svg></button>
                <button type="button" data-action="pf-exclude" title="Exclude" aria-label="Exclude"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.5 2.5h7v4h-3v3h-4zM9.5 6.5h4v7h-7v-4h3z" fill="currentColor" fill-opacity=".45"/><path d="M2.5 2.5h7v7h-7zM6.5 6.5h7v7h-7z" fill="none" stroke="currentColor" stroke-linejoin="round"/></svg></button>
                <button type="button" data-action="pf-divide" title="Divide into regions" aria-label="Divide into regions"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.5 2.5h7v4h-3v3h-4zM6.5 6.5h3v3h-3zM9.5 6.5h4v7h-7v-4h3z" fill="currentColor" fill-opacity=".4"/><path d="M2.5 2.5h7v7h-7zM6.5 6.5h7v7h-7z" fill="none" stroke="currentColor" stroke-linejoin="round"/></svg></button>
                <button type="button" data-action="pf-trim" title="Trim hidden parts" aria-label="Trim hidden parts"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.5 2.5h7v4h-3v3h-4z" fill="currentColor" fill-opacity=".35"/><path d="M6.5 6.5h7v7h-7z" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-linejoin="round"/><path d="M2.5 2.5h7v7h-7z" fill="none" stroke="currentColor" stroke-linejoin="round"/></svg></button>
                <button type="button" data-action="pf-merge" title="Merge same-style areas" aria-label="Merge same-style areas"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.5 4h4v4h-4zM9.5 8h4v4h-4z" fill="currentColor" fill-opacity=".4" stroke="currentColor" stroke-linejoin="round"/><path d="M6.5 6.5h3M8 5v3" fill="none" stroke="currentColor" stroke-linecap="round"/></svg></button>
                <button type="button" data-action="pf-crop" title="Crop with the top object" aria-label="Crop with the top object"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.5 2.5h11v11h-11z" fill="none" stroke="currentColor" stroke-dasharray="1.5 1.5" stroke-linejoin="round"/><path d="M4.5 6.5h7v5h-7z" fill="currentColor" fill-opacity=".4" stroke="currentColor" stroke-linejoin="round"/><path d="M4.5 4.5h7" fill="none" stroke="currentColor" stroke-linecap="round"/></svg></button>
                <button type="button" data-action="pf-outline" title="Outline into edges" aria-label="Outline into edges"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.5 2.5h7v7h-7zM6.5 6.5h7v7h-7z" fill="none" stroke="currentColor" stroke-linejoin="round"/><path d="M6.5 6.5v3h3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg></button>
                <button type="button" data-action="make-compound" title="Make compound path (Ctrl+8)" aria-label="Make compound path"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2 2h12v12H2zM5 5v6h6V5z" fill="currentColor" fill-opacity=".28" fill-rule="evenodd" stroke="currentColor" stroke-linejoin="round"/></svg></button>
                <button type="button" data-action="release-compound" title="Release compound path" aria-label="Release compound path"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2 3h4v4H2zM10 9h4v4h-4z" fill="currentColor" fill-opacity=".3" stroke="currentColor" stroke-linejoin="round"/><path d="M6 5h3M9 5 7.5 3.5M9 5 7.5 6.5M10 11H7M7 11l1.5-1.5M7 11l1.5 1.5" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
                <button type="button" data-action="make-clipping" title="Make clipping mask (Ctrl+Alt+7)" aria-label="Make clipping mask"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2 3h12v10H2z" fill="none" stroke="currentColor" stroke-dasharray="1.5 1.5" stroke-linejoin="round"/><path d="M4 5h8v6H4z" fill="currentColor" fill-opacity=".35" stroke="currentColor" stroke-linejoin="round"/><path d="M5 8h6" fill="none" stroke="currentColor" stroke-linecap="round"/></svg></button>
                <button type="button" data-action="release-clipping" title="Release clipping mask" aria-label="Release clipping mask"><svg class="pathfinder-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2 3h12v10H2z" fill="none" stroke="currentColor" stroke-dasharray="1.5 1.5" stroke-linejoin="round"/><path d="M5 6h4v4H5z" fill="currentColor" fill-opacity=".35" stroke="currentColor" stroke-linejoin="round"/><path d="M9 8h4M11.5 6.5 13 8l-1.5 1.5" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
              </div>
            </section>

            <section class="panel-section selection-properties" id="color-properties">
              <div class="section-heading"><h3>Color</h3></div>
              <div class="color-spectrum" aria-label="Color spectrum preview"></div>
            </section>

            <section class="panel-section selection-properties" id="gradient-properties">
              <div class="section-heading"><h3>Gradient</h3></div>
              <div class="gradient-preview" id="gradient-preview"></div>
              <div id="gradient-stops"></div>
              <div class="property-row"><label for="prop-gradient-type">Type</label><select id="prop-gradient-type" class="compact-select"><option value="solid">Solid</option><option value="linear">Linear</option><option value="radial">Radial</option><option value="mixed" disabled>Mixed</option></select></div>
              <div class="property-row"><label for="prop-gradient-angle">Angle</label><input id="prop-gradient-angle" class="compact-number" type="number" min="-360" max="360" step="1" value="0" /></div>
            </section>

            <section class="panel-section selection-properties" id="transparency-properties">
              <div class="section-heading"><h3>Transparency</h3></div>
              <div class="property-row"><span>Opacity</span><span id="opacity-summary" class="muted">100%</span></div>
              <div class="property-row"><label for="prop-blend">Blend mode</label><select id="prop-blend" class="compact-select"><option value="normal">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option><option value="overlay">Overlay</option><option value="darken">Darken</option><option value="lighten">Lighten</option><option value="color-dodge">Color Dodge</option><option value="color-burn">Color Burn</option><option value="difference">Difference</option><option value="exclusion">Exclusion</option><option value="mixed" disabled>Mixed</option></select></div>
              <div class="property-row"><label for="prop-blur">Blur / feather (px)</label><input id="prop-blur" class="compact-number" type="number" min="0" max="500" step="0.5" value="0" /></div>
              <div class="transform-grid shadow-grid" aria-label="Drop shadow">
                <label class="property-field"><span>Sh X</span><input id="prop-shadow-x" type="number" step="1" value="0" /></label>
                <label class="property-field"><span>Sh Y</span><input id="prop-shadow-y" type="number" step="1" value="0" /></label>
                <label class="property-field"><span>Blur</span><input id="prop-shadow-blur" type="number" min="0" step="1" value="0" /></label>
                <label class="property-field"><span>Opac.</span><input id="prop-shadow-opacity" type="number" min="0" max="100" step="5" value="50" /></label>
                <label class="property-field"><span>Color</span><input id="prop-shadow-color" type="color" value="#000000" /></label>
              </div>
              <div class="property-row"><label for="prop-isolate">Isolate blending</label><input id="prop-isolate" type="checkbox" title="Blend the group's contents only with each other (groups)" /></div>
            </section>

            <section class="panel-section selection-properties" id="fur-properties">
              <div class="section-heading"><h3>Fur &amp; Edges</h3></div>
              <div class="transform-grid fur-grid" aria-label="Fur">
                <label class="property-field"><span>Count</span><input id="fur-count" type="number" min="10" max="4000" step="50" value="400" /></label>
                <label class="property-field"><span>Length</span><input id="fur-length" type="number" min="2" max="300" step="2" value="24" /></label>
                <label class="property-field"><span>Width</span><input id="fur-width" type="number" min="0.2" max="20" step="0.2" value="1.6" /></label>
                <label class="property-field"><span>Angle</span><input id="fur-angle" type="number" min="-360" max="360" step="5" value="90" /></label>
                <label class="property-field"><span>Spread</span><input id="fur-spread" type="number" min="0" max="180" step="2" value="18" /></label>
                <label class="property-field"><span>Curl</span><input id="fur-curl" type="number" min="0" max="2" step="0.05" value="0.35" /></label>
                <label class="property-field"><span>Tone</span><input id="fur-tone" type="number" min="0" max="1" step="0.05" value="0.35" /></label>
                <label class="property-field"><span>Seed</span><input id="fur-seed" type="number" min="0" max="9999" step="1" value="1" /></label>
              </div>
              <div class="property-row"><label for="fur-flow">Flow</label><select id="fur-flow" class="compact-select"><option value="uniform">Uniform</option><option value="radial">Radial</option></select></div>
              <div class="property-row"><button type="button" class="ui-button" id="fur-apply">Add fur</button></div>
              <div class="transform-grid fur-grid" aria-label="Roughen">
                <label class="property-field"><span>Rough</span><input id="rough-size" type="number" min="0" max="100" step="0.5" value="3" /></label>
                <label class="property-field"><span>Detail</span><input id="rough-spacing" type="number" min="1" max="100" step="1" value="8" /></label>
                <label class="property-field"><span>Smooth</span><input id="rough-smooth" type="checkbox" checked /></label>
              </div>
              <div class="property-row"><button type="button" class="ui-button" id="rough-apply">Roughen edges</button></div>
              <div class="property-row"><label for="blend-steps">Blend steps</label><input id="blend-steps" class="compact-number" type="number" min="1" max="100" step="1" value="5" /></div>
              <div class="property-row"><button type="button" class="ui-button" id="blend-apply" title="Select two closed shapes">Make blend</button></div>
            </section>

            <section class="panel-section selection-properties" id="type-properties">
              <div class="section-heading"><h3>Character &amp; Paragraph</h3></div>
                            <div class="property-row"><label for="prop-type-content">Content</label><input id="prop-type-content" class="compact-select" type="text" maxlength="200" /></div>
              <div class="property-row"><label for="prop-type-family">Family</label><select id="prop-type-family" class="compact-select"><option value="Arial, Helvetica, sans-serif">Arial</option><option value="Bahnschrift, &apos;DIN Alternate&apos;, &apos;Segoe UI&apos;, sans-serif">Bahnschrift (DIN)</option><option value="Georgia, serif">Georgia</option><option value="&apos;Times New Roman&apos;, serif">Times New Roman</option><option value="&apos;Courier New&apos;, monospace">Courier New</option><option value="Impact, sans-serif">Impact</option></select></div>
              <div class="transform-grid type-controls">
                <label class="property-field"><span>Size</span><input id="prop-type-size" type="number" min="4" max="400" step="1" /></label>
                <label class="property-field"><span>Weight</span><select id="prop-type-weight" class="compact-select"><option value="400">Regular</option><option value="700">Bold</option><option value="900">Black</option></select></label>
                <label class="property-field"><span>Tracking</span><input id="prop-type-tracking" type="number" min="-10" max="60" step="0.5" /></label>
                <label class="property-field"><span>Style</span><select id="prop-type-style" class="compact-select"><option value="normal">Normal</option><option value="italic">Italic</option></select></label>
                <label class="property-field"><span>Line</span><select id="prop-type-decoration" class="compact-select"><option value="none">None</option><option value="underline">Underline</option><option value="line-through">Strikethrough</option></select></label>
                <label class="property-field"><span>Align</span><select id="prop-type-anchor" class="compact-select"><option value="start">Left</option><option value="middle">Center</option><option value="end">Right</option></select></label>
              </div>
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
                <input type="search" id="layer-search" class="layer-search" placeholder="Search objects…" aria-label="Search objects" />
                <div id="layer-list" class="layer-list"></div>
              </div>
            </section>
            <section class="inspector-page" id="panel-assets" hidden>
              <div class="panel-section custom-swatches-panel">
                <div class="section-heading"><h3>Swatches</h3><span class="muted">Document palette</span></div>
                <div class="custom-swatch-create">
                  <input id="custom-swatch-color" type="color" value="#4f8ef7" aria-label="New swatch colour" />
                  <input id="custom-swatch-name" type="text" maxlength="32" placeholder="Swatch name" aria-label="Swatch name" />
                  <button type="button" class="ui-button" id="add-custom-swatch">Add</button>
                </div>
                <div class="custom-swatch-create">
                  <label class="property-row"><input type="checkbox" id="custom-swatch-global" /> <span>Global</span></label>
                  <input id="custom-swatch-group" type="text" maxlength="32" placeholder="Group (optional)" aria-label="Swatch group" />
                </div>
                <div class="property-row">
                  <select id="swatch-library" class="compact-select" aria-label="Swatch library">${Object.keys(LIBRARIES).map((n) => `<option>${n}</option>`).join('')}</select>
                  <button type="button" class="ui-button" id="swatch-library-add">Add library</button>
                </div>
                <div class="property-row">
                  <button type="button" class="ui-button" id="swatch-export">Export</button>
                  <button type="button" class="ui-button" id="swatch-import">Import</button>
                  <input type="file" id="swatch-import-file" accept="application/json,.json" hidden />
                </div>
                <div id="custom-swatch-list" class="custom-swatch-list"></div>
              </div>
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
        <div class="command-palette-backdrop" id="command-palette" hidden>
          <div class="command-palette" role="dialog" aria-modal="true" aria-label="Command palette">
            <input id="command-palette-input" type="text" placeholder="Type a command… (Esc to close)" aria-label="Command palette input" autocomplete="off" />
            <div id="command-palette-list" class="command-palette-list" role="listbox" aria-label="Commands"></div>
          </div>
        </div>
      </main>
    </div>`;

  const svg = document.querySelector('#editor-canvas');
  renderer = new SvgRenderer({ svg, store });
  interactions = new InteractionController({ svg, renderer });
  rulers = new Rulers(svg.parentElement, store, () => scheduleRender());
  ensureProofFilter(svg);
  libraryUi = mountLibraryPanels({ store, host: document.querySelector('#panel-assets'), onChange: () => scheduleRender() });
  workspace = mountWorkspace({ store, svg, section: libraryUi.section, tabsHost: document.querySelector('#open-docs'), onChange: () => scheduleRender(),
    tools: toolFamilies.flatMap((f) => f.tools).filter((t) => t.status === 'ready').map((t) => [t.id, t.label, t.shortcut || '']),
    layout: {
      get: () => ({ panel: document.querySelector('[data-panel-tab].active')?.dataset.panelTab || 'properties', rulers: store.showRulers.peek(), guides: store.showGuides.peek(), snap: store.snapToObjects.peek(), outline: viewState.outline }),
      apply: (l) => { switchPanel(l.panel || 'properties'); store.showRulers.value = !!l.rulers; store.showGuides.value = l.guides !== false; store.snapToObjects.value = !!l.snap; viewState.outline = !!l.outline; applyViewState(); scheduleRender(); },
    },
    toolDefaults: defaultToolKeys(),
    commands: COMMAND_LIST, shortcuts: { get: () => customShortcuts, set: (next) => { customShortcuts = next; saveShortcuts(next); } } });

  /* ---- Context menus (docs/architecture/08-CONTEXT-MENU-PLAN.md) ---- */
  let lastPointer = { x: 200, y: 200 };
  const contextMenu = new ContextMenu({ onRun: (item) => runContextItem(item), onClose: () => scheduleRender() });
  const documentHas = (test) => {
    const visit = (node) => test(node) || (node.children || []).some(visit);
    return store.doc.peek().layers.some((layer) => layer.shapes.some(visit));
  };
  const openContextMenu = ({ x, y, kind = 'canvas', layerId = null }) => {
    const layers = store.doc.peek().layers;
    const layer = layerId ? layers.find((item) => item.id === layerId) : null;
    const ctx = {
      target: layer ? 'layer' : kind,
      layer, layerCount: layers.length,
      selection: summarizeSelection(store.getSelectedShapes()),
      anchors: store.anchorCount(),
      isolated: Boolean(store.isolationId.peek()),
      canUndo: store.canUndo.peek(), canRedo: store.canRedo.peek(), canPaste: store.canPaste.peek(),
      canIsolate: store.getSelectedShapes().length === 1,
      hasLocked: documentHas((node) => node.locked), hasHidden: documentHas((node) => node.visible === false),
      flags: { outline: viewState.outline, pixel: viewState.pixel, proof: viewState.proof, rulers: store.showRulers.peek(), grid: store.showGrid.peek(), snapGrid: store.gridSize.peek() > 0, snapObjects: store.snapToObjects.peek(), guides: store.showGuides.peek(), guidesLocked: store.lockGuides.peek() },
    };
    contextMenu.open(x, y, buildContextMenu(ctx), { restoreFocus: null });
  };
  const runContextItem = (item) => {
    const command = item.command || '';
    const id = item.arg;
    if (command.startsWith('layer:')) {
      const action = command.slice(6);
      if (action === 'new') store.addLayer();
      else if (action === 'duplicate') store.duplicateLayer(id);
      else if (action === 'delete') store.deleteLayer(id);
      else if (action === 'toggle-visible') store.toggleLayerVisible(id);
      else if (action === 'toggle-template') store.toggleLayerTemplate(id);
      else if (action === 'select-objects') store.selectLayerObjects(id);
      else if (action === 'rename') { const name = prompt('Layer name', store.doc.peek().layers.find((l) => l.id === id)?.name || ''); if (name) store.renameLayer(id, name); }
      else if (action === 'colour') document.querySelector(`[data-layer-color="${id}"]`)?.click();
    } else if (command.startsWith('anchor')) {
      const modes = { 'anchor-corner': 'corner', 'anchor-smooth': 'smooth', 'anchor-symmetric': 'symmetric', 'anchor-cusp': 'cusp' };
      if (modes[command]) store.setSelectedAnchorMode(modes[command]);
      else if (command === 'anchor-delete') store.deleteSelectedAnchors();
      else if (command === 'anchor-add-midpoints') store.addAnchorMidpoints();
      else if (command === 'anchors-all') store.selectAllAnchorsOfPath();
      else if (command === 'anchors-inverse') store.invertAnchorSelection();
      else if (command === 'anchors-none') store.clearAnchorSelection();
    } else if (command) runCommand(command);
    updatePanels();
    scheduleRender();
  };
  interactions.onContextMenu = openContextMenu;
  svg.addEventListener('pointermove', (event) => { lastPointer = { x: event.clientX, y: event.clientY }; });
  // Keyboard: Menu key / Shift+F10 opens at the selection (or the last pointer position).
  addRenderListener(document, 'keydown', (event) => {
    if (!(event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) return;
    if (event.target.closest?.('input, textarea, select')) return;
    event.preventDefault();
    const box = store.selection.peek().length ? svg.querySelector('.selection-paths') : null;
    const rect = box?.getBoundingClientRect?.();
    const at = rect && rect.width ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : lastPointer;
    openContextMenu({ ...at, kind: store.selection.peek().length ? 'object' : 'canvas' });
  });
  // Touch: long-press opens the menu.
  let press = null;
  svg.addEventListener('pointerdown', (event) => {
    clearTimeout(press?.timer);
    if (event.pointerType !== 'touch') return;
    const start = { x: event.clientX, y: event.clientY };
    press = { start, timer: setTimeout(() => { press = null; svg.dispatchEvent(new MouseEvent('contextmenu', { clientX: start.x, clientY: start.y, bubbles: true, cancelable: true })); }, 550) };
  });
  svg.addEventListener('pointermove', (event) => { if (press && Math.hypot(event.clientX - press.start.x, event.clientY - press.start.y) > 8) { clearTimeout(press.timer); press = null; } });
  const cancelPress = () => { clearTimeout(press?.timer); press = null; };
  svg.addEventListener('pointerup', cancelPress);
  svg.addEventListener('pointercancel', cancelPress);
  // Layers panel rows.
  document.querySelector('#layer-list').addEventListener('contextmenu', (event) => {
    const objectRow = event.target.closest('[data-object-id]');
    const layerRow = event.target.closest('[data-layer-id]');
    if (!objectRow && !layerRow) return;
    event.preventDefault();
    if (objectRow) {
      if (!store.selection.peek().includes(objectRow.dataset.objectId)) store.select([objectRow.dataset.objectId]);
      scheduleRender();
      openContextMenu({ x: event.clientX, y: event.clientY, kind: 'object' });
    } else openContextMenu({ x: event.clientX, y: event.clientY, kind: 'canvas', layerId: layerRow.dataset.layerId });
  });
  // The tool rail and panels never show the browser's native menu.
  document.querySelector('.tool-rail')?.addEventListener('contextmenu', (event) => { if (!event.target.closest('[data-family-trigger], .tool-family')) event.preventDefault(); });

  // Integration hook for scripts, tests and automation (stable API):
  window.vectorizeEditor = { store, exportSvg, runCommand: (command) => runCommand(command) };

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
        .join('') + `<button type="button" class="tool-tearoff-handle" data-tearoff="${family.id}" title="Tear off this tool group" aria-label="Tear off ${escapeHtml(family.label)} tools">⋮</button>`;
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
  document.querySelector('#brush-options').addEventListener('click', (event) => {
    const button = event.target.closest('[data-brush-command]');
    if (button) { runCommand(button.dataset.brushCommand); scheduleRender(); }
  });
  document.querySelector('#anchor-options').addEventListener('click', (event) => {
    const button = event.target.closest('[data-anchor-mode]');
    if (button) { store.setSelectedAnchorMode(button.dataset.anchorMode); scheduleRender(); }
  });
  const optionBindings = [
    ['#opt-width', 'input', (el) => ({ width: Math.max(0.5, Number(el.value) || 5) })],
    ['#opt-smoothing', 'input', (el) => ({ smoothing: Number(el.value) })],
    ['#opt-taper', 'change', (el) => ({ taper: el.value })],
    ['#opt-taper-length', 'input', (el) => ({ taperAmount: Number(el.value) / 100 })],
    ['#opt-pressure', 'change', (el) => ({ pressure: el.checked })],
  ];
  for (const [selector, eventName, patch] of optionBindings) {
    const el = document.querySelector(selector);
    el.addEventListener(eventName, () => { store.setDrawingOptions(patch(el)); scheduleRender(); });
  }

  const menuItems = {
    File: [['New', 'new'], ['Open JSON…', 'open'], ['Import SVG…', 'open-svg'], ['Place image…', 'place-image'], ['Place image into selection…', 'place-image-into'], ['Save JSON', 'save'], ['Export SVG', 'svg'], ['Export PNG (1×)', 'png'], ['Restore autosave', 'restore-autosave'], ['Export PDF', 'export-pdf'], ['Export for Screens', 'export-screens']],
    Edit: [['Undo', 'undo'], ['Redo', 'redo'], ['Cut', 'cut'], ['Copy', 'copy'], ['Paste', 'paste'], ['Paste in front', 'paste-front'], ['Paste in back', 'paste-back'], ['Paste in place', 'paste-place'], ['Select all', 'select-all'], ['Deselect', 'deselect'], ['Duplicate', 'duplicate'], ['Delete', 'delete']],
    Object: [['Group', 'group'], ['Ungroup', 'ungroup'], ['Average Anchors', 'average-both'], ['Average Horizontally', 'average-horizontal'], ['Average Vertically', 'average-vertical'], ['Expand', 'expand'], ['Outline stroke', 'outline-stroke'], ['Expand Appearance', 'expand-appearance'], ['Split into Grid', 'split-grid'], ['Make Pattern', 'make-pattern'], ['Add shading', 'shade'], ['Add soft shading', 'soft-shade'], ['Add gradient shade', 'gradient-shade'], ['Add highlight', 'highlight'], ['Add fur', 'add-fur'], ['Scatter along path', 'scatter-path'], ['Release envelope', 'release-envelope'], ['Expand envelope', 'expand-envelope'], ['Bristle brush along path', 'bristle-brush'], ['Art brush along path', 'art-brush'], ['Pattern brush along path', 'pattern-brush'], ['Make opacity mask', 'make-opacity-mask'], ['Invert opacity mask', 'invert-opacity-mask'], ['Image fit: Cover', 'image-fit-cover'], ['Image fit: Contain', 'image-fit-contain'], ['Image fit: Stretch', 'image-fit-stretch'], ['Roughen', 'roughen'], ['Make blend', 'make-blend'], ['Draw inside', 'draw-inside'], ['Bring to front', 'front'], ['Bring forward', 'forward'], ['Send backward', 'backward'], ['Send to back', 'back'], ['Hide', 'hide'], ['Show all', 'show-all'], ['Rotate 90°', 'rotate-90'], ['Flip horizontal', 'flip-horizontal'], ['Flip vertical', 'flip-vertical'], ['Align left', 'align-left'], ['Center horizontally', 'align-center-x'], ['Align right', 'align-right'], ['Align top', 'align-top'], ['Center vertically', 'align-center-y'], ['Align bottom', 'align-bottom'], ['Distribute horizontally', 'distribute-x'], ['Distribute vertically', 'distribute-y'], ['Distribute left edges', 'distribute-left'], ['Distribute horizontal centers', 'distribute-center-x'], ['Distribute right edges', 'distribute-right'], ['Distribute top edges', 'distribute-top'], ['Distribute vertical centers', 'distribute-center-y'], ['Distribute bottom edges', 'distribute-bottom']],
    Type: [['Create text', 'unsupported-type']],
    Select: [['Select all', 'select-all'], ['Deselect', 'deselect'], ['---1', '---'], ['Same Fill', 'select-same-fill'], ['Same Stroke', 'select-same-stroke'], ['Same Opacity', 'select-same-opacity'], ['Inverse', 'select-inverse'], ['---2', '---'], ['Next Object Above', 'select-next-object'], ['Previous Object Below', 'select-previous-object']],
    Effect: [['Effects are not available for current geometry model', 'noop']],
    // A '---*' command paints a separator instead of an item.
    View: [['Fit artboard', 'fit'], ['Zoom in', 'zoom-in'], ['Zoom out', 'zoom-out'], ['---1', '---'], ['Show Rulers', 'toggle-rulers'], ['Rulers relative to artboard', 'artboard-rulers'], ['Reset Ruler Origin', 'reset-ruler-origin'], ['Show Guides', 'toggle-guides'], ['Lock Guides', 'lock-guides'], ['Make Guides from Selection', 'make-guides'], ['Clear Guides', 'clear-guides'], ['---g', '---'], ['Show Grid', 'show-grid'], ['Set Grid Spacing…', 'grid-spacing'], ['Snap to Grid', 'snap-grid'], ['Snap to objects', 'snap-objects'], ['---v', '---'], ['Rotate view clockwise', 'rotate-view-cw'], ['Rotate view counter-clockwise', 'rotate-view-ccw'], ['Reset view rotation', 'rotate-view-reset'], ['Outline view', 'view-outline'], ['Pixel Preview', 'pixel-preview'], ['CMYK soft proof', 'soft-proof'], ['Document colour mode: CMYK / RGB', 'color-mode-cmyk'], ['High-contrast chrome', 'contrast-cycle'], ['Artboard background…', 'artboard-background']],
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
      case 'place-image': placeMode = 'new'; document.querySelector('#place-image-input').click(); break;
      case 'place-image-into': placeMode = 'into'; document.querySelector('#place-image-input').click(); break;
      case 'image-fit-cover': store.setImageFit('cover'); break;
      case 'image-fit-contain': store.setImageFit('contain'); break;
      case 'image-fit-stretch': store.setImageFit('stretch'); break;
      case 'save': downloadFile(`${doc.name || 'vectorize'}.vectorize.json`, JSON.stringify({ format: 'vectorize', version: 1, document: doc }, null, 2), 'application/json'); break;
      case 'svg': downloadFile(`${doc.name || 'vectorize'}.svg`, exportSvg(doc), 'image/svg+xml'); break;
      case 'png': exportPng(doc); break;
      case 'restore-autosave': workspace?.restore(); break;
      case 'export-pdf': exportPdf(doc).then((n) => { store.statusText.value = `PDF exported (${n} page${n === 1 ? '' : 's'})`; }).catch((e) => alert(e.message)); break;
      case 'export-screens': exportForScreens(doc).then((names) => { store.statusText.value = `Exported ${names.length} files`; }).catch((e) => alert(e.message)); break;
      case 'undo': store.undo(); break;
      case 'redo': store.redo(); break;
      case 'select-all': store.selectAll(); break;
      case 'select-same-fill': store.selectSameAppearance('fill'); break;
      case 'select-same-stroke': store.selectSameAppearance('stroke'); break;
      case 'select-same-opacity': store.selectSameAppearance('opacity'); break;
      case 'select-inverse': store.selectInverse(); break;
      case 'select-next-object': store.selectRelativeObject('next'); break;
      case 'select-previous-object': store.selectRelativeObject('previous'); break;
      case 'average-both': store.averageSelectedAnchors('both'); break;
      case 'average-horizontal': store.averageSelectedAnchors('horizontal'); break;
      case 'average-vertical': store.averageSelectedAnchors('vertical'); break;
      case 'expand': store.expandSelected(); break;
      case 'deselect': store.clearSelection(); break;
      case 'cut': store.cutSelected(); break;
      case 'copy': store.copySelected(); break;
      case 'paste': store.pasteClipboard(); break;
      case 'duplicate': store.duplicateSelected(); break;
      case 'group': store.groupSelected(); break;
      case 'ungroup': store.ungroupSelected(); break;
      case 'expand-appearance': store.expandAppearanceSelected(); break;
      case 'make-pattern': store.makePatternFromSelection(); break;
      case 'split-grid': { const v = (window.prompt?.('Rows, columns, gutter (e.g. 3,4,8)', '2,2,0') || '').split(',').map(Number); if (v.length >= 2 && v.every(Number.isFinite)) store.splitIntoGrid({ rows: v[0], cols: v[1], rowGutter: v[2] || 0, colGutter: v[2] || 0 }); break; }
      case 'outline-stroke': store.outlineSelectedStrokes(); break;
      case 'shade': store.shadeSelected(); break;
      case 'release-envelope': store.releaseEnvelopeSelected(); break;
      case 'expand-envelope': store.expandEnvelopeSelected(); break;
      case 'rotate-view-cw': store.rotateViewBy(15); break;
      case 'rotate-view-ccw': store.rotateViewBy(-15); break;
      case 'rotate-view-reset': store.rotateViewBy(0, { absolute: true }); break;
      case 'bristle-brush': store.bristleBrushSelected({ seed: Math.floor(Math.random() * 1e6) }); break;
      case 'art-brush': store.brushAlongPath({ mode: 'stretch' }); break;
      case 'pattern-brush': store.brushAlongPath({ mode: 'tile' }); break;
      case 'scatter-path': store.scatterAlongPath(); break;
      case 'make-opacity-mask': store.makeOpacityMask(); break;
      case 'invert-opacity-mask': store.invertOpacityMask(); break;
      case 'add-fur': store.addFurToSelected(); break;
      case 'roughen': store.roughenSelected(roughSettings()); break;
      case 'make-blend': store.makeBlend(Number(document.querySelector('#blend-steps').value) || 5); break;
      case 'gradient-shade': store.gradientShadeSelected({ angle: 0, amount: 0.45 }); break;
      case 'soft-shade': store.shadeSelected({ feather: 10, amount: 0.3 }); break;
      case 'highlight': store.shadeSelected({ mode: 'highlight', feather: 8, amount: 0.2 }); break;
      case 'draw-inside': store.toggleDrawInside(); break;
      case 'smooth': store.smoothSelectedPaths(); break;
      case 'default-colors': store.patchSelectedStyle({ fill: '#4f8ef7', stroke: '#1e3a8a' }); break;
      case 'swap-colors': store.swapSelectedFillStroke(); break;
      case 'none-fill': store.patchSelectedStyle({ [colorTarget]: null }); break;
      case 'delete': store.deleteSelected(); break;
      case 'forward': store.arrangeSelected('forward'); break;
      case 'backward': store.arrangeSelected('backward'); break;
      case 'hide': store.hideSelected(); break;
      case 'show-all': store.showAll(); break;
      case 'paste-front': store.pasteClipboard('front'); break;
      case 'paste-back': store.pasteClipboard('back'); break;
      case 'paste-place': store.pasteClipboard('place'); break;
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
      case 'distribute-left': store.distributeSelected('x', 'start'); break;
      case 'distribute-center-x': store.distributeSelected('x', 'center'); break;
      case 'distribute-right': store.distributeSelected('x', 'end'); break;
      case 'distribute-top': store.distributeSelected('y', 'start'); break;
      case 'distribute-center-y': store.distributeSelected('y', 'center'); break;
      case 'distribute-bottom': store.distributeSelected('y', 'end'); break;
      case 'pf-unite': store.pathfinderOp('unite'); break;
      case 'pf-minus': store.pathfinderOp('minus-front'); break;
      case 'pf-intersect': store.pathfinderOp('intersect'); break;
      case 'pf-exclude': store.pathfinderOp('exclude'); break;
      case 'pf-divide': store.pathfinderOp('divide'); break;
      case 'pf-trim': store.pathfinderOp('trim'); break;
      case 'pf-merge': store.pathfinderOp('merge'); break;
      case 'pf-crop': store.pathfinderOp('crop'); break;
      case 'pf-outline': store.pathfinderOp('outline'); break;
      case 'join': store.joinSelectedPaths(); break;
      case 'offset-path': store.offsetSelectedPath(); break;
      case 'outline-stroke': store.outlineSelectedStroke(); break;
      case 'make-compound': store.makeCompoundPath(); break;
      case 'release-compound': store.releaseCompoundPath(); break;
      case 'make-clipping': store.makeClippingMask(); break;
      case 'release-clipping': store.releaseClippingMask(); break;
      case 'lock': store.lockSelected(); break;
      case 'unlock-all': store.unlockAll(); break;
      case 'isolate': store.isolateSelection(); break;
      case 'exit-isolation': store.exitIsolation(); break;
      case 'transform-again': store.transformAgain(); break;
      case 'transform-each': store.transformEach(); break;
      case 'fit': store.resetView(); break;
      case 'show-grid':
        store.showGrid.value = !store.showGrid.peek();
        scheduleRender();
        break;
      case 'grid-spacing': {
        const answer = window.prompt('Grid spacing in document units (0 disables snapping):', String(store.gridSize.peek() || 16));
        if (answer !== null) { store.setGridSize(answer); scheduleRender(); }
        break;
      }
      case 'snap-grid':
        store.setGridSize(store.gridSize.peek() ? 0 : 16);
        scheduleRender();
        break;
      case 'zoom-in': store.zoom(1.25); break;
      case 'zoom-out': store.zoom(0.8); break;
      case 'snap-objects': store.snapToObjects.value = !store.snapToObjects.peek(); store.statusText.value = store.snapToObjects.peek() ? 'Snap to objects on (hold Ctrl/Cmd to bypass)' : 'Snap to objects off (hold Ctrl/Cmd to snap)'; break;
      case 'artboard-rulers': store.toggleArtboardRulers(); break;
      case 'reset-ruler-origin': store.resetRulerOrigin(); break;
      case 'toggle-rulers': store.toggleRulers(); break;
      case 'toggle-guides': store.toggleGuides(); break;
      case 'lock-guides': store.toggleLockGuides(); break;
      case 'make-guides': store.guidesFromSelection(); break;
      case 'clear-guides': store.clearGuides(); break;
      case 'view-outline': viewState.outline = !viewState.outline; applyViewState(); store.statusText.value = viewState.outline ? 'Outline view' : 'Preview view'; break;
      case 'color-mode-cmyk': { const mode = store.toggleColorMode(); viewState.proof = mode === 'cmyk'; applyViewState(); updatePanels?.(); break; }
      case 'solid-fill': {
        const leaf = firstLeaf(store.getSelectedShapes()[0]);
        store.patchSelectedStyle({ fill: leaf?.style?.fill || leaf?.style?.fillGradient?.stops?.[0]?.color || '#4f8ef7', fillGradient: null });
        break;
      }
      case 'gradient-fill': {
        const leaf = firstLeaf(store.getSelectedShapes()[0]);
        const base = leaf?.style?.fill || '#4f8ef7';
        store.patchSelectedStyle({ fill: base, fillGradient: leaf?.style?.fillGradient || { type: 'linear', angle: 0, stops: [{ offset: 0, color: base, opacity: 1 }, { offset: 1, color: '#ffffff', opacity: 1 }] } });
        break;
      }
      case 'draw-normal': store.setDrawMode('normal'); break;
      case 'draw-behind': store.setDrawMode('behind'); break;
      case 'cycle-draw-mode': store.setDrawMode({ normal: 'behind', behind: 'inside', inside: 'normal' }[store.currentDrawMode()]); break;
      case 'screen-mode': {
        const next = { normal: 'menu', menu: 'full', full: 'normal' }[document.body.dataset.screenMode || 'normal'];
        document.body.dataset.screenMode = next;
        store.statusText.value = { normal: 'Normal screen mode', menu: 'Full screen with menu bar', full: 'Full screen (Esc or F to exit)' }[next];
        window.dispatchEvent(new Event('resize'));
        break;
      }
      case 'toolbar-columns': document.querySelector('#toolbar-columns')?.click(); break;
      case 'release-blend': store.releaseBlendSelected(); break;
      case 'move-by': {
        const answer = prompt('Move by (horizontal, vertical) in px', '10, 0');
        if (answer) { const [dx, dy] = answer.split(/[ ,]+/).map(Number); if (Number.isFinite(dx)) store.moveSelectedBy(dx, Number.isFinite(dy) ? dy : 0); }
        break;
      }
      case 'envelope-arc': case 'envelope-arch': case 'envelope-bulge': case 'envelope-wave': case 'envelope-flag': case 'envelope-twist': case 'envelope-squeeze':
        store.envelopeDistortSelected(command.slice(9), 0.5); break;
      case 'pixel-preview': viewState.pixel = !viewState.pixel; applyViewState(); store.statusText.value = viewState.pixel ? 'Pixel preview (aliased, no anti-aliasing)' : 'Pixel preview off'; break;
      case 'soft-proof': viewState.proof = !viewState.proof; applyViewState(); store.statusText.value = viewState.proof ? 'CMYK soft proof (display only)' : 'Soft proof off'; break;
      case 'contrast-cycle': applyChromeContrast(nextChromeContrast()); break;
      case 'contrast-auto': applyChromeContrast('auto'); break;
      case 'contrast-high': applyChromeContrast('high'); break;
      case 'contrast-normal': applyChromeContrast('normal'); break;
      case 'artboard-background':
        store.setArtboardBackground(promptArtboardBackground());
        renderer?.render();
        break;
      case 'panel-properties': switchPanel('properties'); break;
      case 'panel-layers': switchPanel('layers'); break;
      case 'panel-assets': switchPanel('assets'); break;
      case 'shortcuts': alert('V Select · A Direct Selection · M Rectangle · L Ellipse · \\ Line · P Pen · Shift+~ Curvature · N Pencil · B Brush · T Type · I Eyedropper · Y Magic Wand · Q Lasso · Shift+E Eraser · Shift+M Shape Builder · R Rotate · O Reflect · S Scale · E Free Transform · C Scissors · Shift+W Width · Shift+R Warp · Shift+B Blob Brush · G Gradient · U Mesh · K Live Paint Bucket · Shift+L Live Paint Selection · J Column Graph · Shift+S Symbol Sprayer · Shift+T Touch Type · Shift+O Artboard · Shift+K Slice · Shift+P / Shift+V Perspective · = and - Add/Delete Anchor · [ and ] Brush or eraser size · Alt Draw or resize from centre, Alt-drag copy, Alt-click zoom out · Arrow keys while drawing change sides, points or divisions · Ctrl/Cmd+K Command palette · Enter Isolate group · Esc Exit isolation / deselect · Arrows Nudge · Ctrl/Cmd+G Group · Ctrl/Cmd+Shift+G Ungroup · Ctrl/Cmd+D Duplicate · Ctrl/Cmd+Shift+D Transform Again · Ctrl/Cmd+Shift+] Front · Ctrl/Cmd+Shift+[ Back · Ctrl/Cmd+8 Compound path · Ctrl/Cmd+Alt+7 Clipping mask · Ctrl/Cmd+2 Lock · Ctrl/Cmd+Z Undo · Ctrl/Cmd+Y Redo · Delete Remove\n\nShift: click or marquee adds to the selection · drag a rotation handle snaps to 45° · drag a rectangle/ellipse draws a square/circle · drag a line snaps to 45° · move keeps the drag length on the nearest 45° direction · drag a Bézier handle snaps its direction to 45° · drag a transform handle keeps the aspect ratio · Arrow nudges 10 units instead of 1\n\nView: View menu → High-contrast chrome cycles Auto → High → Normal (os prefers-contrast is honored in Auto) · View → Artboard background paints the artboard any colour; a darker backdrop makes light artwork visible.'); break;
      case 'support': alert('Implemented: selection, primitive drawing, transform (9 reference points, shear, repeat), appearance, layers with locking and reordering, group isolation, arrange, alignment, Boolean Pathfinder, compound paths, clipping masks, View preferences (high-contrast chrome, artboard background), JSON/SVG export and every tool in the toolbar.');; break;
      case 'unsupported-type': alert('Text layout is not implemented yet.'); break;
    }
    menuPopover.hidden = true;
    scheduleRender();
  };

  /* ---------------------------------------------------------------- */
  /* Command palette (Ctrl/Cmd+K).                                     */
  /* ---------------------------------------------------------------- */
  const palette = document.querySelector('#command-palette');
  const paletteInput = document.querySelector('#command-palette-input');
  const paletteList = document.querySelector('#command-palette-list');
  let paletteIndex = 0;
  let paletteMatches = [];
  const renderPaletteList = () => {
    const query = paletteInput.value.trim().toLowerCase();
    paletteMatches = COMMAND_LIST.filter(([, label]) => label.toLowerCase().includes(query));
    paletteIndex = Math.min(paletteIndex, Math.max(0, paletteMatches.length - 1));
    paletteList.innerHTML = paletteMatches.map(([id, label], index) =>
      `<button type="button" class="command-palette-item ${index === paletteIndex ? 'active' : ''}" data-palette-command="${id}" role="option" aria-selected="${index === paletteIndex}">${escapeHtml(label)}</button>`
    ).join('') || '<div class="command-palette-empty">No matching commands</div>';
  };
  const closePalette = () => {
    palette.hidden = true;
  };
  paletteInput.addEventListener('input', () => { paletteIndex = 0; renderPaletteList(); });
  paletteList.addEventListener('click', (event) => {
    const item = event.target.closest('[data-palette-command]');
    if (!item) return;
    closePalette();
    runCommand(item.dataset.paletteCommand);
  });
  palette.addEventListener('pointerdown', (event) => {
    if (event.target === palette) closePalette();
  });
  // Capture-phase key handling so the editor's own shortcuts stay quiet
  // while the palette is open and the input keeps typing normally.
  addRenderListener(document, 'keydown', (event) => {
    const paletteOpen = !palette.hidden;
    if (!paletteOpen && !/input|textarea|select/i.test(event.target?.tagName || '') && !event.isComposing) {
      const command = customShortcuts[comboFromEvent(event) || ''];
      if (command) { event.preventDefault(); event.stopImmediatePropagation(); runCommand(command); scheduleRender(); return; }
    }
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && ['r', ';'].includes(event.key.toLowerCase()) && !/input|textarea|select/i.test(event.target?.tagName || '')) {
      event.preventDefault();
      if (event.key === ';') store.toggleGuides(); else store.toggleRulers();
      scheduleRender();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (paletteOpen) {
        closePalette();
      } else {
        palette.hidden = false;
        paletteInput.value = '';
        paletteIndex = 0;
        renderPaletteList();
        paletteInput.focus();
      }
      return;
    }
    if (!paletteOpen) return;
    event.stopImmediatePropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      closePalette();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      paletteIndex = Math.min(paletteIndex + 1, Math.max(0, paletteMatches.length - 1));
      renderPaletteList();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      paletteIndex = Math.max(paletteIndex - 1, 0);
      renderPaletteList();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const match = paletteMatches[paletteIndex];
      if (match) {
        closePalette();
        runCommand(match[0]);
      }
    }
  }, { capture: true });
  document.querySelectorAll('[data-panel-tab]').forEach((button) => button.addEventListener('click', () => switchPanel(button.dataset.panelTab)));
  document.querySelectorAll('[data-menu]').forEach((button) => {
    button.addEventListener('click', () => {
      const name = button.dataset.menu;
      const items = menuItems[name] || [];
      menuPopover.innerHTML = items.map(([label, command]) => {
        // Entries are [label, command]; a '---*' command paints a separator.
        if (typeof command === 'string' && command.startsWith('---')) return '<div class="menu-separator" role="separator"></div>';
        const disabled = command === 'noop' || command === 'unsupported-type';
        return `<button type="button" class="menu-item" data-command="${command}" ${disabled ? 'disabled' : ''}>${escapeHtml(label)}</button>`;
      }).join('');
      menuPopover.hidden = false;
      menuPopover.style.left = `${button.offsetLeft}px`;
      menuPopover.style.top = `${button.offsetTop + button.offsetHeight}px`;
      // Stateful entries show their current value instead of a checkmark.
      const contrastOn = getChromeContrast() === 'high' || (getChromeContrast() === 'auto' && isHighChromeContrast());
      menuPopover.querySelector('[data-command="snap-objects"]')?.setAttribute('aria-checked', String(store.snapToObjects.peek()));
      menuPopover.querySelector('[data-command="contrast-cycle"]')?.setAttribute('aria-checked', String(contrastOn));
      menuPopover.querySelector('[data-command="artboard-background"]')?.setAttribute('aria-checked', String(store.artboardBackground.peek() !== '#ffffff'));
      for (const item of menuPopover.querySelectorAll('[data-command]')) {
        item.addEventListener('click', () => runCommand(item.dataset.command));
      }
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
  const readImageFile = (file) => new Promise((resolve, reject) => {
    if (!/^image\/(png|jpe?g|gif|webp|avif)$/.test(file.type)) { reject(new Error('Unsupported image type')); return; }
    if (file.size > 15_000_000) { reject(new Error('Image is larger than 15 MB')); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the file'));
    reader.onload = () => {
      const href = String(reader.result);
      const probe = new Image();
      probe.onerror = () => reject(new Error('Not a valid image'));
      probe.onload = () => resolve({ href, width: probe.naturalWidth, height: probe.naturalHeight, name: file.name.replace(/\.[^.]+$/, '') });
      probe.src = href;
    };
    reader.readAsDataURL(file);
  });
  const placeFile = async (file, mode, at = null) => {
    try { store.placeImage(await readImageFile(file), { intoSelection: mode === 'into', at }); } catch (error) { alert(`Could not place image: ${error.message}`); }
    scheduleRender();
  };
  document.querySelector('#place-image-input').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (file) await placeFile(file, placeMode);
    event.target.value = '';
  });
  const canvasHost = document.querySelector('#editor-canvas');
  canvasHost.addEventListener('dragover', (event) => { if ([...(event.dataTransfer?.types || [])].includes('Files')) event.preventDefault(); });
  canvasHost.addEventListener('drop', async (event) => {
    const file = [...(event.dataTransfer?.files || [])].find((f) => f.type.startsWith('image/'));
    if (!file) return;
    event.preventDefault();
    const vp = store.viewport.peek();
    const rect = canvasHost.getBoundingClientRect();
    await placeFile(file, 'new', screenToWorld(vp, { x: event.clientX - rect.left, y: event.clientY - rect.top }));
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
  document.querySelector('#layer-search')?.addEventListener('input', () => scheduleRender());
  document.querySelector('#artboard-prev').addEventListener('click', () => { store.goToArtboard(store.activeArtboard.peek() - 1); scheduleRender(); });
  document.querySelector('#artboard-next').addEventListener('click', () => { store.goToArtboard(store.activeArtboard.peek() + 1); scheduleRender(); });
  document.querySelector('#add-layer').addEventListener('click', () => {
    store.addLayer();
    scheduleRender();
  });

  renderCustomSwatches();
  document.querySelector('#add-custom-swatch').addEventListener('click', () => {
    const color = document.querySelector('#custom-swatch-color').value.toLowerCase();
    const nameInput = document.querySelector('#custom-swatch-name');
    const name = nameInput.value.trim() || color.toUpperCase();
    if (customSwatches.some((item) => item.color === color && item.name.toLowerCase() === name.toLowerCase())) return;
    if (customSwatches.length >= 128) { alert('The custom palette can contain up to 128 swatches.'); return; }
    customSwatches = [...customSwatches, normalizeSwatch({ color, name, global: document.querySelector('#custom-swatch-global').checked, group: document.querySelector('#custom-swatch-group').value })];
    saveCustomSwatches();
    renderCustomSwatches();
    nameInput.value = '';
  });
  document.querySelector('#custom-swatch-list').addEventListener('input', (event) => {
    const edit = event.target.closest('[data-global-edit]');
    if (!edit) return;
    const item = customSwatches[Number(edit.dataset.globalEdit)];
    if (!item) return;
    item.color = edit.value.toLowerCase();
    saveCustomSwatches();
    store.updateGlobalSwatch(item.id, item.color);
    scheduleRender();
  });
  document.querySelector('#swatch-library-add').addEventListener('click', () => {
    const added = libraryToSwatches(document.querySelector('#swatch-library').value)
      .filter((n) => !customSwatches.some((o) => o.color === n.color && o.group === n.group));
    customSwatches = [...customSwatches, ...added].slice(0, 256);
    saveCustomSwatches(); renderCustomSwatches();
  });
  document.querySelector('#swatch-export').addEventListener('click', () => {
    downloadBlob('swatches.json', new Blob([serializeLibrary(customSwatches)], { type: 'application/json' }));
  });
  document.querySelector('#swatch-import').addEventListener('click', () => document.querySelector('#swatch-import-file').click());
  document.querySelector('#swatch-import-file').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      customSwatches = [...customSwatches, ...parseLibrary(await file.text())].slice(0, 256);
      saveCustomSwatches(); renderCustomSwatches();
    } catch (error) { alert(error.message); }
  });
  document.querySelector('#custom-swatch-list').addEventListener('click', (event) => {
    const apply = event.target.closest('[data-custom-swatch-use]');
    const remove = event.target.closest('[data-custom-swatch-delete]');
    if (apply) {
      const item = customSwatches[Number(apply.dataset.customSwatchUse)];
      if (!item) return;
      store.applySwatchToSelection(item, colorTarget);
      scheduleRender();
    } else if (remove) {
      customSwatches.splice(Number(remove.dataset.customSwatchDelete), 1);
      saveCustomSwatches();
      renderCustomSwatches();
    }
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
  for (const axis of ['x', 'y']) document.querySelector(`#distribute-fixed-${axis}`)?.addEventListener('click', () => {
    store.distributeSelected(axis, 'gap', Number(document.querySelector('#distribute-value').value) || 0); scheduleRender();
  });
  document.querySelectorAll('[data-distribute]').forEach((button) => button.addEventListener('click', () => {
    store.distributeSelected(button.dataset.distribute); scheduleRender();
  }));
  document.querySelectorAll('[data-swatch]').forEach((button) => button.addEventListener('click', () => {
    const value = button.dataset.swatch === 'none' ? null : button.dataset.swatch;
    store.patchSelectedStyle(withVisibleStroke({ [colorTarget]: value }));
    scheduleRender();
  }));
  document.querySelectorAll('[data-color-target]').forEach((button) => button.addEventListener('click', () => {
    const target = button.dataset.colorTarget;
    if (colorTarget === target) document.querySelector(`#${target}-color`).click();
    else { colorTarget = target; syncColorTarget(); }
  }));
  document.querySelectorAll('.appearance-chip').forEach((chip) => chip.addEventListener('click', () => {
    colorTarget = chip.classList.contains('stroke-chip') ? 'stroke' : 'fill'; syncColorTarget();
  }));
  document.querySelector('#align-target').addEventListener('change', (event) => {
    store.setAlignTarget(event.target.value); scheduleRender();
  });
  document.querySelector('#prop-shear').addEventListener('change', (event) => {
    const value = Number(event.target.value);
    if (!Number.isFinite(value)) return;
    store.setSelectedShear(value); scheduleRender();
  });
  document.querySelectorAll('[data-anchor]').forEach((button) => button.addEventListener('click', () => {
    store.setTransformAnchor(button.dataset.anchor); scheduleRender();
  }));

  // Rail clicks (current-tool buttons and flyout items) are delegated so
  // dynamically rebound family buttons keep working after updates.
  document.querySelector('.tool-rail').addEventListener('click', (event) => {
    const button = event.target.closest('[data-tool]');
    if (!button) return;
    // Alt+click on a grouped tool cycles to the next tool of its group.
    if (event.altKey && button.hasAttribute('data-family-current')) {
      const family = toolFamilies.find((item) => item.id === button.dataset.familyCurrent);
      const ready = family?.tools.filter((tool) => tool.status === 'ready') || [];
      if (ready.length > 1) {
        const index = ready.findIndex((tool) => tool.id === button.dataset.toolId);
        const next = ready[(index + 1) % ready.length];
        toolMemory[family.id] = next.id;
        saveToolMemory(toolMemory);
        store.setActiveTool(next.id);
        syncFamilyTools();
        scheduleRender();
        return;
      }
    }
    store.setActiveTool(button.dataset.tool);
    syncFamilyTools();
    scheduleRender();
  });

  /* ---- Toolbar chrome: single/double column, Edit Toolbar, tear-off, screen mode ---- */
  const TOOLBAR_KEY = 'vectorize.toolbar';
  let toolbarPrefs = { columns: null, hidden: [] };
  try { toolbarPrefs = { ...toolbarPrefs, ...JSON.parse(localStorage.getItem(TOOLBAR_KEY) || '{}') }; } catch { /* defaults */ }
  const saveToolbarPrefs = () => { try { localStorage.setItem(TOOLBAR_KEY, JSON.stringify(toolbarPrefs)); } catch { /* private mode */ } };
  const railElement = document.querySelector('.tool-rail');
  const workspaceElement = document.querySelector('.workspace');
  const columnsButton = document.querySelector('#toolbar-columns');
  const applyToolbar = () => {
    const double = toolbarPrefs.columns == null ? window.innerHeight < 1000 : toolbarPrefs.columns === 2;
    railElement.classList.toggle('two-col', double);
    workspaceElement.style.setProperty('--rail-w', double ? '92px' : '48px');
    columnsButton.textContent = double ? '»' : '«';
    columnsButton.setAttribute('aria-pressed', String(double));
    const hidden = new Set(toolbarPrefs.hidden);
    document.querySelectorAll('.tool-family').forEach((node) => { node.hidden = hidden.has(node.dataset.family); });
  };
  columnsButton.addEventListener('click', () => {
    const double = railElement.classList.contains('two-col');
    toolbarPrefs.columns = double ? 1 : 2;
    saveToolbarPrefs(); applyToolbar(); scheduleRender();
  });
  applyToolbar();

  const toolbarEditor = document.querySelector('#toolbar-editor');
  const editButton = document.querySelector('#edit-toolbar');
  const renderToolbarEditor = () => {
    const hidden = new Set(toolbarPrefs.hidden);
    toolbarEditor.innerHTML = `<div class="toolbar-editor-head"><strong>Toolbar</strong><span><button type="button" data-toolbar-preset="basic">Basic</button><button type="button" data-toolbar-preset="advanced">Advanced</button></span></div>
      <div class="toolbar-editor-list">${toolFamilies.map((family) => `<label class="toolbar-editor-row"><input type="checkbox" data-toolbar-family="${family.id}" ${hidden.has(family.id) ? '' : 'checked'} /><span class="toolbar-editor-icon">${toolIconHtml(family.tools[0].id, 16)}</span><span>${escapeHtml(family.label)}</span><small>${family.tools.length > 1 ? family.tools.length : ''}</small></label>`).join('')}</div>
      <p class="muted toolbar-editor-hint">Hidden tools keep their keyboard shortcuts.</p>`;
  };
  const closeToolbarEditor = () => { toolbarEditor.hidden = true; editButton.setAttribute('aria-expanded', 'false'); };
  editButton.addEventListener('click', () => {
    if (!toolbarEditor.hidden) { closeToolbarEditor(); return; }
    renderToolbarEditor();
    toolbarEditor.hidden = false;
    editButton.setAttribute('aria-expanded', 'true');
    const rect = railElement.getBoundingClientRect();
    toolbarEditor.style.left = `${Math.round(rect.right + 8)}px`;
    toolbarEditor.style.bottom = '12px';
  });
  toolbarEditor.addEventListener('change', (event) => {
    const box = event.target.closest('[data-toolbar-family]');
    if (!box) return;
    const hidden = new Set(toolbarPrefs.hidden);
    if (box.checked) hidden.delete(box.dataset.toolbarFamily); else hidden.add(box.dataset.toolbarFamily);
    toolbarPrefs.hidden = [...hidden]; saveToolbarPrefs(); applyToolbar();
  });
  toolbarEditor.addEventListener('click', (event) => {
    const preset = event.target.closest('[data-toolbar-preset]');
    if (!preset) return;
    toolbarPrefs.hidden = preset.dataset.toolbarPreset === 'basic' ? [...ADVANCED_ONLY] : [];
    saveToolbarPrefs(); applyToolbar(); renderToolbarEditor();
  });
  addRenderListener(document, 'pointerdown', (event) => {
    if (!toolbarEditor.hidden && !event.target.closest('#toolbar-editor, #edit-toolbar')) closeToolbarEditor();
  });

  // Footer: drawing modes.
  document.querySelectorAll('[data-draw-mode]').forEach((button) => button.addEventListener('click', () => {
    store.setDrawMode(button.dataset.drawMode); updatePanels(); scheduleRender();
  }));

  // Tear-off: drag a flyout's handle out to keep that tool group as a floating palette.
  const tearOff = (familyId) => {
    const family = toolFamilies.find((item) => item.id === familyId);
    if (!family || document.querySelector(`.tool-tearoff[data-tearoff-family="${familyId}"]`)) return;
    const palette = document.createElement('div');
    palette.className = 'tool-tearoff';
    palette.dataset.tearoffFamily = familyId;
    palette.setAttribute('role', 'toolbar');
    palette.setAttribute('aria-label', `${family.label} tools`);
    palette.innerHTML = `<div class="tool-tearoff-head"><span>${escapeHtml(family.label)}</span><button type="button" class="tool-tearoff-close" aria-label="Close ${escapeHtml(family.label)} palette">×</button></div>${family.tools.filter((tool) => tool.status === 'ready').map((tool) => `<button type="button" class="tool-button tool-tearoff-tool" data-tool="${tool.id}" title="${escapeHtml(tool.label)}${tool.shortcut ? ` (${escapeHtml(tool.shortcut)})` : ''}" aria-label="${escapeHtml(tool.label)}"><span class="tool-glyph">${toolIconHtml(tool.id) || escapeHtml(tool.glyph)}</span></button>`).join('')}`;
    const rail = railElement.getBoundingClientRect();
    palette.style.left = `${Math.round(rail.right + 24 + document.querySelectorAll('.tool-tearoff').length * 14)}px`;
    palette.style.top = `${Math.round(rail.top + 24 + document.querySelectorAll('.tool-tearoff').length * 14)}px`;
    document.body.append(palette);
    palette.addEventListener('click', (event) => {
      if (event.target.closest('.tool-tearoff-close')) { palette.remove(); return; }
      const toolButton = event.target.closest('[data-tool]');
      if (!toolButton) return;
      store.setActiveTool(toolButton.dataset.tool); syncFamilyTools(); updatePanels(); scheduleRender();
    });
    const head = palette.querySelector('.tool-tearoff-head');
    head.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button')) return;
      const startX = event.clientX - palette.offsetLeft, startY = event.clientY - palette.offsetTop;
      const move = (e) => { palette.style.left = `${e.clientX - startX}px`; palette.style.top = `${e.clientY - startY}px`; };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });
    updatePanels();
  };
  document.addEventListener('click', (event) => {
    const handle = event.target.closest('[data-tearoff]');
    if (!handle) return;
    tearOff(handle.dataset.tearoff);
    flyoutMenus.forEach((entry) => entry.close());
  });

  // Illustrator's drawing and screen-mode keys (not while typing).
  addRenderListener(document, 'keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const key = event.key;
    if (key === 'Escape' && document.body.dataset.screenMode === 'full') { runCommand('screen-mode'); return; }
    const map = { x: 'x', X: 'swap-colors', d: 'default-colors', D: 'cycle-draw-mode', '/': 'none-fill', ',': 'solid-fill', '.': 'gradient-fill', f: 'screen-mode', F: 'screen-mode' };
    const command = map[key];
    if (!command) return;
    event.preventDefault();
    if (command === 'x') { colorTarget = colorTarget === 'fill' ? 'stroke' : 'fill'; syncColorTarget(); return; }
    runCommand(command); scheduleRender();
  });
    document.querySelector('#undo').addEventListener('click', () => { store.undo(); scheduleRender(); });
  document.querySelector('#redo').addEventListener('click', () => { store.redo(); scheduleRender(); });
  document.querySelector('#fit').addEventListener('click', () => { store.resetView(); scheduleRender(); });
  // Inspector edits are committed on change (not every keystroke), so each
  // edit produces one clean Undo/Redo entry.
  // Colour pickers preview live while dragging (one replaceable history step)
  // and commit when the picker closes.
  const colorPatch = (target, value) => {
    colorTarget = target;
    if (target === 'fill') {
      const first = firstLeaf(store.getSelectedShapes()[0]);
      if (first?.style?.fillGradient) {
        const stops = first.style.fillGradient.stops.map((stop, index) => (index === 0 ? { ...stop, color: value } : stop));
        return { fill: value, fillGradient: { ...first.style.fillGradient, stops } };
      }
      return { fill: value };
    }
    return withVisibleStroke({ stroke: value });
  };
  let liveColorStep = false;
  for (const target of ['fill', 'stroke']) {
    const input = document.querySelector(`#${target}-color`);
    input.addEventListener('input', (event) => {
      if (!store.getSelectedShapes().length) return;
      if (liveColorStep) store.undo();
      store.patchSelectedStyle(colorPatch(target, event.target.value));
      liveColorStep = true;
      scheduleRender();
    });
    input.addEventListener('change', (event) => {
      if (!liveColorStep) store.patchSelectedStyle(colorPatch(target, event.target.value));
      liveColorStep = false;
      scheduleRender();
    });
  }
  document.querySelector('#prop-opacity').addEventListener('change', (event) => {
    if (event.target.value.trim() === '') return;
    const value = Number(event.target.value);
    if (!Number.isFinite(value)) return;
    store.patchSelectedStyle({ opacity: Math.max(0, Math.min(100, value)) / 100 });
    scheduleRender();
  });
  const furFields = { count: 'count', length: 'length', width: 'width', angle: 'angle', spread: 'spread', curl: 'curl', tone: 'tone', seed: 'seed' };
  for (const [key, field] of Object.entries(furFields)) {
    document.querySelector(`#fur-${key}`).addEventListener('change', (event) => {
      const value = Number(event.target.value);
      if (Number.isFinite(value)) store.setFurOptions({ [field]: value });
    });
  }
  document.querySelector('#fur-flow').addEventListener('change', (event) => store.setFurOptions({ flow: event.target.value }));
  document.querySelector('#fur-apply').addEventListener('click', () => store.addFurToSelected());
  document.querySelector('#blend-apply').addEventListener('click', () => store.makeBlend(Number(document.querySelector('#blend-steps').value) || 5));
  document.querySelector('#rough-apply').addEventListener('click', () => store.roughenSelected(roughSettings()));
  document.querySelector('#prop-blur').addEventListener('change', (event) => {
    const value = Number(event.target.value);
    if (!Number.isFinite(value) || value < 0) return;
    store.patchSelectedStyle({ blur: Math.min(500, value) });
    scheduleRender();
  });
  const commitShadow = () => {
    const num = (id, fallback = 0) => { const v = Number(document.querySelector(id).value); return Number.isFinite(v) ? v : fallback; };
    const shadow = {
      dx: num('#prop-shadow-x'), dy: num('#prop-shadow-y'), blur: Math.max(0, num('#prop-shadow-blur')),
      color: document.querySelector('#prop-shadow-color').value, opacity: Math.min(1, Math.max(0, num('#prop-shadow-opacity', 50) / 100)),
    };
    store.patchSelectedStyle({ shadow: shadow.dx || shadow.dy || shadow.blur ? shadow : null });
    scheduleRender();
  };
  for (const id of ['#prop-shadow-x', '#prop-shadow-y', '#prop-shadow-blur', '#prop-shadow-opacity', '#prop-shadow-color']) {
    document.querySelector(id).addEventListener('change', commitShadow);
  }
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
  document.querySelectorAll('[data-corner]').forEach((input) => input.addEventListener('change', () => {
    if (input.value.trim() === '' || !Number.isFinite(Number(input.value))) return;
    store.setSelectedCornerRadius(Number(input.value), Number(input.dataset.corner));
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
  for (const [selector, key] of [['#prop-linecap', 'strokeLinecap'], ['#prop-linejoin', 'strokeLinejoin'], ['#prop-blend', 'blendMode'], ['#prop-stroke-align', 'strokeAlign'], ['#prop-arrow-start', 'strokeArrowStart'], ['#prop-arrow-end', 'strokeArrowEnd']]) {
    document.querySelector(selector).addEventListener('change', (event) => {
      store.patchSelectedStyle({ [key]: event.target.value });
      scheduleRender();
    });
  }
  document.querySelector('#prop-isolate').addEventListener('change', (event) => {
    store.patchSelectedStyle({ isolateBlending: event.target.checked });
    scheduleRender();
  });
  document.querySelector('#prop-miter').addEventListener('change', (event) => {
    const value = Number(event.target.value);
    if (event.target.value.trim() === '' || !Number.isFinite(value)) return;
    store.patchSelectedStyle({ strokeMiterLimit: Math.max(1, value) });
    scheduleRender();
  });
  document.querySelector('#constrain-proportions').addEventListener('click', (event) => {
    store.constrainProportions.value = !store.constrainProportions.peek();
    event.currentTarget.setAttribute('aria-pressed', String(store.constrainProportions.peek()));
  });
  document.querySelector('#prop-gradient-type').addEventListener('change', (event) => {
    const type = event.target.value;
    if (type === 'solid') {
      store.patchSelectedStyle({ fillGradient: null });
    } else {
      const first = firstLeaf(store.getSelectedShapes()[0]);
      const current = first?.style?.fillGradient;
      const stops = current?.stops || [
        { offset: 0, color: first?.style?.fill || '#4f8ef7', opacity: 1 },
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
    const first = firstLeaf(store.getSelectedShapes()[0]);
    const current = first?.style?.fillGradient;
    const stops = current?.stops || [
      { offset: 0, color: first?.style?.fill || '#4f8ef7', opacity: 1 },
      { offset: 1, color: '#ffffff', opacity: 1 },
    ];
    store.patchSelectedStyle({ fillGradient: { type: current?.type || 'linear', angle, stops } });
    scheduleRender();
  });
  // Illustrator-style dash and gap fields: an empty gap repeats its dash.
  document.querySelectorAll('[data-dash-part]').forEach((input) => input.addEventListener('change', () => {
    const parts = [];
    for (let pair = 0; pair < 3; pair += 1) {
      const dash = document.querySelector(`#prop-dash-${pair + 1}`).value.trim();
      const gap = document.querySelector(`#prop-gap-${pair + 1}`).value.trim();
      if (dash === '' || !Number.isFinite(Number(dash)) || Number(dash) < 0) break;
      parts.push(Number(dash), gap === '' || !Number.isFinite(Number(gap)) || Number(gap) < 0 ? Number(dash) : Number(gap));
    }
    const total = parts.reduce((sum, n) => sum + n, 0);
    store.patchSelectedStyle({ strokeDasharray: parts.length && total > 0 ? parts.join(' ') : null });
    scheduleRender();
  }));
  document.querySelector('#prop-arrow-scale').addEventListener('change', (event) => {
    const value = Number(event.target.value);
    if (event.target.value.trim() === '' || !Number.isFinite(value) || value <= 0) return;
    store.patchSelectedStyle({ strokeArrowScale: value });
    scheduleRender();
  });
  document.querySelector('#prop-dash').addEventListener('change', (event) => {
    const value = event.target.value.trim().replace(/[^0-9., ]/g, '').replace(/,/g, ' ');
    store.patchSelectedStyle({ strokeDasharray: value || null });
    scheduleRender();
  });
    const measureTextBox = (text, fontFamily, fontSize, fontWeight) => {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx || !text) return null;
    ctx.font = `${fontWeight || 400} ${fontSize || 16}px ${fontFamily || 'Arial'}`;
    const m = ctx.measureText(text);
    return Number.isFinite(m.width) ? m.width : null;
  };
  const textPatch = (patch) => {
    const target = store.getSelectedShapes().find((shape) => shape.kind === 'text');
    if (!target) return;
    const next = { ...target.geometry, ...patch };
    const measured = measureTextBox(next.text, next.fontFamily, next.fontSize, next.fontWeight);
    store.updateTextGeometry({ ...patch, ...(Number.isFinite(measured) ? { measuredWidth: measured } : {}) });
    scheduleRender();
  };
  document.querySelector('#prop-type-content').addEventListener('change', (event) => textPatch({ text: event.target.value }));
  document.querySelector('#prop-type-family').addEventListener('change', (event) => textPatch({ fontFamily: event.target.value }));
  document.querySelector('#prop-type-size').addEventListener('change', (event) => {
    const value = Number(event.target.value);
    if (Number.isFinite(value) && value > 0) textPatch({ fontSize: value });
  });
  document.querySelector('#prop-type-weight').addEventListener('change', (event) => textPatch({ fontWeight: Number(event.target.value) }));
  document.querySelector('#prop-type-tracking').addEventListener('change', (event) => textPatch({ letterSpacing: Number(event.target.value) }));
  document.querySelector('#prop-type-style').addEventListener('change', (event) => textPatch({ fontStyle: event.target.value }));
  document.querySelector('#prop-type-decoration').addEventListener('change', (event) => textPatch({ textDecoration: event.target.value }));
  document.querySelector('#prop-type-anchor').addEventListener('change', (event) => textPatch({ anchor: event.target.value }));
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
      const key = input.dataset.transform;
      if (store.constrainProportions.peek() && (key === 'width' || key === 'height') && bounds.width > 0 && bounds.height > 0) {
        if (key === 'width') next.height = next.width * bounds.height / bounds.width;
        else next.width = next.height * bounds.width / bounds.height;
      }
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

  // Debug/automation bridge; declared last so every command above is initialised.
  window.vectorizeEditor = {
    store,
    renderer,
    exportSvg,
    runCommand: (command) => runCommand(command),
    // Automation helpers reading the SAME module instance the app uses.
    contrast: { get: getChromeContrast, set: setChromeContrast, isHigh: isHighChromeContrast, system: systemPrefersHighContrast },
  };
}

function updatePanels() {
  if (!document.querySelector('.app-shell')) return;
  workspace?.tick();
  const selected = store.selection.peek();
  const shapes = store.getSelectedShapes();
  const count = store.objectCount.value;
  document.querySelector('#object-count').textContent = `${count} ${count === 1 ? 'object' : 'objects'}`;
  document.querySelector('.document-name').firstChild.textContent = store.doc.peek().name || 'Untitled';
  { const boards = artboardsOf(store.doc.peek()); const board = boards[Math.min(store.activeArtboard.peek(), boards.length - 1)]; document.querySelector('#artboard-size').textContent = boards.length > 1 ? `Artboard ${Math.min(store.activeArtboard.peek(), boards.length - 1) + 1}/${boards.length} · ${board.width} × ${board.height}` : `Artboard ${board.width} × ${board.height}`; }
  const layerList = document.querySelector('#layer-list');
  if (layerList) {
    const documentLayers = store.doc.peek().layers;
    const visibleLayerCount = documentLayers.filter((layer) => layer.visible).length;
    const layerQuery = (document.querySelector('#layer-search')?.value || '').trim().toLowerCase();
    const nodeMatches = (node) => !layerQuery || String(node.name || '').toLowerCase().includes(layerQuery) || String(node.kind).includes(layerQuery) || (node.kind === 'group' && (node.children || []).some(nodeMatches));
    const renderObjectNode = (node, depth = 0) => {
      if (!nodeMatches(node)) return '';
      const isGroup = node.kind === 'group';
      const children = isGroup ? (node.children || []).slice().reverse().map((child) => renderObjectNode(child, depth + 1)).join('') : '';
      return `<div class="layer-object-row ${node.locked ? 'locked' : ''}" style="--tree-depth:${depth}" data-object-id="${escapeHtml(node.id)}" draggable="${node.locked ? 'false' : 'true'}">
        <button type="button" class="layer-object-visibility" data-object-visible="${escapeHtml(node.id)}" aria-label="Toggle ${escapeHtml(node.name)} visibility">${node.visible ? '◉' : '○'}</button>
        <button type="button" class="layer-object-select" data-object-select="${escapeHtml(node.id)}" aria-label="Select ${escapeHtml(node.name)}"><span class="layer-object-kind">${isGroup ? '▱' : '◇'}</span>${escapeHtml(node.name)}</button>
        <button type="button" class="layer-object-lock" data-object-lock="${escapeHtml(node.id)}" title="Lock or unlock" aria-label="Lock or unlock ${escapeHtml(node.name)}">${node.locked ? '🔒' : '🔓'}</button>
        <button type="button" class="layer-object-rename" data-object-rename="${escapeHtml(node.id)}" title="Rename object" aria-label="Rename ${escapeHtml(node.name)}">✎</button>
      </div>${children}`;
    };
    const layerHtml = documentLayers.slice().reverse().map((layer) => `
      <div class="layer-list-row ${store.activeLayerId.peek() === layer.id ? 'active' : ''} ${layer.template ? 'template' : ''}" data-layer-id="${escapeHtml(layer.id)}" style="border-left:4px solid ${layer.color || '#4f80ff'}">
        <button type="button" class="layer-visibility" data-layer-visible="${escapeHtml(layer.id)}" title="Toggle visibility" ${layer.visible && visibleLayerCount <= 1 ? 'disabled' : ''}>${layer.visible ? '◉' : '○'}</button>
        <button type="button" class="layer-select" data-layer-select="${escapeHtml(layer.id)}" title="Set active layer">${escapeHtml(layer.name)}</button>
        <input type="color" class="layer-color" data-layer-color="${escapeHtml(layer.id)}" value="${layer.color || '#4f80ff'}" title="Layer colour" aria-label="Layer colour" />
        <button type="button" class="layer-template" data-layer-template="${escapeHtml(layer.id)}" title="Template layer (dimmed, not selectable or exported)" aria-pressed="${layer.template ? 'true' : 'false'}">${layer.template ? '▣' : '▢'}</button>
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
    layerList.querySelectorAll('[data-object-lock]').forEach((button) => button.addEventListener('click', () => {
      store.toggleShapeLock(button.dataset.objectLock); scheduleRender();
    }));
    layerList.querySelectorAll('[data-object-rename]').forEach((button) => button.addEventListener('click', () => {
      const found = findShape(store.doc.peek(), button.dataset.objectRename);
      const name = prompt('Object name', found?.shape.name || '');
      if (name && name.trim()) store.renameShape(button.dataset.objectRename, name);
      scheduleRender();
    }));
    // Drag-reorder object rows: dropping on a group inserts into it at the
    // end; dropping on a sibling inserts before that sibling in its parent.
    let dragId = null;
    const objectRows = [...layerList.querySelectorAll('.layer-object-row')];
    objectRows.forEach((row) => {
      row.addEventListener('dragstart', (event) => {
        dragId = row.dataset.objectId;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', dragId);
      });
      row.addEventListener('dragover', (event) => {
        event.preventDefault();
        row.classList.add('drop-target');
      });
      row.addEventListener('dragleave', () => row.classList.remove('drop-target'));
      row.addEventListener('drop', (event) => {
        event.preventDefault();
        row.classList.remove('drop-target');
        const source = dragId || event.dataTransfer.getData('text/plain');
        const targetId = row.dataset.objectId;
        dragId = null;
        if (!source || source === targetId) return;
        const target = findShape(store.doc.peek(), targetId);
        if (!target) return;
        if (target.shape.kind === 'group') {
          store.moveShapeTo(source, targetId, (target.shape.children || []).length);
        } else {
          store.moveShapeTo(source, target.path.at(-1) || target.layer.id, target.shapeIndex);
        }
        scheduleRender();
      });
      row.addEventListener('dragend', () => {
        dragId = null;
        objectRows.forEach((item) => item.classList.remove('drop-target'));
      });
    });
    layerList.querySelectorAll('[data-layer-visible]').forEach((button) => button.addEventListener('click', () => {
      store.toggleLayerVisible(button.dataset.layerVisible); scheduleRender();
    }));
    layerList.querySelectorAll('[data-layer-select]').forEach((button) => button.addEventListener('click', () => {
      store.setActiveLayer(button.dataset.layerSelect); scheduleRender();
    }));
    layerList.querySelectorAll('[data-layer-color]').forEach((input) => input.addEventListener('change', () => {
      store.setLayerColor(input.dataset.layerColor, input.value); scheduleRender();
    }));
    layerList.querySelectorAll('[data-layer-template]').forEach((button) => button.addEventListener('click', () => {
      store.toggleLayerTemplate(button.dataset.layerTemplate); scheduleRender();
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
  { const v = store.viewport.peek(); document.querySelector('#zoom-label').textContent = `${Math.round(v.scale * 100)}%${v.rotation ? ` ∠${Math.round(v.rotation)}°` : ''}`; }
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
  const anchorOptions = document.querySelector('#anchor-options');
  const pickedAnchors = store.selectedAnchors.peek();
  const anchorTool = ['directSelect', 'anchor'].includes(store.activeTool.peek());
  anchorOptions.hidden = !(anchorTool && pickedAnchors.indices.length && selected.includes(pickedAnchors.shapeId));
  if (!anchorOptions.hidden) {
    const pts = store.pathOf(pickedAnchors.shapeId)?.points || [];
    const modes = new Set(pickedAnchors.indices.map((i) => (pts[i] ? anchorMode(pts[i]) : null)));
    anchorOptions.querySelectorAll('[data-anchor-mode]').forEach((b) => {
      const on = modes.size === 1 && modes.has(b.dataset.anchorMode);
      b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on));
    });
  }
  const brushOptions = document.querySelector('#brush-options');
  const drawing = ['pencil', 'brush'].includes(store.activeTool.peek());
  brushOptions.hidden = !drawing && !store.drawInsideTarget.peek();
  if (!brushOptions.hidden) {
    const options = store.drawingOptions.peek();
    const sync = (selector, value, prop = 'value') => {
      const el = document.querySelector(selector);
      if (document.activeElement !== el && el[prop] !== value) el[prop] = value;
    };
    sync('#opt-width', String(options.width));
    sync('#opt-smoothing', String(options.smoothing));
    sync('#opt-taper', options.taper);
    sync('#opt-taper-length', String(Math.round(options.taperAmount * 100)));
    sync('#opt-pressure', options.pressure, 'checked');
    document.querySelector('#opt-smoothing-out').textContent = String(options.smoothing);
    document.querySelector('#brush-width-option').hidden = store.activeTool.peek() !== 'brush';
    const inside = document.querySelector('#opt-draw-inside');
    inside.setAttribute('aria-pressed', String(Boolean(store.drawInsideTarget.peek())));
    inside.classList.toggle('active', Boolean(store.drawInsideTarget.peek()));
  }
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
  document.querySelector('#appearance-properties').hidden = false;
  document.querySelector('#stroke-properties').hidden = false;
  document.querySelector('#align-properties').hidden = selected.length === 0;
  document.querySelector('#pathfinder-properties').hidden = selected.length === 0;
  document.querySelector('#color-properties').hidden = selected.length === 0;
  document.querySelector('#gradient-properties').hidden = selected.length === 0;
  document.querySelector('#transparency-properties').hidden = selected.length === 0;
  document.querySelector('#fur-properties').hidden = selected.length === 0;
  document.querySelector('#type-properties').hidden = selected.length === 0 || shapes[0]?.kind !== 'text';
  document.querySelector('#document-properties').hidden = selected.length > 0;
  const activePanelTab = document.querySelector('[data-panel-tab].active')?.dataset.panelTab;
  if (activePanelTab && activePanelTab !== 'properties') {
    document.querySelectorAll('.inspector-scroll > .panel-section').forEach((panel) => { panel.hidden = true; });
  }
  const hasSelection = selected.length > 0;
  const bounds = store.selectionBounds();
  const cornerRow = document.querySelector('#corner-radius-row');
  const canEditCorners = shapes.length > 0 && shapes.every((shape) => shape.kind === 'rect');
  cornerRow.hidden = !canEditCorners;
  document.querySelector('#corner-radii-row').hidden = !canEditCorners;
  if (canEditCorners) {
    const perCorner = (shape) => Array.isArray(shape.geometry.radii) ? shape.geometry.radii : Array(4).fill(shape.geometry.rx || 0);
    const radii = shapes.map((shape) => (Array.isArray(shape.geometry.radii) && new Set(shape.geometry.radii).size > 1 ? -1 : perCorner(shape)[0]));
    const sameRadius = radii.every((value) => value === radii[0]) && radii[0] >= 0;
    document.querySelector('#corner-radii-row').hidden = false;
    for (let corner = 0; corner < 4; corner += 1) {
      const input = document.querySelector(`#prop-corner-${corner}`);
      const values = shapes.map((shape) => perCorner(shape)[corner]);
      input.disabled = !hasSelection;
      if (document.activeElement !== input) input.value = values.every((v) => v === values[0]) ? String(Number(values[0].toFixed(3))) : '';
    }
    const radiusInput = document.querySelector('#prop-corner-radius');
    radiusInput.disabled = !hasSelection;
    if (document.activeElement !== radiusInput) radiusInput.value = sameRadius ? String(Number(radii[0].toFixed(3))) : '';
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
  setField('#prop-shear', 0);
  const textShape = shapes.find((shape) => shape.kind === 'text');
  const setTextField = (selector, value) => {
    const input = document.querySelector(selector);
    if (!input) return;
    if (document.activeElement !== input) input.value = value == null ? '' : String(value);
  };
  if (textShape) {
    const tg = textShape.geometry;
    setTextField('#prop-type-content', tg.text);
    setTextField('#prop-type-family', tg.fontFamily);
    setTextField('#prop-type-size', tg.fontSize);
    setTextField('#prop-type-weight', String(tg.fontWeight || 400));
    setTextField('#prop-type-tracking', tg.letterSpacing ?? 0);
    setTextField('#prop-type-style', tg.fontStyle || 'normal');
    setTextField('#prop-type-decoration', tg.textDecoration || 'none');
    setTextField('#prop-type-anchor', tg.anchor || 'start');
  }
  const transformAnchor = store.transformAnchor.peek();
  document.querySelectorAll('[data-anchor]').forEach((button) => {
    button.classList.toggle('active', button.dataset.anchor === transformAnchor);
    button.disabled = !hasSelection;
  });
  const alignTargetInput = document.querySelector('#align-target');
  if (alignTargetInput) {
    alignTargetInput.disabled = !hasSelection;
    alignTargetInput.value = store.alignTarget.peek() || 'selection';
  }
  // Pathfinder / compound / clipping gating (prerequisite disabled states).
  const booleanReady = shapes.filter((shape) => shape.kind !== 'group' && shape.kind !== 'line').length >= 2;
  const pathReady = shapes.some((shape) => shape.kind === 'path');
  const compoundReady = shapes.some((shape) => shape.kind === 'compound');
  const clipReady = selected.length >= 2;
  const releaseClipReady = selected.some((id) => {
    const found = findShape(store.doc.peek(), id);
    if (!found) return false;
    if (found.shape.kind === 'group' && found.shape.clip === true) return true;
    return (found.path || []).some((pid) => {
      const parent = findShape(store.doc.peek(), pid)?.shape;
      return parent?.kind === 'group' && parent.clip === true;
    });
  });
  const gate = (selector, ready) => {
    const button = document.querySelector(selector);
    if (button) button.disabled = !ready;
  };
  gate('[data-action="pf-unite"]', booleanReady);
  gate('[data-action="pf-minus"]', booleanReady);
  gate('[data-action="pf-intersect"]', booleanReady);
  gate('[data-action="pf-exclude"]', booleanReady);
  gate('[data-action="pf-divide"]', booleanReady);
  gate('[data-action="pf-trim"]', booleanReady);
  gate('[data-action="pf-merge"]', booleanReady);
  gate('[data-action="pf-crop"]', booleanReady);
  gate('[data-action="pf-outline"]', shapes.filter((shape) => shape.kind !== 'group' && shape.kind !== 'line').length >= 1);
  gate('[data-action="make-compound"]', pathReady);
  gate('[data-action="release-compound"]', compoundReady);
  gate('[data-action="make-clipping"]', clipReady);
  gate('[data-action="release-clipping"]', releaseClipReady);

  const leafShapes = shapes.flatMap(function leaves(shape) { return shape.kind === 'group' ? (shape.children || []).flatMap(leaves) : [shape]; });
  const GROUP_DEFAULTS = { opacity: 1, blendMode: 'normal', isolateBlending: false, blur: 0, shadow: null };
  const uniform = (key) => {
    if (!shapes.length) return null;
    const groupLevel = key in GROUP_DEFAULTS;
    const values = (groupLevel ? shapes : leafShapes).map((shape) => shape.style?.[key] ?? (groupLevel && shape.kind === 'group' ? GROUP_DEFAULTS[key] : undefined));
    return values.every((value) => value === values[0]) ? values[0] : '__mixed__';
  };
  const current = store.currentStyle.peek();
  const fill = hasSelection ? uniform('fill') : current.fill;
  const stroke = hasSelection ? uniform('stroke') : current.stroke;
  const opacity = uniform('opacity');
  const strokeWidth = hasSelection ? uniform('strokeWidth') : current.strokeWidth;
  const fillInput = document.querySelector('#fill-color');
  const strokeInput = document.querySelector('#stroke-color');
  fillInput.disabled = false;
  strokeInput.disabled = false;
  document.querySelector('#prop-stroke-width').disabled = false;
  document.querySelector('#prop-opacity').disabled = !hasSelection;
  if (fill !== '__mixed__' && typeof fill === 'string' && /^#[0-9a-f]{6}$/i.test(fill)) fillInput.value = fill;
  if (stroke !== '__mixed__' && typeof stroke === 'string' && /^#[0-9a-f]{6}$/i.test(stroke)) strokeInput.value = stroke;
  if (stroke === null) strokeInput.value = '#000000';
  if (fill === null) fillInput.value = '#000000';
  const paint = (selector, value) => {
    const el = document.querySelector(selector);
    if (!el) return;
    el.style.background = value === '__mixed__' ? 'repeating-linear-gradient(45deg,#888,#888 2px,#555 2px,#555 4px)' : (typeof value === 'string' ? value : '');
    el.classList.toggle('is-none', !value);
  };
  paint('#footer-fill .swatch-fill', fill);
  document.querySelector('#footer-stroke .swatch-stroke').style.borderColor = typeof stroke === 'string' && stroke !== '__mixed__' ? stroke : '';
  document.querySelector('#footer-stroke .swatch-stroke').classList.toggle('is-none', !stroke);
  syncColorTarget();
  const gamutMark = (c) => (store.colorMode.peek() === 'cmyk' && c && c !== '__mixed__' && outOfCmykGamut(c) ? ' ⚠ out of CMYK gamut' : '');
  document.querySelector('#fill-value').textContent = fill === '__mixed__' ? 'Mixed' : (fill || 'None').toUpperCase() + gamutMark(fill);
  document.querySelector('#stroke-value').textContent = stroke === '__mixed__' ? 'Mixed' : (stroke || 'None').toUpperCase() + gamutMark(stroke);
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
  document.querySelector('#prop-dash').disabled = !hasSelection;
  const isolate = document.querySelector('#prop-isolate');
  isolate.disabled = !shapes.some((shape) => shape.kind === 'group');
  isolate.checked = shapes.filter((shape) => shape.kind === 'group').every((shape) => shape.style?.isolateBlending === true) && !isolate.disabled;
  setSelect('#prop-linecap', 'strokeLinecap', 'butt');
  setSelect('#prop-linejoin', 'strokeLinejoin', 'miter');
  setSelect('#prop-blend', 'blendMode', 'normal');
  {
    const blur = uniform('blur');
    setField('#prop-blur', blur === '__mixed__' ? '' : numberText(blur ?? 0));
    const first = shapes[0]?.style?.shadow || {};
    setField('#prop-shadow-x', numberText(first.dx ?? 0));
    setField('#prop-shadow-y', numberText(first.dy ?? 0));
    setField('#prop-shadow-blur', numberText(first.blur ?? 0));
    setField('#prop-shadow-opacity', numberText((first.opacity ?? 0.5) * 100));
    const color = document.querySelector('#prop-shadow-color');
    if (document.activeElement !== color) color.value = first.color || '#000000';
  }
  setSelect('#prop-stroke-align', 'strokeAlign', 'center');
  setSelect('#prop-arrow-start', 'strokeArrowStart', 'none');
  setSelect('#prop-arrow-end', 'strokeArrowEnd', 'none');
  const arrowScale = uniform('strokeArrowScale');
  setField('#prop-arrow-scale', arrowScale === '__mixed__' ? '' : arrowScale == null ? 100 : numberText(arrowScale));
  const dashValue = uniform('strokeDasharray');
  const dashNumbers = typeof dashValue === 'string' && dashValue !== '__mixed__' && dashValue !== 'none'
    ? dashValue.split(/[ ,]+/).map(Number).filter(Number.isFinite) : [];
  const dashCycle = dashNumbers.length % 2 ? [...dashNumbers, ...dashNumbers] : dashNumbers; // SVG repeats an odd list
  for (let i = 0; i < 6; i += 1) {
    setField(`#prop-${i % 2 === 0 ? 'dash' : 'gap'}-${Math.floor(i / 2) + 1}`, i < dashCycle.length ? dashCycle[i] : '');
  }  const miter = uniform('strokeMiterLimit');
  setField('#prop-miter', miter === '__mixed__' ? '' : miter == null ? 10 : numberText(miter));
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
  // Gradient stop editing: per-stop color and offset with add/remove.
  const gradientStopsHost = document.querySelector('#gradient-stops');
  const stops = firstGradient?.stops || [];
  const applyGradientStops = (nextStops) => {
    const current = firstLeaf(store.getSelectedShapes()[0])?.style?.fillGradient;
    if (!current) return;
    store.patchSelectedStyle({ fillGradient: { ...current, stops: nextStops } });
    scheduleRender();
  };
  const updateGradientStops = () => {
    const nextStops = stops.map((stop, index) => {
      const color = gradientStopsHost.querySelector(`[data-stop-color="${index}"]`)?.value || stop.color;
      const raw = gradientStopsHost.querySelector(`[data-stop-offset="${index}"]`)?.value;
      const offset = raw === '' || raw == null ? stop.offset : Math.max(0, Math.min(1, Number(raw) / 100));
      return { ...stop, color, offset: Number.isFinite(offset) ? offset : stop.offset };
    });
    applyGradientStops(nextStops);
  };
  const stopRowsHtml = (gradientType === 'solid' || !stops.length) ? '' : `${stops.map((stop, index) => `
    <div class="gradient-stop-row" data-stop-index="${index}">
      <input type="color" value="${escapeHtml(stop.color || '#000000')}" data-stop-color="${index}" aria-label="Stop ${index + 1} color" />
      <input type="number" min="0" max="100" step="1" value="${Math.round((stop.offset || 0) * 100)}" data-stop-offset="${index}" aria-label="Stop ${index + 1} offset percent" />
      <button type="button" class="mini-icon-button" data-stop-remove="${index}" title="Remove stop" aria-label="Remove stop ${index + 1}" ${stops.length <= 2 ? 'disabled' : ''}>×</button>
    </div>`).join('')}
    <button type="button" class="mini-icon-button" data-stop-add title="Add gradient stop">＋ Add stop</button>`;
  if (stopRowsHtml !== lastGradientStopsHtml) {
    lastGradientStopsHtml = stopRowsHtml;
    gradientStopsHost.innerHTML = stopRowsHtml;
    gradientStopsHost.querySelectorAll('[data-stop-color]').forEach((input) => input.addEventListener('change', updateGradientStops));
    gradientStopsHost.querySelectorAll('[data-stop-offset]').forEach((input) => input.addEventListener('change', updateGradientStops));
    gradientStopsHost.querySelectorAll('[data-stop-remove]').forEach((button) => button.addEventListener('click', () => {
      applyGradientStops(stops.filter((_, index) => index !== Number(button.dataset.stopRemove)));
    }));
    gradientStopsHost.querySelectorAll('[data-stop-add]').forEach((button) => button.addEventListener('click', () => {
      const last = stops.at(-1) || { offset: 1, color: '#ffffff', opacity: 1 };
      applyGradientStops([...stops, { offset: 1, color: last.color, opacity: last.opacity ?? 1 }]);
    }));
  }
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
  const drawMode = store.currentDrawMode();
  document.querySelectorAll('[data-draw-mode]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.drawMode === drawMode)));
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
      strokeMiterLimit: Math.max(1, Number.parseFloat(get('stroke-miterlimit', '10')) || 10),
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
    const subpaths = [];
    let points = [];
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
      if (upper === 'M') {
        // An explicit moveto starts a new subpath (compound path support).
        if (points.length >= 2) subpaths.push({ points, closed });
        else if (points.length) return null;
        points = [];
        closed = false;
        x = relative ? x + nx : nx;
        y = relative ? y + ny : ny;
        points.push({ x, y });
        command = relative ? 'l' : 'L';
        continue;
      }
      x = relative ? x + nx : nx;
      y = relative ? y + ny : ny;
      points.push({ x, y });
    }
    if (points.length >= 2) subpaths.push({ points, closed });
    return subpaths.length ? { subpaths } : null;
  };

  const isIdentityMatrix = (m) => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
  const visit = (node, output = layer.shapes, matrix = IDENTITY_MATRIX) => {
    for (const child of node.children) {
      let childMatrix = matrix;
      if (child.hasAttribute('transform')) {
        const parsed = parseSvgTransform(child.getAttribute('transform'));
        if (!parsed) { skipped++; continue; }
        childMatrix = multiplyMatrix(matrix, parsed);
      }
      if (child.localName === 'g') {
        const group = {
          id: nextId('group'),
          kind: 'group',
          name: child.getAttribute('aria-label') || child.getAttribute('id') || 'Imported group',
          visible: child.getAttribute('display') !== 'none' && child.getAttribute('visibility') !== 'hidden',
          locked: false,
          children: [],
        };
        output.push(group);
        visit(child, group.children, childMatrix);
        continue;
      }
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
          const first = parsed.subpaths[0];
          if (parsed.subpaths.length > 1) {
            shape = createCompound(parsed.subpaths, readStyle(child, false));
          } else {
            shape = createPath(first.points, { closed: first.closed }, readStyle(child, !first.closed));
          }
          shape.name = 'Imported path';
        }
      } else if (!['title', 'desc', 'defs'].includes(tag)) {
        skipped++;
      }
      if (shape) {
        if (!isIdentityMatrix(childMatrix)) applyMatrixToShape(shape, childMatrix);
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

function starPoints(cx, cy, outer, inner, count) {
  return Array.from({ length: count * 2 }, (_, index) => {
    const angle = -Math.PI / 2 + index * Math.PI / count;
    const radius = index % 2 ? inner : outer;
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
  });
}
let placeMode = 'new';

function roughSettings() {
  return {
    size: Number(document.querySelector('#rough-size').value) || 0,
    spacing: Number(document.querySelector('#rough-spacing').value) || 8,
    smooth: document.querySelector('#rough-smooth').checked,
  };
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

/* View modes: Outline (wireframe) and CMYK soft proof (display transform only). */
const viewState = { outline: false, proof: false, pixel: false };
function applyViewState() {
  const svg = document.querySelector('#editor-canvas');
  if (!svg) return;
  svg.classList.toggle('view-outline', viewState.outline);
  svg.classList.toggle('view-proof', viewState.proof);
  svg.classList.toggle('view-pixel', viewState.pixel);
}
function ensureProofFilter(svg) {
  const ns = 'http://www.w3.org/2000/svg';
  const filter = document.createElementNS(ns, 'filter');
  filter.setAttribute('id', 'vectorize-cmyk-proof');
  filter.setAttribute('color-interpolation-filters', 'sRGB');
  const matrix = document.createElementNS(ns, 'feColorMatrix');
  matrix.setAttribute('type', 'matrix');
  // Pull saturated RGB toward the CMYK gamut: reduce saturation ~15% and darken slightly.
  matrix.setAttribute('values', '0.88 0.09 0.03 0 -0.02  0.06 0.9 0.04 0 -0.02  0.05 0.08 0.87 0 -0.02  0 0 0 1 0');
  filter.append(matrix);
  const defs = svg.querySelector('defs');
  (defs || svg).append(filter);
}
