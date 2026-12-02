import { useEffect, useState } from "react";
import type { Marker } from "../scene/marker";
import { distanceToMarker } from "../scene/marker";
import { whereFrom } from "../world/bearing";
import { guideEntries, guideIntro, type GuideTools } from "../world/guideEntries";
import { LANDMARKS } from "../world/landmarks";
import { questDestination, sealAt, type QuestState } from "../world/questFlow";
import { LINK_REL } from "./repoBadgeModel";
import { useRepoMeta } from "./useRepoMeta";

const TOOLS: GuideTools = { distanceTo: distanceToMarker, whereFrom, sealAt };
/** How often the bearings follow the player while the guide is open. */
const REFRESH_MS = 500;

export interface GuideProps {
  markers: Marker[];
  quest: QuestState | null;
  /** Where the player stands now (district frame); read on a timer, never stored in App state. */
  getPosition: () => { x: number; z: number };
  onClose: () => void;
}

/**
 * The District guide (G): the district's landmarks, each with a bearing from where the player
 * stands, a line on what to look for and a story to open, in the voice of the city guide.
 */
export function GuidePanel({ markers, quest, getPosition, onClose }: GuideProps) {
  const { url } = useRepoMeta();
  const [position, setPosition] = useState(getPosition);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = getPosition();
      // Re-render only when the player has moved: an open story must not flicker.
      setPosition((prev) => (prev.x === next.x && prev.z === next.z ? prev : next));
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [getPosition]);

  const entries = guideEntries({ landmarks: LANDMARKS, markers, position, quest, destination: questDestination(quest) }, TOOLS);

  return (
    <section className="panel guide" aria-label="District guide" data-testid="guide">
      <header className="panel__head">
        <strong>District guide</strong>
        <button type="button" className="panel__close" onClick={onClose} aria-label="Close guide">
          Close
        </button>
      </header>

      <p className="guide__intro">{guideIntro(quest)}</p>

      {entries.length === 0 ? (
        <p className="panel__hint" role="status">The guide is still finding its bearings. The district's places appear here as the square loads.</p>
      ) : (
        <ul className="guide__list">
          {entries.map((e) => (
            <li key={e.id} className={e.wanted ? "guide__row is-wanted" : "guide__row"} data-testid="guide-entry" data-landmark={e.id}>
              <span className="guide__name">{e.name}</span>
              <span className="guide__where">{e.where}</span>
              <span className="guide__hint">{e.hint}</span>
              {e.quest && <span className="guide__quest">{e.quest}</span>}
              <details className="guide__story">
                <summary>Hear its story</summary>
                <p>{e.story}</p>
              </details>
              {e.epilogue && (
                <details className="guide__story guide__story--after" data-testid="guide-epilogue">
                  <summary>What the seals changed</summary>
                  <p>{e.epilogue}</p>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="panel__hint">
        Nervix World is open source (AGPL-3.0):{" "}
        <a href={url} target="_blank" rel={LINK_REL} data-testid="guide-repo-link">code and stars on GitHub</a>
      </p>
      <p className="panel__hint">Press G to toggle · Esc to close · walking stays active</p>
    </section>
  );
}
