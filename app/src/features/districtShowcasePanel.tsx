/** Open Shops directory as a registered side-panel feature for Fountain Square. */
import { DistrictShowcasePanel } from "../ui/DistrictShowcasePanel";
import type { PanelContext, PanelFeature } from "./panelContext";

export const SHOWCASE_PANEL_ID = "district-showcase";
const OPENER_ID = "district-showcase-open";

function ShowcaseMenuEntry({ isOpen, setOpen, board, session }: Pick<PanelContext, "isOpen" | "setOpen" | "board" | "session">) {
  if (!isOpen(SHOWCASE_PANEL_ID)) {
    const count = board.loaded && board.doors.length > 0 ? ` (${board.doors.length})` : "";
    return (
      <button id={OPENER_ID} type="button" className="app__account" onClick={() => setOpen(SHOWCASE_PANEL_ID, true)}>
        Open shops{count}
      </button>
    );
  }
  return (
    <DistrictShowcasePanel
      board={board}
      signedIn={Boolean(session)}
      onOpenTarget={(panel) => {
        setOpen(SHOWCASE_PANEL_ID, false);
        setOpen(panel, true);
      }}
      onClose={() => setOpen(SHOWCASE_PANEL_ID, false)}
      returnFocus={() => document.getElementById(OPENER_ID)}
    />
  );
}

export const districtShowcasePanel: PanelFeature = {
  id: SHOWCASE_PANEL_ID,
  slot: "side",
  order: 15.5,
  render: ({ entered, isOpen, setOpen, board, session }) =>
    entered && <ShowcaseMenuEntry isOpen={isOpen} setOpen={setOpen} board={board} session={session} />,
};
