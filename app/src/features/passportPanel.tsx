/** M14-lite: the Business Passport panel and, for admins, the passport queue, as side-panel features. */
import { useEffect, useRef } from "react";
import { PassportPanel } from "../ui/PassportPanel";
import { PassportQueue } from "../ui/PassportQueue";
import type { PanelFeature } from "./panelContext";
import { MEMBERSHIP_PANEL_ID } from "./membershipPanel";

export const PASSPORT_PANEL_ID = "passport";
export const PASSPORT_QUEUE_ID = "passport-queue";

/** A menu button that takes focus back when the panel it opened closes. */
function OpenButton({ open, label, onOpen }: { open: boolean; label: string; onOpen: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) button.current?.focus();
    wasOpen.current = open;
  }, [open]);
  if (open) return null;
  return <button ref={button} type="button" className="app__account" aria-haspopup="dialog" onClick={onOpen}>{label}</button>;
}

/** Closed until the merchant opens it from the menu: it never opens by itself on arrival. */
export const passportPanel: PanelFeature = {
  id: PASSPORT_PANEL_ID, slot: "side", order: 18,
  render: ({ isOpen, setOpen, session }) => session && (
    <>
      <OpenButton open={isOpen(PASSPORT_PANEL_ID)} label="Business passport" onOpen={() => setOpen(PASSPORT_PANEL_ID, true)} />
      {isOpen(PASSPORT_PANEL_ID) && (
        <PassportPanel userId={session.userId} onClose={() => setOpen(PASSPORT_PANEL_ID, false)}
          onOpenMembership={() => { setOpen(PASSPORT_PANEL_ID, false); setOpen(MEMBERSHIP_PANEL_ID, true); }} />
      )}
    </>
  ),
};

/** Admins only (the server refuses everyone else); the button merely stays hidden for other roles. */
export const passportQueuePanel: PanelFeature = {
  id: PASSPORT_QUEUE_ID, slot: "side", order: 61,
  render: ({ isOpen, setOpen, session }) => session?.role === "admin" && (
    <>
      <OpenButton open={isOpen(PASSPORT_QUEUE_ID)} label="Passport queue" onOpen={() => setOpen(PASSPORT_QUEUE_ID, true)} />
      {isOpen(PASSPORT_QUEUE_ID) && <PassportQueue onClose={() => setOpen(PASSPORT_QUEUE_ID, false)} />}
    </>
  ),
};
