/**
 * Workspace panels: Info (cursor + selection), Navigator, Preferences, autosave/recovery
 * and document tabs. Tabs swap whole documents (per-tab undo history is not kept).
 */
import { exportSvg } from '../core/svgExport.js';
import { screenToWorld, worldToScreen } from '../core/viewport.js';
import { bindShortcut, comboFromEvent, rebindTool } from '../core/shortcuts.js';

const PREF_KEY = 'vectorize.prefs';
const SAVE_KEY = 'vectorize.autosave';
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function loadPrefs() {
  try { return { autosave: true, ...(JSON.parse(localStorage.getItem(PREF_KEY) || '{}')) }; } catch { return { autosave: true }; }
}
function savePrefs(p) { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* ignore */ } }

export function mountWorkspace({ store, svg, section, tabsHost, onChange, commands = [], shortcuts = null, tools = [], layout = null, toolDefaults = undefined }) {
  const prefs = loadPrefs();
  const fmt = (n) => (Math.round(n * 100) / 100).toString();

  // ---- Info -------------------------------------------------------------
  const info = section('info-panel', 'Info', 'Cursor and selection',
    `<dl class="info-grid"><dt>X</dt><dd id="info-x">–</dd><dt>Y</dt><dd id="info-y">–</dd><dt>W</dt><dd id="info-w">–</dd><dt>H</dt><dd id="info-h">–</dd></dl><p class="muted" id="info-count"></p>`);
  svg.addEventListener('pointermove', (event) => {
    const rect = svg.getBoundingClientRect();
    const p = screenToWorld(store.viewport.peek(), { x: event.clientX - rect.left, y: event.clientY - rect.top });
    info.querySelector('#info-x').textContent = fmt(p.x);
    info.querySelector('#info-y').textContent = fmt(p.y);
  });

  // ---- Navigator --------------------------------------------------------
  const nav = section('navigator-panel', 'Navigator', 'Click to centre the view',
    `<div class="navigator" id="navigator" role="img" aria-label="Document overview"><img alt="" id="nav-thumb" /><div id="nav-view" class="navigator-view"></div></div>`);
  const navBox = nav.querySelector('#navigator');
  let navDoc = null, navAt = 0;
  navBox.addEventListener('click', (event) => {
    const d = store.doc.peek();
    const frame = d.artboards?.[0] || { x: 0, y: 0, width: d.width, height: d.height };
    const r = navBox.getBoundingClientRect();
    const world = { x: frame.x + ((event.clientX - r.left) / r.width) * frame.width, y: frame.y + ((event.clientY - r.top) / r.height) * frame.height };
    const vp = store.viewport.peek();
    const s = worldToScreen(vp, world);
    store.pan(vp.width / 2 - s.x, vp.height / 2 - s.y);
    onChange();
  });
  const updateNavigator = () => {
    const d = store.doc.peek();
    const frame = d.artboards?.[0] || { x: 0, y: 0, width: d.width, height: d.height };
    navBox.style.aspectRatio = `${frame.width} / ${frame.height}`;
    const now = Date.now();
    if (d !== navDoc && now - navAt > 800) {
      navDoc = d; navAt = now;
      try { nav.querySelector('#nav-thumb').src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(exportSvg(d, frame))}`; } catch { /* ignore */ }
    }
    const vp = store.viewport.peek();
    const view = nav.querySelector('#nav-view');
    const left = (-vp.x / vp.scale - frame.x) / frame.width, top = (-vp.y / vp.scale - frame.y) / frame.height;
    const w = vp.width / vp.scale / frame.width, h = vp.height / vp.scale / frame.height;
    const clamp = (v) => Math.min(1, Math.max(0, v));
    const l = clamp(left), t = clamp(top);
    Object.assign(view.style, { left: `${l * 100}%`, top: `${t * 100}%`, width: `${(clamp(left + w) - l) * 100}%`, height: `${(clamp(top + h) - t) * 100}%` });
  };

  // ---- Autosave + preferences ---------------------------------------------
  let lastDoc = store.doc.peek(), lastChange = 0, saved = lastDoc;
  const readSave = () => { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { return null; } };
  const prefsPanel = section('preferences-panel', 'Preferences', 'Saved in this browser',
    `<label class="property-row"><input type="checkbox" id="pref-autosave" ${prefs.autosave ? 'checked' : ''}/> <span>Autosave to this browser</span></label>
     <div class="property-row"><button type="button" class="ui-button" id="pref-restore">Restore autosave</button><span class="muted" id="pref-saved"></span></div>
     <h4 class="swatch-group-title">Custom shortcuts</h4>
     <div class="property-row"><select id="shortcut-command" class="compact-select" aria-label="Command">${commands.map(([id, label]) => `<option value="${esc(id)}">${esc(label)}</option>`).join('')}</select></div>
     <div class="property-row"><button type="button" class="ui-button" id="shortcut-record">Press keys…</button><span id="shortcut-combo" class="muted"></span><button type="button" class="ui-button" id="shortcut-add">Assign</button></div>
     <p class="muted" id="shortcut-error" role="status"></p>
     <div id="shortcut-list"></div>
     <h4 class="swatch-group-title">Tool keys</h4>
     <div class="property-row"><select id="toolkey-tool" class="compact-select" aria-label="Tool">${tools.map(([id, label, key]) => `<option value="${esc(id)}">${esc(label)}${key ? ` (${esc(key)})` : ''}</option>`).join('')}</select></div>
     <div class="property-row"><button type="button" class="ui-button" id="toolkey-record">Press key…</button><span id="toolkey-combo" class="muted"></span><button type="button" class="ui-button" id="toolkey-add">Assign</button><button type="button" class="ui-button" id="toolkey-reset">Reset all</button></div>
     <p class="muted" id="toolkey-error" role="status"></p>
     <h4 class="swatch-group-title">Workspaces</h4>
     <div class="property-row"><select id="workspace-select" class="compact-select" aria-label="Workspace"></select><button type="button" class="ui-button" id="workspace-apply">Switch</button></div>
     <div class="property-row"><input id="workspace-name" type="text" maxlength="24" placeholder="Name" aria-label="Workspace name" /><button type="button" class="ui-button" id="workspace-save">Save current</button><button type="button" class="ui-button" id="workspace-delete">Delete</button></div>
     <p class="muted">Command shortcuts add to or override commands; tool keys replace the tool's default key.</p>`);

  // ---- Tool key rebinding --------------------------------------------------
  {
    const recordBtn = prefsPanel.querySelector('#toolkey-record');
    let recording = false, pending = null;
    recordBtn.addEventListener('click', () => { recording = true; pending = null; recordBtn.textContent = 'Listening…'; });
    document.addEventListener('keydown', (event) => {
      if (!recording) return;
      const combo = comboFromEvent(event);
      if (!combo) return;
      event.preventDefault(); event.stopImmediatePropagation();
      recording = false; pending = combo;
      recordBtn.textContent = 'Press key…';
      prefsPanel.querySelector('#toolkey-combo').textContent = combo;
    }, { capture: true });
    prefsPanel.querySelector('#toolkey-add').addEventListener('click', () => {
      const err = prefsPanel.querySelector('#toolkey-error');
      try {
        store.setToolKeys(rebindTool(store.getToolKeys(), prefsPanel.querySelector('#toolkey-tool').value, pending, toolDefaults));
        err.textContent = `Tool key set to ${pending}`;
      } catch (error) { err.textContent = error.message; }
    });
    prefsPanel.querySelector('#toolkey-reset').addEventListener('click', () => { store.setToolKeys({}); prefsPanel.querySelector('#toolkey-error').textContent = 'Tool keys reset to defaults'; });
  }

  // ---- Workspaces ---------------------------------------------------------
  if (layout) {
    const KEY = 'vectorize.workspaces';
    const PRESETS = {
      Essentials: { panel: 'properties', rulers: false, guides: true, snap: false, outline: false },
      Layout: { panel: 'properties', rulers: true, guides: true, snap: true, outline: false },
      Painting: { panel: 'assets', rulers: false, guides: false, snap: false, outline: false },
      Wireframe: { panel: 'layers', rulers: true, guides: true, snap: true, outline: true },
    };
    const loadUser = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
    const saveUser = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* ignore */ } };
    const select = prefsPanel.querySelector('#workspace-select');
    const refresh = (keep) => {
      const user = loadUser();
      select.innerHTML = `${Object.keys(PRESETS).map((n) => `<option value="p:${esc(n)}">${esc(n)}</option>`).join('')}${Object.keys(user).map((n) => `<option value="u:${esc(n)}">${esc(n)} (saved)</option>`).join('')}`;
      if (keep) select.value = keep;
    };
    refresh();
    prefsPanel.querySelector('#workspace-apply').addEventListener('click', () => {
      const [kind, ...rest] = select.value.split(':');
      const name = rest.join(':');
      const l = kind === 'p' ? PRESETS[name] : loadUser()[name];
      if (l) { layout.apply(l); store.statusText.value = `Workspace: ${name}`; onChange(); }
    });
    prefsPanel.querySelector('#workspace-save').addEventListener('click', () => {
      const input = prefsPanel.querySelector('#workspace-name');
      const name = input.value.trim().replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 24);
      if (!name || Object.hasOwn(PRESETS, name)) { store.statusText.value = 'Pick an unused workspace name'; return; }
      const user = loadUser(); user[name] = layout.get(); saveUser(user); input.value = ''; refresh(`u:${name}`);
      store.statusText.value = `Workspace saved: ${name}`;
    });
    prefsPanel.querySelector('#workspace-delete').addEventListener('click', () => {
      const [kind, ...rest] = select.value.split(':');
      if (kind !== 'u') return;
      const user = loadUser(); delete user[rest.join(':')]; saveUser(user); refresh();
    });
  }
  if (shortcuts) {
    const labelOf = (id) => commands.find(([c]) => c === id)?.[1] || id;
    const list = prefsPanel.querySelector('#shortcut-list');
    const renderShortcuts = () => {
      const map = shortcuts.get();
      list.innerHTML = Object.entries(map).map(([combo, id]) => `<div class="custom-swatch-row"><kbd>${esc(combo)}</kbd><span class="shortcut-label">${esc(labelOf(id))}</span><button type="button" class="custom-swatch-delete" data-shortcut-remove="${esc(combo)}" aria-label="Remove ${esc(combo)}">×</button></div>`).join('') || '<p class="muted">No custom shortcuts.</p>';
    };
    let recording = false, pending = null;
    const recordBtn = prefsPanel.querySelector('#shortcut-record');
    recordBtn.addEventListener('click', () => { recording = true; pending = null; recordBtn.textContent = 'Listening…'; prefsPanel.querySelector('#shortcut-combo').textContent = ''; });
    document.addEventListener('keydown', (event) => {
      if (!recording) return;
      const combo = comboFromEvent(event);
      if (!combo) return;
      event.preventDefault(); event.stopImmediatePropagation();
      recording = false; pending = combo;
      recordBtn.textContent = 'Press keys…';
      prefsPanel.querySelector('#shortcut-combo').textContent = combo;
    }, { capture: true });
    prefsPanel.querySelector('#shortcut-add').addEventListener('click', () => {
      const err = prefsPanel.querySelector('#shortcut-error');
      try {
        const id = prefsPanel.querySelector('#shortcut-command').value;
        const current = shortcuts.get();
        const next = bindShortcut(Object.fromEntries(Object.entries(current).filter(([, c]) => c !== id)), pending, id);
        shortcuts.set(next); err.textContent = ''; pending = null; prefsPanel.querySelector('#shortcut-combo').textContent = '';
        renderShortcuts();
      } catch (error) { err.textContent = error.message; }
    });
    list.addEventListener('click', (event) => {
      const remove = event.target.closest('[data-shortcut-remove]');
      if (!remove) return;
      const next = { ...shortcuts.get() }; delete next[remove.dataset.shortcutRemove];
      shortcuts.set(next); renderShortcuts();
    });
    renderShortcuts();
  }
  const describeSave = () => {
    const s = readSave();
    prefsPanel.querySelector('#pref-saved').textContent = s ? new Date(s.savedAt).toLocaleTimeString() : 'none';
    prefsPanel.querySelector('#pref-restore').disabled = !s;
  };
  const doAutosave = () => {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ savedAt: Date.now(), document: saved })); } catch { /* quota: skip */ }
    describeSave();
  };
  const restore = () => {
    const s = readSave();
    if (!s?.document) return false;
    try { store.replaceDocument(s.document); store.statusText.value = 'Autosave restored'; onChange(); return true; } catch { store.statusText.value = 'Autosave could not be restored'; return false; }
  };
  prefsPanel.querySelector('#pref-autosave').addEventListener('change', (e) => { prefs.autosave = e.target.checked; savePrefs(prefs); });
  prefsPanel.querySelector('#pref-restore').addEventListener('click', restore);
  describeSave();

  // ---- Tabs -------------------------------------------------------------
  const tabs = [{ id: 1, name: store.doc.peek().name || 'Untitled', doc: null }];
  let active = 0, nextTab = 2;
  const renderTabs = () => {
    if (!tabsHost) return;
    const html = tabs.map((t, i) => `<div class="open-doc ${i === active ? 'active' : ''}" data-tab="${i}"><button type="button" class="open-doc-name" data-tab-select="${i}">${esc(t.name)}</button>${tabs.length > 1 ? `<button type="button" class="open-doc-close" data-tab-close="${i}" aria-label="Close ${esc(t.name)}">×</button>` : ''}</div>`).join('') + '<button type="button" class="open-doc-new" id="open-doc-new" aria-label="New tab" title="New document tab">＋</button>';
    if (tabsHost.dataset.html !== html) { tabsHost.dataset.html = html; tabsHost.innerHTML = html; }
  };
  const switchTo = (index) => {
    if (index === active || !tabs[index]) return;
    tabs[active].doc = store.doc.peek();
    tabs[active].history = store.takeHistory();
    active = index;
    store.replaceDocument(tabs[index].doc, { history: tabs[index].history });
    onChange();
  };
  tabsHost?.addEventListener('click', (event) => {
    const sel = event.target.closest('[data-tab-select]');
    const close = event.target.closest('[data-tab-close]');
    if (event.target.closest('#open-doc-new')) {
      tabs[active].doc = store.doc.peek();
      tabs[active].history = store.takeHistory();
      store.newDocument();
      tabs.push({ id: nextTab++, name: store.doc.peek().name || 'Untitled', doc: null });
      active = tabs.length - 1;
      onChange();
    } else if (close) {
      const i = Number(close.dataset.tabClose);
      const wasActive = i === active;
      tabs.splice(i, 1);
      if (wasActive) { active = Math.min(i, tabs.length - 1); store.replaceDocument(tabs[active].doc || store.doc.peek(), { history: tabs[active].history }); }
      else if (i < active) active -= 1;
      onChange();
    } else if (sel) switchTo(Number(sel.dataset.tabSelect));
    renderTabs();
  });

  const autosaveCheck = () => {
    const d = store.doc.peek();
    if (d !== lastDoc) { lastDoc = d; lastChange = Date.now(); }
    if (prefs.autosave && lastDoc !== saved && Date.now() - lastChange > 1500) { saved = lastDoc; doAutosave(); }
  };
  const timer = setInterval(() => { if (!svg.isConnected) clearInterval(timer); else autosaveCheck(); }, 1000);

  return {
    tick() {
      const d = store.doc.peek();
      autosaveCheck();
      tabs[active].name = d.name || 'Untitled';
      renderTabs();
      const shapes = store.getSelectedShapes();
      const box = shapes.length ? store.selectionBounds() : null;
      info.querySelector('#info-w').textContent = box ? fmt(box.width) : '–';
      info.querySelector('#info-h').textContent = box ? fmt(box.height) : '–';
      info.querySelector('#info-count').textContent = shapes.length ? `${shapes.length} selected · ${fmt(box.x)}, ${fmt(box.y)}` : '';
      updateNavigator();
    },
    restore, prefs,
    tabCount: () => tabs.length,
  };
}
