import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useEscapeLayer } from "../input/useEscapeLayer";
import { HANDBOOK, type HandbookEntry, type HandbookSection } from "./handbookContent";
import { QUERY_MAX_CHARS, resultSummary, searchHandbook, segmentsOf, type HandbookView } from "./handbookModel";
import "./HandbookPanel.css";

/** The glossary is a list of terms; every other section is a run of sub-headed paragraphs. */
const TERMS_SECTION_ID = "glossary";
/** Element ids are prefixed, so a section called "places" can never clash with another panel's id. */
const domId = (id: string) => `handbook-${id}`;
/** Space left above a heading that a jump brings to the top of the panel when no pinned row covers it. */
const JUMP_GAP_PX = 8;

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
 * (ui/handbookModel.ts). Opened from the side menu only, and a side panel like
 * its neighbours: it sits in the side column, scrolls inside itself and leaves
 * walking active. Focus moves to the title on open; Esc closes the panel
 * before it would leave a place.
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

  /** Scrolls the panel itself (never the page) so the heading sits at its top, under the search when that is pinned, then focuses it. */
  const jumpTo = (id: string) => {
    const scroller = panel.current;
    const heading = document.getElementById(domId(id));
    if (!scroller || !heading) return;
    // The top rows cover the text only while they are pinned (HandbookPanel.css unpins them on a short screen).
    const pinned = top.current && getComputedStyle(top.current).position === "sticky" ? top.current.offsetHeight : JUMP_GAP_PX;
    scroller.scrollTop += heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top - pinned;
    heading.focus({ preventScroll: true });
  };
  const clear = () => {
    setQuery("");
    field.current?.focus();
  };

  return (
    <section className="panel handbook" aria-labelledby={titleId} ref={panel} data-testid="handbook-panel">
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
