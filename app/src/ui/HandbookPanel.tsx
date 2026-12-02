import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useEscapeLayer } from "../input/useEscapeLayer";
import { HANDBOOK, type HandbookEntry, type HandbookSection } from "./handbookContent";
import { QUERY_MAX_CHARS, resultSummary, searchHandbook, segmentsOf, type HandbookView } from "./handbookModel";
import "./HandbookPanel.css";

/** The glossary is a list of terms; every other section is a run of sub-headed paragraphs. */
const TERMS_SECTION_ID = "glossary";
/** Element ids are prefixed, so a section called "places" can never clash with another panel's id. */
const domId = (id: string) => `handbook-${id}`;
const TAB_STOPS = "button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])";

/**
 * Keeps Tab inside the sheet. It lies over the menu (and, on a phone, over everything), so focus
 * leaving it would land on a control the player cannot see. Only the two ends are handled: Tab
 * with no stop after the focused element goes to the first stop, Shift+Tab with none before it
 * to the last. A heading focused by a jump is no stop itself, so its position is what counts.
 */
function loopFocus(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab") return;
  const stops = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(TAB_STOPS));
  const from = document.activeElement;
  if (stops.length === 0 || from === null) return;
  const side = e.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  if (stops.some((stop) => (from.compareDocumentPosition(stop) & side) !== 0)) return;
  e.preventDefault();
  stops[e.shiftKey ? stops.length - 1 : 0].focus();
}

/** A text with its key names (`W`) as <kbd>. */
function Marked({ text }: { text: string }) {
  return <>{segmentsOf(text).map((s, i) => (s.key ? <kbd key={i} className="handbook__key">{s.text}</kbd> : s.text))}</>;
}

function Topics({ entries }: { entries: readonly HandbookEntry[] }) {
  return (
    <>
      {entries.map((e) => (
        <div key={e.id} className="handbook__entry" data-testid="handbook-entry" data-entry={e.id}>
          <h4 className="handbook__entry-title">{e.title}</h4>
          <p><Marked text={e.body} /></p>
        </div>
      ))}
    </>
  );
}

function Terms({ entries }: { entries: readonly HandbookEntry[] }) {
  return (
    <dl className="handbook__terms">
      {entries.map((e) => (
        <div key={e.id} className="handbook__entry" data-testid="handbook-entry" data-entry={e.id}>
          <dt className="handbook__entry-title">{e.title}</dt>
          <dd><Marked text={e.body} /></dd>
        </div>
      ))}
    </dl>
  );
}

function Section({ section }: { section: HandbookSection }) {
  return (
    <div className="handbook__section" data-testid="handbook-section" data-section={section.id}>
      <h3 id={domId(section.id)} tabIndex={-1} className="handbook__heading">{section.title}</h3>
      {section.intro !== null && <p className="handbook__intro"><Marked text={section.intro} /></p>}
      {section.id === TERMS_SECTION_ID ? <Terms entries={section.entries} /> : <Topics entries={section.entries} />}
    </div>
  );
}

/** Jump buttons, so the long panel can be read by keyboard: a jump scrolls to a heading and focuses it. */
function Contents({ sections, onJump }: { sections: readonly HandbookSection[]; onJump: (id: string) => void }) {
  return (
    <nav aria-label="Handbook sections">
      <ul className="handbook__jumps">
        {sections.map((s) => (
          <li key={s.id}>
            <button type="button" className="handbook__jump" onClick={() => onJump(s.id)}>{s.title}</button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Search({ view, query, setQuery, field, onClose }: {
  view: HandbookView; query: string; setQuery: (q: string) => void; field: RefObject<HTMLInputElement | null>; onClose: () => void;
}) {
  const searchId = useId();
  // The shell ignores keys typed in a field, so the field handles its own Esc: clear first, then close.
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    if (query === "") onClose();
    else setQuery("");
  };
  return (
    <div className="handbook__search">
      <label htmlFor={searchId}>Search the handbook</label>
      <input
        id={searchId} ref={field} type="search" value={query} maxLength={QUERY_MAX_CHARS} autoComplete="off" spellCheck={false}
        enterKeyHint="search" data-testid="handbook-search" onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown}
      />
      <p className="handbook__summary" role="status" data-testid="handbook-summary">{resultSummary(view)}</p>
    </div>
  );
}

/**
 * The Traveller's Handbook (W3): the game explained in its own words, from
 * ui/handbookContent.ts, with a search over every title and body
 * (ui/handbookModel.ts). Opened from the side menu only. A labelled dialog:
 * focus moves to the title on open and Tab stays inside (loopFocus); Esc
 * closes the panel before it would leave a place.
 */
export function HandbookPanel({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const view = useMemo(() => searchHandbook(HANDBOOK, query), [query]);
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEscapeLayer(true, onClose);

  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  // A new search starts at the top, where its first result is.
  useEffect(() => { if (panel.current) panel.current.scrollTop = 0; }, [view.query]);

  /** Scrolls the panel itself (never the page) so the heading sits under the pinned search, then focuses it. */
  const jumpTo = (id: string) => {
    const scroller = panel.current;
    const heading = document.getElementById(domId(id));
    if (!scroller || !heading) return;
    scroller.scrollTop += heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top - (top.current?.offsetHeight ?? 0);
    heading.focus({ preventScroll: true });
  };
  const clear = () => {
    setQuery("");
    field.current?.focus();
  };

  return (
    <section className="panel handbook" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={panel} onKeyDown={loopFocus} data-testid="handbook-panel">
      <div className="handbook__top" ref={top}>
        <header className="panel__head">
          <h2 id={titleId} ref={title} tabIndex={-1} className="handbook__title">{HANDBOOK.title}</h2>
          <button type="button" className="handbook__close" onClick={onClose} aria-label="Close handbook">Close</button>
        </header>
        <Search view={view} query={query} setQuery={setQuery} field={field} onClose={onClose} />
      </div>
      {view.empty && (
        <div className="handbook__empty" data-testid="handbook-empty">
          <p>Try a shorter word, such as chat, door or plot.</p>
          <button type="button" onClick={clear}>Clear search</button>
        </div>
      )}
      {view.sections.length > 1 && <Contents sections={view.sections} onJump={jumpTo} />}
      {view.sections.map((s) => <Section key={s.id} section={s} />)}
    </section>
  );
}
