import { useEffect, useRef } from "react";
import type { TableOverlay as Overlay } from "../world/tableSession";
import "./TableOverlay.css";

interface Props {
  overlay: Overlay;
  onOpen: () => void;
  onLeave: () => void;
}

const COPY: Record<Exclude<Overlay, "none" | "fade">, { title: string; lead: string }> = {
  launching: { title: "Opening OpenPlayers…", lead: "The poker app opens in its own window. Sign in there to play." },
  blocked: { title: "The OpenPlayers window did not open", lead: "Your browser may have blocked it. Open it again, or leave the table." },
  playing: { title: "Playing at OpenPlayers — close the app to return", lead: "When you close the app window you are back on the street outside the casino." },
};

/** The card shown while seated at a casino poker table, and the fade back to the street. */
export function TableOverlay({ overlay, onOpen, onLeave }: Props) {
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    primary.current?.focus({ preventScroll: true });
  }, [overlay]);
  if (overlay === "none") return null;
  if (overlay === "fade") return <div className="table-fade" data-testid="table-fade" aria-hidden="true" />;
  const copy = COPY[overlay];
  // Re-opening a live window by name would reload the app, so only a blocked launch offers it.
  const canOpen = overlay === "blocked";
  return (
    <div className="table-overlay" role="dialog" aria-modal="false" aria-labelledby="table-overlay-title"
      data-testid="table-overlay" data-table-state={overlay}>
      <h2 id="table-overlay-title" className="table-overlay__title">{copy.title}</h2>
      <p className="table-overlay__lead">{copy.lead}</p>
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
