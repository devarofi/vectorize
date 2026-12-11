/**
 * Screen-space chrome contrast.
 *
 * Anything the editor paints on top of artwork (selection outline, handles,
 * anchors, ghosts, marquee, guides, labels) sits on backgrounds it cannot
 * control: a white artboard here, a mid-tone photo there, the dark pasteboard
 * elsewhere. A single-colour glyph therefore always disappears somewhere.
 *
 * The fix is the same two-tone scheme Illustrator uses for its tool cursors
 * and selection chrome: draw the live glyph, then paint a dark halo under it
 * (`paint-order: stroke` puts the halo first). Both tones are duplicated as
 * `-contrast` classes in styles.css, so switching depends on a class only.
 */

/** Screen-space (CSS px) halo widths; HIGH is the reinforced theme. */

/**
 * Halo colour: mid grey. The artboard background is unbounded, so no pure
 * white/dark halo works everywhere; #5b6675 is a compromise that keeps
 * better than 3:1 against white, the dark pasteboard and typical artwork.
 */
export const CHROME_HALO_COLOR = '#5b6675';
/** Default halo width (CSS px) used in the data-halo attribute. */
export const CHROME_HALO = 2.75;

/**
 * To DOM attributes: `paint-order: stroke` renders the (thicker) stroke
 * before the fill, which turns it into an outline around the glyph.
 */
export function chromeHaloAttrs({ halo = CHROME_HALO, color = CHROME_HALO_COLOR } = {}) {
  return {
    'paint-order': 'stroke',
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round',
    'data-halo': `${halo}|${color}`,
  };
}

/** Class list that adds the contrast halo for a given glyph class. */
export function haloClassFor(base) {
  return `${base} ${base}-contrast`;
}

/**
 * Apply the live contrast preference to every halo-carrying overlay node:
 * NORMAL_HALO when off, HIGH_HALO when the reinforced theme is on. Called
 * from the renderer on every pass, so toggling repaints immediately.
 */
const NORMAL_HALO = 2.75;
const HIGH_HALO = 3.25;
export function syncOverlayHalos(root, { high = false } = {}) {
  if (!root) return;
  const width = `${high ? HIGH_HALO : NORMAL_HALO}px`;
  for (const node of root.querySelectorAll('[data-halo]')) {
    if (node.getAttribute('stroke-width') !== width) node.setAttribute('stroke-width', width);
  }
}
