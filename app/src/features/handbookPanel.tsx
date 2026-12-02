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
 * it shows on arrival. Listed after the district guide, the other entry that explains the city.
 */
export const handbookPanel: PanelFeature = {
  id: HANDBOOK_PANEL_ID, slot: "side", order: 42,
  render: ({ entered, isOpen, setOpen }) => entered && (
    <>
      <HandbookButton open={isOpen(HANDBOOK_PANEL_ID)} onOpen={() => setOpen(HANDBOOK_PANEL_ID, true)} />
      {isOpen(HANDBOOK_PANEL_ID) && <HandbookPanel onClose={() => setOpen(HANDBOOK_PANEL_ID, false)} />}
    </>
  ),
};
