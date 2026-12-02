/** The town notice board as a side-panel feature, for one `register` line in sidePanels.tsx. */
import { NoticeBoardPanel } from "../ui/NoticeBoardPanel";
import { useNoticeUnread } from "../ui/useNoticeRead";
import { NOTICE_COPY } from "../world/noticeBoard";
import type { PanelContext, PanelFeature } from "./panelContext";

export const NOTICE_BOARD_PANEL_ID = "notices";
const OPENER_ID = "notices-open";

/** The menu button, with a dot until today's notice has been opened today. It lives inside the menu, so nothing of it shows on arrival. */
function NoticesButton({ onOpen }: { onOpen: () => void }) {
  const unread = useNoticeUnread();
  return (
    <button
      id={OPENER_ID} type="button" className="app__account" aria-expanded={false}
      aria-label={unread ? `${NOTICE_COPY.title}, ${NOTICE_COPY.unread}` : undefined}
      onClick={onOpen}
    >
      {NOTICE_COPY.title}
      {unread && <span className="notice-dot" aria-hidden="true" data-testid="notices-unread" />}
    </button>
  );
}

/** The menu entry, or the open board in its place; focus goes back to the entry when the board closes. */
function NoticesMenuEntry({ isOpen, setOpen, board }: Pick<PanelContext, "isOpen" | "setOpen" | "board">) {
  if (!isOpen(NOTICE_BOARD_PANEL_ID)) return <NoticesButton onOpen={() => setOpen(NOTICE_BOARD_PANEL_ID, true)} />;
  return (
    <NoticeBoardPanel
      board={board}
      onClose={() => setOpen(NOTICE_BOARD_PANEL_ID, false)}
      // The entry remounts when the board closes: find it by id after the swap.
      returnFocus={() => document.getElementById(OPENER_ID)}
    />
  );
}

/**
 * In the menu for everyone who has entered, straight under the journal: the two things a
 * returning player reads. Closed until opened from the menu, and it has no keyboard shortcut.
 */
export const noticeBoardPanel: PanelFeature = {
  id: NOTICE_BOARD_PANEL_ID, slot: "side", order: 13,
  render: ({ entered, isOpen, setOpen, board }) => entered && <NoticesMenuEntry isOpen={isOpen} setOpen={setOpen} board={board} />,
};
