import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { useEscapeLayer } from "../input/useEscapeLayer";
import type { JournalFound } from "../net/api";
import {
  JOURNAL_COPY, countLabel, foundDate, journalCount, journalEntries, journalStore, type JournalEntry, type JournalState,
} from "../world/journal";
import { LANDMARKS } from "../world/landmarks";
import { JournalTally } from "./JournalTally";
import "./JournalPanel.css";

/** The game speaks English, and its dates follow: "2 December 2026", on the reader's own calendar day. */
const DATE_LOCALE = "en-GB";

function Row({ entry }: { entry: JournalEntry }) {
  if (!entry.found) {
    return (
      <li className="journal__row" data-testid="journal-entry" data-landmark={entry.id} data-found="false">
        <h3 className="journal__name">{entry.name}</h3>
        <p className="journal__when">{JOURNAL_COPY.notFound}</p>
        <p className="journal__hint">{entry.hint}</p>
      </li>
    );
  }
  const date = foundDate(entry.foundAt, DATE_LOCALE);
  return (
    <li className="journal__row is-found" data-testid="journal-entry" data-landmark={entry.id} data-found="true">
      <h3 className="journal__name">{entry.name}</h3>
      <p className="journal__when">{date ? <>Found <time dateTime={entry.foundAt}>{date}</time></> : "Found"}</p>
      <p className="journal__story">{entry.story}</p>
    </li>
  );
}

/** The count, how to start while nothing is found, then every landmark in the game's order. */
function Pages({ found }: { found: readonly JournalFound[] }) {
  const count = journalCount(LANDMARKS, found);
  return (
    <>
      <p className="journal__count" data-testid="journal-count">{countLabel(count)}</p>
      {count.found === 0 && <p className="journal__note" data-testid="journal-empty">{JOURNAL_COPY.empty}</p>}
      {/* Focusable, so the arrow keys scroll it: its rows hold no control to tab to. */}
      <div className="journal__scroll" tabIndex={0} role="group" aria-label="Landmarks">
        <JournalTally found={found} />
        <ol className="journal__list" role="list">
          {journalEntries(LANDMARKS, found).map((entry) => <Row key={entry.id} entry={entry} />)}
        </ol>
      </div>
    </>
  );
}

function Body({ state }: { state: JournalState }) {
  if (state.status === "loaded") return <Pages found={state.found} />;
  if (state.status === "signedOut") return <p className="journal__note" data-testid="journal-signed-out">{JOURNAL_COPY.signedOut}</p>;
  return <p className="journal__note" role="status">{state.status === "loading" ? JOURNAL_COPY.loading : JOURNAL_COPY.unavailable}</p>;
}

/**
 * The traveller's journal (W4): the landmarks the signed-in player has found, read from the
 * journal store (shell/useJournal.ts keeps it; the server holds the list). A found landmark shows
 * its date and story, an unfound one only its hint. Focus moves to the heading on open and back to
 * the opener (`returnFocus`) on close; Esc closes it before it would leave a place.
 */
export function JournalPanel({ onClose, returnFocus }: { onClose: () => void; returnFocus?: () => HTMLElement | null }) {
  const state = useSyncExternalStore(journalStore.subscribe, journalStore.get);
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const returnRef = useRef(returnFocus);
  returnRef.current = returnFocus;

  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    heading.current?.focus();
    // On a phone the side column is a scrolling sheet and the panel opens below other rows: bring the whole of it into the sheet.
    panel.current?.scrollIntoView({ block: "nearest" });
    return () => returnRef.current?.()?.focus();
  }, []);
  useEscapeLayer(true, onClose);

  return (
    <section className="panel journal" aria-labelledby={headingId} ref={panel} data-testid="journal" data-status={state.status}>
      <header className="panel__head">
        <h2 id={headingId} ref={heading} tabIndex={-1} className="journal__title">Journal</h2>
        <button type="button" className="panel__close" onClick={onClose} aria-label="Close journal">Close</button>
      </header>
      <Body state={state} />
    </section>
  );
}
