/**
 * Context-menu popup widget: nested submenus, keyboard navigation, viewport clamping.
 * Behaviour spec: docs/architecture/08-CONTEXT-MENU-PLAN.md.
 */

const SUBMENU_OPEN_DELAY = 220;
const SUBMENU_CLOSE_DELAY = 300;

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class ContextMenu {
  /** @param {{ onRun: (item: object) => void, onClose?: () => void }} options */
  constructor({ onRun, onClose } = {}) {
    this.onRun = onRun;
    this.onClose = onClose;
    this.panels = [];
    this.timers = new Map();
    this.opener = null;
    this.outside = (event) => { if (!event.target.closest?.('.context-menu')) this.close(); };
    this.keydown = (event) => this.#onKey(event);
    this.dismiss = () => this.close();
  }

  get isOpen() { return this.panels.length > 0; }

  open(x, y, items, { restoreFocus = null } = {}) {
    this.close(false);
    if (!items?.length) return false;
    this.restoreFocus = restoreFocus;
    this.#openPanel(items, x, y, 0);
    document.addEventListener('pointerdown', this.outside, true);
    document.addEventListener('keydown', this.keydown, true);
    window.addEventListener('blur', this.dismiss);
    window.addEventListener('resize', this.dismiss);
    window.addEventListener('wheel', this.dismiss, { passive: true, capture: true });
    this.panels[0].element.focus({ preventScroll: true });
    return true;
  }

  close(notify = true) {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.panels.forEach((panel) => panel.element.remove());
    const was = this.panels.length > 0;
    this.panels = [];
    document.removeEventListener('pointerdown', this.outside, true);
    document.removeEventListener('keydown', this.keydown, true);
    window.removeEventListener('blur', this.dismiss);
    window.removeEventListener('resize', this.dismiss);
    window.removeEventListener('wheel', this.dismiss, { capture: true });
    if (was && notify) { this.restoreFocus?.focus?.(); this.onClose?.(); }
  }

  #openPanel(items, x, y, depth, anchorRect = null) {
    // Remove deeper panels first.
    while (this.panels.length > depth) this.panels.pop().element.remove();
    const element = document.createElement('div');
    element.className = 'context-menu';
    element.setAttribute('role', 'menu');
    element.tabIndex = -1;
    element.innerHTML = items.map((item, index) => this.#itemHtml(item, index)).join('');
    document.body.append(element);
    const panel = { element, items, depth, active: -1, rows: [...element.querySelectorAll('[data-index]')] };
    this.panels.push(panel);

    // Position and clamp; submenus flip to the opposite side when they overflow.
    const { width, height } = element.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    let left = x, top = y;
    if (anchorRect) {
      left = anchorRect.right - 2;
      if (left + width > vw - 4) left = Math.max(4, anchorRect.left - width + 2);
      top = anchorRect.top - 4;
    } else if (left + width > vw - 4) left = Math.max(4, x - width);
    if (top + height > vh - 4) top = Math.max(4, vh - height - 4);
    element.style.left = `${Math.round(left)}px`;
    element.style.top = `${Math.round(top)}px`;

    element.addEventListener('contextmenu', (event) => event.preventDefault());
    element.addEventListener('pointermove', (event) => {
      const row = event.target.closest('[data-index]');
      if (row) this.#hover(panel, Number(row.dataset.index));
    });
    element.addEventListener('click', (event) => {
      const row = event.target.closest('[data-index]');
      if (row) this.#activate(panel, Number(row.dataset.index));
    });
    return panel;
  }

  #itemHtml(item, index) {
    if (item.separator) return '<div class="context-menu-separator" role="separator"></div>';
    if (item.header) return `<div class="context-menu-header" role="presentation">${esc(item.header)}</div>`;
    const role = item.checked != null ? 'menuitemcheckbox' : 'menuitem';
    const check = item.checked != null ? `<span class="context-menu-check">${item.checked ? '✓' : ''}</span>` : '<span class="context-menu-check"></span>';
    const tail = item.items ? '<span class="context-menu-arrow">▸</span>' : `<span class="context-menu-shortcut">${esc(item.shortcut || '')}</span>`;
    const attrs = `${item.disabled ? ' aria-disabled="true"' : ''}${item.items ? ' aria-haspopup="menu" aria-expanded="false"' : ''}${item.checked != null ? ` aria-checked="${item.checked}"` : ''}`;
    return `<div class="context-menu-item" role="${role}" tabindex="-1" data-index="${index}"${attrs}>${check}<span class="context-menu-label">${esc(item.label)}</span>${tail}</div>`;
  }

  #selectable(panel, index) {
    const item = panel.items[index];
    return item && !item.separator && !item.header && !item.disabled;
  }

  #hover(panel, index) {
    if (panel.active === index) return;
    this.#setActive(panel, index);
    // Close submenus belonging to a different row.
    const item = panel.items[index];
    clearTimeout(this.timers.get(panel.depth));
    const deeper = this.panels[panel.depth + 1];
    if (item?.items && !item.disabled) {
      this.timers.set(panel.depth, setTimeout(() => this.#openSub(panel, index), SUBMENU_OPEN_DELAY));
    } else if (deeper) {
      this.timers.set(panel.depth, setTimeout(() => this.#closeDeeper(panel.depth), SUBMENU_CLOSE_DELAY));
    }
  }

  #setActive(panel, index) {
    panel.rows.forEach((row) => row.classList.toggle('active', Number(row.dataset.index) === index));
    panel.active = index;
    const row = panel.rows.find((entry) => Number(entry.dataset.index) === index);
    if (row && this.#selectable(panel, index)) row.focus({ preventScroll: true });
  }

  #focusItem(panel, from, step = 1, inclusive = false) {
    const count = panel.items.length;
    for (let n = inclusive ? 0 : 1; n <= count; n += 1) {
      const index = (((from + n * step) % count) + count) % count;
      if (this.#selectable(panel, index)) { this.#setActive(panel, index); return; }
    }
  }

  #openSub(panel, index) {
    const item = panel.items[index];
    if (!item?.items) return null;
    const row = panel.rows.find((entry) => Number(entry.dataset.index) === index);
    row.setAttribute('aria-expanded', 'true');
    const sub = this.#openPanel(item.items, 0, 0, panel.depth + 1, row.getBoundingClientRect());
    return sub;
  }

  #closeDeeper(depth) {
    while (this.panels.length > depth + 1) this.panels.pop().element.remove();
    this.panels[depth]?.rows.forEach((row) => row.setAttribute('aria-expanded', 'false'));
  }

  #activate(panel, index) {
    if (!this.#selectable(panel, index)) return;
    const item = panel.items[index];
    if (item.items) { this.#openSub(panel, index); return; }
    this.close(false);
    this.restoreFocus?.focus?.();
    this.onRun?.(item);
    this.onClose?.();
  }

  #onKey(event) {
    if (!this.isOpen) return;
    const panel = this.panels[this.panels.length - 1];
    const key = event.key;
    const stop = () => { event.preventDefault(); event.stopPropagation(); };
    if (key === 'Escape') { stop(); this.close(); return; }
    if (key === 'ArrowDown') { stop(); this.#focusItem(panel, panel.active, 1); return; }
    if (key === 'ArrowUp') { stop(); this.#focusItem(panel, panel.active < 0 ? 0 : panel.active, -1); return; }
    if (key === 'Home') { stop(); this.#focusItem(panel, 0, 1, true); return; }
    if (key === 'End') { stop(); this.#focusItem(panel, panel.items.length - 1, -1, true); return; }
    if (key === 'ArrowRight') {
      stop();
      const item = panel.items[panel.active];
      if (item?.items && !item.disabled) {
        const sub = this.#openSub(panel, panel.active);
        if (sub) this.#focusItem(sub, 0, 1, true);
      }
      return;
    }
    if (key === 'ArrowLeft') {
      stop();
      if (panel.depth > 0) { this.#closeDeeper(panel.depth - 1); const parent = this.panels[panel.depth - 1]; this.#setActive(parent, parent.active); }
      return;
    }
    if (key === 'Enter' || key === ' ') { stop(); if (panel.active >= 0) this.#activate(panel, panel.active); return; }
    if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const letter = key.toLowerCase();
      const start = panel.active + 1;
      for (let n = 0; n < panel.items.length; n += 1) {
        const index = (start + n) % panel.items.length;
        if (this.#selectable(panel, index) && panel.items[index].label?.toLowerCase().startsWith(letter)) { stop(); this.#setActive(panel, index); return; }
      }
    }
  }
}
