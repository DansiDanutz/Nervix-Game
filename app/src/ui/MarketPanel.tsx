import { useEffect, useId, useRef } from "react";
import { useEscapeLayer } from "../input/useEscapeLayer";
import { MARKET_COPY, MarketNotes } from "./MarketNotes";
import { useKeepInColumn } from "./useKeepInColumn";

export interface MarketPanelProps {
  onClose: () => void;
  returnFocus?: () => HTMLElement | null;
}

/**
 * The Market Corner's tips in the side column: opened from the menu, by a click on the corner's
 * big screen, or with E while sitting there. A side panel like its neighbours: it scrolls inside
 * itself and leaves the world running, and keeps itself whole in the column (on a phone, the sheet)
 * as it opens and as the notes load. Focus moves to the heading on open and back to the opener on
 * close; Esc closes it before it would stand the player up.
 */
export function MarketPanel({ onClose, returnFocus }: MarketPanelProps) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLElement>(null);
  useKeepInColumn(root);
  const returnRef = useRef(returnFocus);
  returnRef.current = returnFocus;
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    return () => returnRef.current?.()?.focus();
  }, []);
  useEscapeLayer(true, onClose);

  return (
    <section ref={root} className="panel market" aria-labelledby={headingId} data-testid="market-panel">
      <header className="panel__head">
        <h2 id={headingId} ref={heading} tabIndex={-1} className="market__title">{MARKET_COPY.title}</h2>
        <button type="button" className="panel__close" onClick={onClose} aria-label="Close market notes">Close</button>
      </header>
      <MarketNotes />
    </section>
  );
}
