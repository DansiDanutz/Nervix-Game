import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useEscapeLayer } from "../input/useEscapeLayer";
import type { BoardContext } from "../features/panelContext";
import { whereFrom } from "../world/bearing";
import { NOTICE_COPY, errandLine, noticeFor, openHouseRows, type ErrandTools, type OpenHousesTools } from "../world/noticeBoard";
import { QUEST_DONE_LINE, questRows } from "../world/questFlow";
import { recordExplorerFirst } from "../shell/explorerFirstsStore";
import { markNoticeRead } from "./useNoticeRead";
import "./NoticeBoardPanel.css";

const HOUSE_TOOLS: OpenHousesTools = { whereFrom };
const ERRAND_TOOLS: ErrandTools = { questRows, doneLine: QUEST_DONE_LINE };
/** How often the bearings follow the player while the board is open (the District guide's pace). */
const REFRESH_MS = 500;

/** Where the player stands, re-read on a timer while `follow`; the same object until they move. */
function usePosition(getPosition: BoardContext["getPosition"], follow: boolean) {
  const [position, setPosition] = useState(getPosition);
  useEffect(() => {
    if (!follow) return undefined;
    const read = () => {
      const next = getPosition();
      setPosition((prev) => (prev.x === next.x && prev.z === next.z ? prev : next));
    };
    read();
    const timer = window.setInterval(read, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [getPosition, follow]);
  return position;
}

/** The merchant houses open in the square: names from the runtime directory, bearings only while on the square. */
function OpenHouses({ board }: { board: BoardContext }) {
  const { doors, loaded, atPlaza } = board;
  const position = usePosition(board.getPosition, atPlaza && doors.length > 0);
  const rows = useMemo(() => openHouseRows({ doors, position }, HOUSE_TOOLS), [doors, position]);
  if (rows.length === 0) {
    return <p className="notices__note" data-testid={loaded ? "notice-houses-empty" : "notice-houses-loading"}>{loaded ? NOTICE_COPY.housesEmpty : NOTICE_COPY.housesLoading}</p>;
  }
  return (
    <ul className="notices__houses" role="list">
      {rows.map((row) => (
        <li key={row.id} className="notices__house" data-testid="notice-house">
          <span className="notices__house-name" data-testid="notice-house-name">{row.name}</span>
          {atPlaza && <span className="notices__where" data-testid="notice-house-where">{row.where}</span>}
        </li>
      ))}
    </ul>
  );
}

export interface NoticeBoardProps {
  board: BoardContext;
  onClose: () => void;
  returnFocus?: () => HTMLElement | null;
}

/**
 * The town notice board: today's notice, the merchant houses open in the square and the quest's
 * next step (world/noticeBoard.ts decides all three). A side panel like its neighbours: it sits in
 * the side column, scrolls inside itself and leaves walking active. Opening it marks today's
 * notice read (and, the first time, an explorer first). Focus moves to the heading on open and
 * back to the opener on close; Esc closes it before it would leave a place.
 */
export function NoticeBoardPanel({ board, onClose, returnFocus }: NoticeBoardProps) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const returnRef = useRef(returnFocus);
  returnRef.current = returnFocus;
  const { quest } = board;
  // The notice of the day the board was opened on: it does not change under the reader at midnight.
  const today = useMemo(() => noticeFor(new Date()), []);
  const errand = errandLine(quest, ERRAND_TOOLS);

  useEffect(() => markNoticeRead(), []);
  useEffect(() => recordExplorerFirst("notices"), []);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    return () => returnRef.current?.()?.focus();
  }, []);
  useEscapeLayer(true, onClose);

  return (
    <section className="panel notices" aria-labelledby={headingId} data-testid="notices">
      <header className="panel__head">
        <h2 id={headingId} ref={heading} tabIndex={-1} className="notices__title">{NOTICE_COPY.title}</h2>
        <button type="button" className="panel__close" onClick={onClose} aria-label="Close notices">Close</button>
      </header>
      <h3 className="notices__heading">{NOTICE_COPY.today}</h3>
      <p className="notices__today" data-testid="notice-today" data-day={today.day}>{today.text}</p>
      <h3 className="notices__heading">{NOTICE_COPY.houses}</h3>
      <OpenHouses board={board} />
      {errand !== null && (
        <>
          <h3 className="notices__heading">{NOTICE_COPY.errand}</h3>
          <p className="notices__note" data-testid="notice-errand">{errand}</p>
        </>
      )}
    </section>
  );
}
