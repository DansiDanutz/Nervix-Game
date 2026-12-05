/** Explorer firsts as a side-panel feature, for one `register` line in sidePanels.tsx. */
import { ExplorerFirstsPanel } from "../ui/ExplorerFirstsPanel";
import { FIRSTS_COPY } from "../world/explorerFirsts";
import type { PanelContext, PanelFeature } from "./panelContext";

export const EXPLORER_FIRSTS_PANEL_ID = "explorer-firsts";
const OPENER_ID = "explorer-firsts-open";

/** The menu entry, or the open panel in its place; focus goes back to the entry when the panel closes. */
function ExplorerFirstsMenuEntry({ isOpen, setOpen }: Pick<PanelContext, "isOpen" | "setOpen">) {
  if (!isOpen(EXPLORER_FIRSTS_PANEL_ID)) {
    return (
      <button
        id={OPENER_ID} type="button" className="app__account" aria-expanded={false}
        onClick={() => setOpen(EXPLORER_FIRSTS_PANEL_ID, true)}
      >
        {FIRSTS_COPY.heading}
      </button>
    );
  }
  return (
    <ExplorerFirstsPanel
      onClose={() => setOpen(EXPLORER_FIRSTS_PANEL_ID, false)}
      // The entry remounts when the panel closes: find it by id after the swap.
      returnFocus={() => document.getElementById(OPENER_ID)}
    />
  );
}

/**
 * In the menu for everyone who has entered, signed in or not: the firsts are kept in this browser.
 * Under the notice board (its `order`). Closed until opened from the menu; no keyboard shortcut.
 */
export const explorerFirstsPanel: PanelFeature = {
  id: EXPLORER_FIRSTS_PANEL_ID, slot: "side", order: 14,
  render: ({ entered, isOpen, setOpen }) => entered && <ExplorerFirstsMenuEntry isOpen={isOpen} setOpen={setOpen} />,
};
