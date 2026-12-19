/** Custom keyboard shortcuts: key combo -> command id. Built-in shortcuts are fixed; these add or override. */
export const STORAGE_KEY = 'vectorize.shortcuts';

/** Combos that keep their built-in meaning and cannot be reassigned. */
export const RESERVED = new Set(['Ctrl+Z', 'Ctrl+Shift+Z', 'Ctrl+Y', 'Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+A', 'Ctrl+S', 'Ctrl+O', 'Ctrl+K', 'Escape', 'Delete', 'Backspace', 'Tab', 'Enter']);

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph']);

/** Canonical combo string for a keyboard event, or null for modifier-only presses. */
export function comboFromEvent(event) {
  if (!event || MODIFIER_KEYS.has(event.key)) return null;
  let key = event.key;
  if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toUpperCase();
  const parts = [];
  if (event.ctrlKey || event.metaKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey && !(key.length === 1 && !/[A-Z0-9]/.test(key))) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

export function validShortcutMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out = {};
  for (const [combo, command] of Object.entries(value)) {
    if (typeof combo === 'string' && typeof command === 'string' && combo.length <= 40 && command.length <= 60 && !RESERVED.has(combo)) out[combo] = command;
  }
  return out;
}

export function loadShortcuts(storage = globalThis.localStorage) {
  try { return validShortcutMap(JSON.parse(storage.getItem(STORAGE_KEY) || '{}')); } catch { return {}; }
}

export function saveShortcuts(map, storage = globalThis.localStorage) {
  try { storage.setItem(STORAGE_KEY, JSON.stringify(validShortcutMap(map))); } catch { /* ignore */ }
}

/** Return a copy of `map` with `combo` bound to `command` (any previous binding for that command stays). */
export function bindShortcut(map, combo, command) {
  if (!combo) throw new Error('Press a key combination first');
  if (RESERVED.has(combo)) throw new Error(`${combo} is reserved`);
  if (!/^(Ctrl\+|Alt\+|Shift\+)*[^+]+$|^(Ctrl\+|Alt\+|Shift\+)*\+$/.test(combo)) throw new Error('Unsupported key');
  if (!/[+]/.test(combo) && /^[A-Z0-9]$/.test(combo)) throw new Error('Add Ctrl, Alt or Shift so typing and tool letters keep working');
  return { ...map, [combo]: command };
}
