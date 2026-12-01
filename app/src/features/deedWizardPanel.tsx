/** M4: the Deed wizard as a side-panel feature, closed until the member opens it from the menu. */
import { useEffect, useRef } from "react";
import { DeedWizard } from "./deedWizard/DeedWizard";
import type { PanelFeature } from "./panelContext";
import { MEMBERSHIP_PANEL_ID } from "./membershipPanel";
import { PASSPORT_PANEL_ID } from "./passportPanel";

export const DEED_PANEL_ID = "deed";

function OpenButton({ open, onOpen }: { open: boolean; onOpen: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) button.current?.focus();
    wasOpen.current = open;
  }, [open]);
  if (open) return null;
  return <button ref={button} type="button" className="app__account" aria-haspopup="dialog" onClick={onOpen}>Build a shop</button>;
}

export const deedWizardPanel: PanelFeature = {
  id: DEED_PANEL_ID, slot: "side", order: 17.5,
  render: ({ isOpen, setOpen, session, district }) => session && (
    <>
      <OpenButton open={isOpen(DEED_PANEL_ID)} onOpen={() => setOpen(DEED_PANEL_ID, true)} />
      {isOpen(DEED_PANEL_ID) && (
        <DeedWizard district={district} onClose={() => setOpen(DEED_PANEL_ID, false)}
          onOpenPassport={() => { setOpen(DEED_PANEL_ID, false); setOpen(PASSPORT_PANEL_ID, true); }}
          onOpenMembership={() => { setOpen(DEED_PANEL_ID, false); setOpen(MEMBERSHIP_PANEL_ID, true); }} />
      )}
    </>
  ),
};
