/** The Market Corner's tips as a side-panel feature, for one `register` line in sidePanels.tsx. */
import { MarketPanel } from "../ui/MarketPanel";
import type { PanelContext, PanelFeature } from "./panelContext";

export const MARKET_PANEL_ID = "market";
export const MARKET_MENU_LABEL = "Market Corner tips";
const OPENER_ID = "market-open";

/** The menu entry, or the open notes in its place; focus goes back to the entry when they close. */
function MarketMenuEntry({ isOpen, setOpen }: Pick<PanelContext, "isOpen" | "setOpen">) {
  if (!isOpen(MARKET_PANEL_ID)) {
    return <button id={OPENER_ID} type="button" className="app__account" onClick={() => setOpen(MARKET_PANEL_ID, true)}>{MARKET_MENU_LABEL}</button>;
  }
  return (
    <MarketPanel
      onClose={() => setOpen(MARKET_PANEL_ID, false)}
      // The entry remounts when the notes close: find it by id after the swap.
      returnFocus={() => document.getElementById(OPENER_ID)}
    />
  );
}

/**
 * In the menu for everyone who has entered, under the explorer firsts. The corner's screen and E
 * at its seats open the same panel from code (App.tsx, through the menu command).
 */
export const marketPanel: PanelFeature = {
  id: MARKET_PANEL_ID, slot: "side", order: 14.5,
  render: ({ entered, isOpen, setOpen }) => entered && <MarketMenuEntry isOpen={isOpen} setOpen={setOpen} />,
};
