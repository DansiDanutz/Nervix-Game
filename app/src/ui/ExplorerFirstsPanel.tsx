import { useEffect, useId, useRef } from "react";
import { useEscapeLayer } from "../input/useEscapeLayer";
import { useExplorerFirsts } from "../shell/explorerFirstsStore";
import { FIRSTS_COPY, firstEntries, firstsCount, firstsCountLabel, type FirstEntry } from "../world/explorerFirsts";
import { foundDate } from "../world/journal";
import "./ExplorerFirstsPanel.css";

/** The game speaks English, and its dates follow: "2 December 2026", on the reader's own calendar day. */
const DATE_LOCALE = "en-GB";

function Row({ entry }: { entry: FirstEntry }) {
  if (!entry.found) {
    return (
      <li className="explorer-firsts__row" data-testid="explorer-first" data-first={entry.id} data-found="false">
        <p className="explorer-firsts__when">{FIRSTS_COPY.notFound}</p>
        <p className="explorer-firsts__hint">{entry.hint}</p>
      </li>
    );
  }
  const date = foundDate(entry.at, DATE_LOCALE);
  return (
    <li className="explorer-firsts__row is-found" data-testid="explorer-first" data-first={entry.id} data-found="true">
      <h3 className="explorer-firsts__name">{entry.title}</h3>
      <p className="explorer-firsts__when">{date ? <>Found <time dateTime={entry.at}>{date}</time></> : "Found"}</p>
      <p className="explorer-firsts__line">{entry.line}</p>
    </li>
  );
}

/**
 * Explorer firsts: the first time this browser did each small thing in town (world/explorerFirsts.ts).
 * A found first shows its title, date and line; a locked one only its hint. Focus moves to the
 * heading on open and back to the opener (`returnFocus`) on close; Esc closes it before it would
 * leave a place.
 */
export function ExplorerFirstsPanel({ onClose, returnFocus }: { onClose: () => void; returnFocus?: () => HTMLElement | null }) {
  const { firsts } = useExplorerFirsts();
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLElement>(null);
  const returnRef = useRef(returnFocus);
  returnRef.current = returnFocus;
  const count = firstsCount(firsts);

  useEffect(() => {
    heading.current?.focus();
    // On a phone the side column is a scrolling sheet and the panel opens below other rows: bring the whole of it into the sheet.
    panel.current?.scrollIntoView({ block: "nearest" });
    return () => returnRef.current?.()?.focus();
  }, []);
  useEscapeLayer(true, onClose);

  return (
    <section className="panel explorer-firsts" aria-labelledby={headingId} ref={panel} data-testid="explorer-firsts">
      <header className="panel__head">
        <h2 id={headingId} ref={heading} tabIndex={-1} className="explorer-firsts__title">{FIRSTS_COPY.heading}</h2>
        <button type="button" className="panel__close" onClick={onClose} aria-label={FIRSTS_COPY.close}>Close</button>
      </header>
      <p className="explorer-firsts__note">{FIRSTS_COPY.intro}</p>
      <p className="explorer-firsts__count" data-testid="explorer-firsts-count">{firstsCountLabel(count)}</p>
      {count.found === 0 && <p className="explorer-firsts__note" data-testid="explorer-firsts-empty">{FIRSTS_COPY.empty}</p>}
      {/* Focusable, so the arrow keys scroll it: its rows hold no control to tab to. */}
      <div className="explorer-firsts__scroll" tabIndex={0} role="group" aria-label={FIRSTS_COPY.list}>
        <ol className="explorer-firsts__list" role="list">
          {firstEntries(firsts).map((entry) => <Row key={entry.id} entry={entry} />)}
        </ol>
      </div>
    </section>
  );
}
