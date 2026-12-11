/**
 * Overlay contrast preference.
 *
 * Every screen-space chrome that sits on top of arbitrary artwork is drawn
 * two-tone: a light core plus a mid-grey outline painted underneath
 * (paint-order: stroke). The halo keeps the glyph readable on light artboards
 * while the light core wins on the dark canvas, so an element never disappears
 * entirely on any backdrop. Radius (HALO_RADIUS) and colour live in
 * engine/overlayContrast.js + the `-contrast` rules in styles.css.
 *
 * Preference is a UI-only view state (never part of the saved document):
 *   'auto'   - read `prefers-contrast` (default)
 *   'high'   - always draw the reinforced halo
 *   'normal' - keep the plain two-tone chrome, ignore the OS preference
 *
 * The renderer reads it on every pass, so toggling repaints immediately.
 */

const STORAGE_KEY = 'vectorize.chromeContrast';
export const CHROME_CONTRAST_MODES = ['auto', 'high', 'normal'];

// `const` so nothing can reassign the binding behind setChromeContrast's back.
const MODE = { value: loadMode() };

/** Whether the OS/browser advertises a boosted contrast preference. */
export function systemPrefersHighContrast() {
  try {
    return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-contrast: more)')?.matches);
  } catch {
    return false;
  }
}

function loadMode() {
  try {
    const saved = window.localStorage?.getItem(STORAGE_KEY);
    return CHROME_CONTRAST_MODES.includes(saved) ? saved : 'auto';
  } catch {
    return 'auto';
  }
}

/** Active contrast mode ('auto' | 'high' | 'normal'). */
export function getChromeContrast() {
  return MODE.value;
}

/** True when the reinforced two-tone halo should be drawn. */
export function isHighChromeContrast() {
  if (MODE.value === 'high') return true;
  if (MODE.value === 'normal') return false;
  return systemPrefersHighContrast();
}


/** Set the preference; returns the applied mode. */
export function setChromeContrast(next) {
  MODE.value = CHROME_CONTRAST_MODES.includes(next) ? next : 'auto';
  try {
    window.localStorage?.setItem(STORAGE_KEY, MODE.value);
  } catch {
    /* private mode: preference simply does not persist */
  }
  return MODE.value;
}
