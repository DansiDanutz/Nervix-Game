/**
 * Where a side panel should be in the side column, which scrolls (styles.css .app__side): a pure
 * rule, so it runs under node --test. ui/useKeepInColumn.ts applies it to the page.
 */

/** A vertical span on the screen, in CSS pixels. */
export interface Span {
  top: number;
  bottom: number;
}

/** Layout boxes are fractional: less than this (px) out of view is in view. */
const SUBPIXEL = 1;

/**
 * How far (px) the column must scroll so the panel is whole in its room (`view`): 0 when it is.
 * Like scrollIntoView's "nearest", but for this one box: the page around it never moves. A panel
 * taller than the room shows its head, and the column never scrolls past that.
 */
export function scrollToShow(view: Span, panel: Span): number {
  if (panel.top < view.top - SUBPIXEL) return panel.top - view.top;
  if (panel.bottom <= view.bottom + SUBPIXEL) return 0;
  return Math.max(0, Math.min(panel.bottom - view.bottom, panel.top - view.top));
}
