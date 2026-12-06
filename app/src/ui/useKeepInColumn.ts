import { useEffect, type RefObject } from "react";
import { scrollToShow } from "./sidePanelScroll";

/** The side column every menu panel opens in (styles.css): it scrolls, on a desktop and as a phone's side sheet. */
const COLUMN = ".app__side";

/**
 * Keeps a side panel whole in the side column: when it opens below the other rows, and again when
 * it changes size (a panel that loads grows from its loading line). On a phone the panel is never
 * taller than the sheet (styles.css), so all of it shows, its close row with it; a desktop panel
 * taller than the column shows its head. Only the column scrolls: the page never moves.
 */
export function useKeepInColumn(panel: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = panel.current;
    const column = el?.closest<HTMLElement>(COLUMN);
    if (!el || !column) return undefined;
    const bring = () => {
      const box = column.getBoundingClientRect();
      const style = getComputedStyle(column);
      // The room inside the column's padding, which keeps shadows and focus rings unclipped.
      const top = box.top + column.clientTop + Number.parseFloat(style.paddingTop);
      const bottom = box.top + column.clientTop + column.clientHeight - Number.parseFloat(style.paddingBottom);
      const own = el.getBoundingClientRect();
      const by = scrollToShow({ top, bottom }, { top: own.top, bottom: own.bottom });
      if (by !== 0) column.scrollTop += by;
    };
    bring();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(bring);
    observer.observe(el);
    return () => observer.disconnect();
  }, [panel]);
}
