const KEY = 'vectorize.autosave.v1';
const MAX_CHARS = 4_000_000;
export function saveAutosave(document) {
  try { const payload = JSON.stringify({ version: 1, savedAt: Date.now(), document }); if (payload.length > MAX_CHARS) return false; localStorage.setItem(KEY, payload); return true; }
  catch { return false; }
}
export function loadAutosave() {
  try { const value = JSON.parse(localStorage.getItem(KEY) || 'null'); return value?.version === 1 && value.document && typeof value.savedAt === 'number' ? value : null; }
  catch { return null; }
}
export function clearAutosave() { try { localStorage.removeItem(KEY); return true; } catch { return false; } }