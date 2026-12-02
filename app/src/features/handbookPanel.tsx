/** W3: the Traveller's Handbook as a side-panel feature, for one `register` line in sidePanels.tsx. */
import { useEffect, useRef } from "react";
import { HandbookPanel } from "../ui/HandbookPanel";
import type { PanelFeature } from "./panelContext";

export const HANDBOOK_PANEL_ID = "handbook";

/** The menu button; it takes focus back when the panel it opened closes. */
function HandbookButton({ open, onOpen }: { open: boolean; onOpen: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) button.current?.focus();
    wasOpen.current = open;
  }, [open]);
  if (open) return null;
  return <button ref={button} type="button" className="app__account" onClick={onOpen}>Handbook</button>;
}

/**
 * Closed until the player opens it from the menu, and it has no keyboard shortcut: nothing of
 * it shows on arrival. The menu's first entry: help comes first for a new player, and a panel
 * this tall has to open at the top of the side column to stay on screen (ui/HandbookPanel.css).
 */
export const handbookPanel: PanelFeature = {
  id: HANDBOOK_PANEL_ID, slot: "side", order: 5,
  render: ({ entered, isOpen, setOpen }) => entered && (
    <>
      <HandbookButton open={isOpen(HANDBOOK_PANEL_ID)} onOpen={() => setOpen(HANDBOOK_PANEL_ID, true)} />
      {isOpen(HANDBOOK_PANEL_ID) && <HandbookPanel onClose={() => setOpen(HANDBOOK_PANEL_ID, false)} />}
    </>
  ),
};
