/** W4: the traveller's journal as a side-panel feature, for one `register` line in sidePanels.tsx. */
import { JournalPanel } from "../ui/JournalPanel";
import type { PanelContext, PanelFeature } from "./panelContext";

export const JOURNAL_PANEL_ID = "journal";
const OPENER_ID = "journal-open";

/** The menu entry, or the open panel in its place; focus goes back to the entry when the panel closes. */
function JournalMenuEntry({ isOpen, setOpen }: Pick<PanelContext, "isOpen" | "setOpen">) {
  if (!isOpen(JOURNAL_PANEL_ID)) {
    return (
      <button
        id={OPENER_ID} type="button" className="app__account" aria-expanded={false}
        onClick={() => setOpen(JOURNAL_PANEL_ID, true)}
      >
        Journal
      </button>
    );
  }
  return (
    <JournalPanel
      onClose={() => setOpen(JOURNAL_PANEL_ID, false)}
      // The entry remounts when the panel closes: find it by id after the swap.
      returnFocus={() => document.getElementById(OPENER_ID)}
    />
  );
}

/**
 * In the menu for everyone who has entered: the panel itself tells a player who is not signed in
 * how a journal is kept. It sits straight under the account entry, so the open panel starts high
 * enough in the side column to fit the window (JournalPanel.css).
 */
export const journalPanel: PanelFeature = {
  id: JOURNAL_PANEL_ID, slot: "side", order: 12,
  render: ({ entered, isOpen, setOpen }) => entered && <JournalMenuEntry isOpen={isOpen} setOpen={setOpen} />,
};
