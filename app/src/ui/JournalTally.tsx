import { useId, useSyncExternalStore } from "react";
import type { JournalFound } from "../net/api";
import { journalCount } from "../world/journal";
import { LANDMARKS } from "../world/landmarks";
import { tallyLines, type TallyLine } from "../world/tally";
import { TALLY_WORLD, tallyStore } from "../world/tallyStore";
import { WALKING_TOURS, walksStore } from "../world/walkingTourStore";
import { walksLine } from "../world/walkingTours";
import "./JournalTally.css";

const INTRO = "Kept in this browser as a keepsake of your walks.";

function Line({ line }: { line: TallyLine }) {
  return (
    <li className={line.title ? "tally__line is-complete" : "tally__line"} data-testid="tally-line" data-line={line.id} data-complete={line.title !== null}>
      <p className="tally__row">
        <span className="tally__label">{line.label}</span>
        <span className="tally__value" data-testid="tally-value">{line.value}</span>
      </p>
      {line.title && <p className="tally__title" data-testid="tally-title">{line.title}</p>}
      {line.note && <p className="tally__note">{line.note}</p>}
    </li>
  );
}

/**
 * The walking tours taken (world/walkingTours.ts), as one more row of the list. It is kept apart
 * from the tally's own record, under its own key, and is no `tally-line`: it has no title to earn.
 */
function WalksLine() {
  const walked = useSyncExternalStore(walksStore.subscribe, () => walksStore.get().walked);
  const line = walksLine(walked, WALKING_TOURS);
  return (
    <li className={line.complete ? "tally__line is-complete" : "tally__line"} data-testid="tally-walks" data-complete={line.complete}>
      <p className="tally__row">
        <span className="tally__label">{line.label}</span>
        <span className="tally__value" data-testid="tally-walks-value">{line.value}</span>
      </p>
    </li>
  );
}

/**
 * The Tally section of the Journal panel: five lines of progress with the title each one has
 * reached (world/tally.ts). The landmarks line reads the journal the panel already holds; the rest
 * is this browser's keepsake (shell/useTally.ts). Words only: nothing here can be pressed.
 */
export function JournalTally({ found }: { found: readonly JournalFound[] }) {
  const { userId, record } = useSyncExternalStore(tallyStore.subscribe, tallyStore.get);
  const headingId = useId();
  if (userId === null) return null;
  return (
    <section className="tally" aria-labelledby={headingId} data-testid="tally">
      <h3 id={headingId} className="tally__heading">Tally</h3>
      <p className="tally__intro">{INTRO}</p>
      <ul className="tally__list" role="list">
        {tallyLines(record, TALLY_WORLD, journalCount(LANDMARKS, found)).map((line) => <Line key={line.id} line={line} />)}
        <WalksLine />
      </ul>
    </section>
  );
}
