/** M3: the Membership panel as a side-panel feature, for one `register` line in sidePanels.tsx. */
import { useEffect, useRef } from "react";
import { MembershipPanel } from "../ui/MembershipPanel";
import type { PanelFeature } from "./panelContext";

export const MEMBERSHIP_PANEL_ID = "membership";

/** The menu button; it takes focus back when the panel it opened closes. */
function MembershipButton({ open, onOpen }: { open: boolean; onOpen: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) button.current?.focus();
    wasOpen.current = open;
  }, [open]);
  if (open) return null;
  return <button ref={button} type="button" className="app__account" aria-haspopup="dialog" onClick={onOpen}>Membership</button>;
}

/** Closed until the player opens it from the menu: it never opens by itself on arrival. */
export const membershipPanel: PanelFeature = {
  id: MEMBERSHIP_PANEL_ID, slot: "side", order: 17,
  render: ({ isOpen, setOpen, session }) => session && (
    <>
      <MembershipButton open={isOpen(MEMBERSHIP_PANEL_ID)} onOpen={() => setOpen(MEMBERSHIP_PANEL_ID, true)} />
      {isOpen(MEMBERSHIP_PANEL_ID) && <MembershipPanel onClose={() => setOpen(MEMBERSHIP_PANEL_ID, false)} />}
    </>
  ),
};
