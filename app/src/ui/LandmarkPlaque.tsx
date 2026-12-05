import { useEffect, useId, useRef, useState } from "react";
import { useEscapeLayer } from "../input/useEscapeLayer";
import { wishOffered } from "../world/fountainWish";
import { TRIVIA_LABEL, triviaDay, triviaLineFor } from "../world/landmarkTrivia";
import { PLAQUE_KEY, plaquePromptLabel, plaquePromptVerb, type Plaque } from "../world/plaques";
import { FountainWish } from "./FountainWish";
import "./LandmarkPlaque.css";

/**
 * The offer inside the landmark prompt: a button, so a tap works where there is no F key. It sits
 * beside the prompt's two lines and never makes the prompt taller (the journal notice is docked
 * just above it); a narrow screen shows the verb alone, and the name stays whole.
 */
export function PlaquePrompt({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const label = plaquePromptLabel(open);
  const verb = plaquePromptVerb(open);
  return (
    <button type="button" className="plaque-prompt" data-testid="plaque-prompt" aria-label={label} aria-expanded={open} aria-keyshortcuts={PLAQUE_KEY} onClick={onToggle}>
      <kbd className="plaque-prompt__key" aria-hidden="true">{PLAQUE_KEY}</kbd>
      <span>{verb}<span className="plaque-prompt__rest">{label.slice(verb.length)}</span></span>
    </button>
  );
}

/**
 * The plaque being read: the landmark's name, its story and its lore. A labelled dialog that is
 * not modal: walking stays active, and walking away closes it (world/plaques.ts). Focus moves to
 * the heading on open and back to the control that opened it on close; Esc closes it before it
 * would close the guide. Under the plaque's words, one fact about the landmark, turned over each
 * day (world/landmarkTrivia.ts). The fountain's card ends with a wish to make (ui/FountainWish.tsx).
 */
export function PlaqueCard({ plaque, onClose }: { plaque: Plaque; onClose: () => void }) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [day] = useState(() => triviaDay(new Date()));
  const fact = triviaLineFor(plaque.id, day);

  useEffect(() => {
    const opener = document.activeElement;
    heading.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  useEscapeLayer(true, onClose);

  return (
    <section className="plaque" role="dialog" aria-labelledby={headingId} data-testid="plaque-card" data-landmark={plaque.id}>
      <header className="plaque__head">
        <h2 id={headingId} ref={heading} tabIndex={-1} className="plaque__name">{plaque.name}</h2>
        <button type="button" className="plaque__close" onClick={onClose} aria-label="Close the plaque">Close</button>
      </header>
      {plaque.paragraphs.map((text) => <p key={text} className="plaque__text">{text}</p>)}
      {fact && (
        <div className="plaque__trivia" role="note" data-testid="plaque-trivia">
          <strong className="plaque__trivia-label">{TRIVIA_LABEL}</strong> {fact}
        </div>
      )}
      {wishOffered(plaque.id) && <FountainWish />}
    </section>
  );
}
