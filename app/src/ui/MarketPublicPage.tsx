import { useEffect, useRef } from "react";
import { MarketNotes } from "./MarketNotes";
import { MARKET_PAGE } from "./accessGateContent";

export interface MarketPublicPageProps {
  onClose: () => void;
  /** Where focus goes when the page closes (the landing page's link). */
  returnFocus?: () => HTMLElement | null;
}

/**
 * The Market Corner's tips for guests: the same notes as the in-world panel (ui/MarketNotes.tsx),
 * over the landing page at #market, with no sign-in (GET /market is public). A modal page: the
 * landing page behind it is inert while it is open, focus starts on its heading, Esc and the
 * close button put it away and give focus back to the link that opened it.
 */
export function MarketPublicPage({ onClose, returnFocus }: MarketPublicPageProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const returnRef = useRef(returnFocus);
  returnRef.current = returnFocus;
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.repeat) closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      returnRef.current?.()?.focus();
    };
  }, []);

  return (
    <div className="market-page" role="dialog" aria-modal="true" aria-labelledby="market-page-title" data-testid="market-page">
      <div className="market-page__sheet">
        <header className="market-page__head">
          <h2 id="market-page-title" ref={heading} tabIndex={-1} className="market-page__title">{MARKET_PAGE.title}</h2>
          <button type="button" className="market-page__close" onClick={onClose} data-testid="market-page-close">{MARKET_PAGE.close}</button>
        </header>
        <p className="market-page__lead">{MARKET_PAGE.lead}</p>
        <MarketNotes />
      </div>
    </div>
  );
}
