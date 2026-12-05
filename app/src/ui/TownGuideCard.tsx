import { useState, useSyncExternalStore } from "react";
import { GUIDE_NAME, townGuide } from "../world/townGuide";
import { LANDMARKS } from "../world/landmarks";
import { RIDDLE_ANSWER_LABEL, RIDDLE_LABEL, riddleFor, triviaDay } from "../world/landmarkTrivia";
import { askNextTip } from "../world/tellTownGuide";
import { segmentsOf } from "./handbookModel";
import "./TownGuideCard.css";

/**
 * What the town guide is telling the player (world/townGuide.ts): the tip in words, with key names
 * as <kbd>, and a button for the next one, so a tap works where there is no E key. Drawn only
 * while the player stands at the guide, so the first untouched frame is exactly as it was without
 * a guide. The polite live region reads each tip (world/tellTownGuide.ts); this card is not a
 * second live region. Under the tip the guide offers the riddle of the day, whose answer is a
 * landmark (world/landmarkTrivia.ts), folded away until asked for.
 */
export function TownGuideCard() {
  const { tip } = useSyncExternalStore(townGuide.subscribe, townGuide.get);
  if (!tip) return null;
  return (
    <section className="town-guide" aria-label={GUIDE_NAME} data-testid="town-guide-card" data-tip={tip.id}>
      <p className="town-guide__name">{GUIDE_NAME}</p>
      <p className="town-guide__tip" data-testid="town-guide-tip">
        {segmentsOf(tip.text).map((s, i) => (s.key ? <kbd key={i}>{s.text}</kbd> : s.text))}
      </p>
      <GuideRiddle />
      <button type="button" className="town-guide__next" data-testid="town-guide-next" onClick={askNextTip}>
        Next tip <kbd aria-hidden="true">E</kbd>
      </button>
    </section>
  );
}

/** The riddle of the day, read once when the guide starts talking, and its answer behind a native disclosure. */
function GuideRiddle() {
  const [riddle] = useState(() => riddleFor(LANDMARKS, triviaDay(new Date())));
  if (!riddle) return null;
  return (
    <div className="town-guide__riddle" role="note" data-testid="town-guide-riddle" data-landmark={riddle.id}>
      <p className="town-guide__riddle-text"><strong>{RIDDLE_LABEL}:</strong> {riddle.text}</p>
      <details className="town-guide__answer">
        <summary>{RIDDLE_ANSWER_LABEL}</summary>
        <span data-testid="town-guide-riddle-answer">{riddle.answer}</span>
      </details>
    </div>
  );
}
