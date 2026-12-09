import { useEffect, useMemo, useRef, useState } from "react";
import type { BoardContext } from "../features/panelContext";
import { buildShowcaseRows, showcaseCta } from "../features/districtShowcaseModel";
import "./DistrictShowcasePanel.css";

export interface DistrictShowcasePanelProps {
  readonly board: BoardContext;
  readonly signedIn: boolean;
  readonly onOpenTarget: (panel: "deed" | "account") => void;
  readonly onClose: () => void;
  readonly returnFocus: () => HTMLElement | null;
}

/** Open Shops directory for Fountain Square: live merchant discovery + NervixPay merchant CTA. */
export function DistrictShowcasePanel({
  board,
  signedIn,
  onOpenTarget,
  onClose,
  returnFocus,
}: DistrictShowcasePanelProps) {
  const [query, setQuery] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        queueMicrotask(() => returnFocus()?.focus());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, returnFocus]);

  const pos = board.getPosition();
  const rows = useMemo(() => buildShowcaseRows(board.doors, pos, query), [board.doors, pos, query]);
  const cta = showcaseCta(signedIn);

  const closeAndReturn = () => {
    onClose();
    queueMicrotask(() => returnFocus()?.focus());
  };

  return (
    <section className="district-showcase" role="region" aria-label="Open shops on Fountain Square">
      <div className="district-showcase__head">
        <h2 ref={headingRef} tabIndex={-1} className="district-showcase__title">
          Open Shops
        </h2>
        <button type="button" className="district-showcase__close" aria-label="Close open shops" onClick={closeAndReturn}>
          ×
        </button>
      </div>

      <input
        type="search"
        className="district-showcase__search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Filter open shops..."
        aria-label="Filter open shops"
      />

      {!board.loaded ? (
        <p className="district-showcase__empty">Loading open shops on Fountain Square…</p>
      ) : rows.length === 0 ? (
        <p className="district-showcase__empty">
          {query.trim()
            ? `No open shops match "${query.trim()}".`
            : "No merchant doors are open yet — be the first storefront on Fountain Square."}
        </p>
      ) : (
        <ul className="district-showcase__list">
          {rows.map((row) => (
            <li key={row.id} className="district-showcase__row">
              <div>
                <div className="district-showcase__name">{row.name}</div>
                <div className="district-showcase__meta">{board.atPlaza ? row.summary : "On Fountain Square"}</div>
              </div>
              <span className="district-showcase__badge">Open</span>
            </li>
          ))}
        </ul>
      )}

      <div className="district-showcase__cta">
        <p className="district-showcase__cta-hint">{cta.hint}</p>
        <button
          type="button"
          className="district-showcase__cta-btn"
          onClick={() => onOpenTarget(cta.targetPanel)}
        >
          {cta.label} →
        </button>
      </div>
    </section>
  );
}
