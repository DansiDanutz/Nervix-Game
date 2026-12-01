import { useEffect, useRef } from "react";
import type { TableOverlay as Overlay } from "../world/tableSession";
import "./TableOverlay.css";

interface Props {
  overlay: Overlay;
  /** Why OpenPlayers is unavailable (a configuration problem), shown with the unavailable card. */
  detail?: string | null;
  onOpen: () => void;
  onLeave: () => void;
}

const COPY: Record<Exclude<Overlay, "none" | "fade">, { title: string; lead: string }> = {
  blocked: { title: "The OpenPlayers window did not open", lead: "Your browser may have blocked it. Open it again, or leave the table." },
  unavailable: { title: "OpenPlayers is not available right now", lead: "The poker app cannot be opened from this game build. Leave the table to go back to the street." },
  playing: { title: "Playing at OpenPlayers — close the app to return", lead: "When you close the app window you are back on the street outside the casino." },
};

/** The card shown while seated at a casino poker table, and the fade back to the street. */
export function TableOverlay({ overlay, detail = null, onOpen, onLeave }: Props) {
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    primary.current?.focus({ preventScroll: true });
  }, [overlay]);
  if (overlay === "none") return null;
  if (overlay === "fade") return <div className="table-fade" data-testid="table-fade" aria-hidden="true" />;
  const copy = COPY[overlay];
  // Only a blocked launch offers Open: playing has the window already, and an unavailable app cannot open.
  const canOpen = overlay === "blocked";
  return (
    <div className="table-overlay" role="dialog" aria-modal="false" aria-labelledby="table-overlay-title"
      data-testid="table-overlay" data-table-state={overlay}>
      <h2 id="table-overlay-title" className="table-overlay__title">{copy.title}</h2>
      <p className="table-overlay__lead">{copy.lead}</p>
      {overlay === "unavailable" && detail && (
        <p className="table-overlay__detail" data-testid="table-overlay-detail">OpenPlayers address {detail}.</p>
      )}
      <div className="table-overlay__actions">
        {canOpen && (
          <button ref={primary} type="button" className="table-overlay__open" data-testid="open-openplayers" onClick={onOpen}>
            Open OpenPlayers
          </button>
        )}
        <button ref={canOpen ? undefined : primary} type="button" className="table-overlay__leave" data-testid="leave-table" onClick={onLeave}>
          Leave table
        </button>
      </div>
    </div>
  );
}
