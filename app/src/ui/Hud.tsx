import { usePointerModality } from "../input/usePointerModality";
import type { Marker } from "../scene/marker";
import { landmarkById } from "../world/landmarks";
import type { PlaqueState } from "../shell/usePlaque";
import { PlaqueCard, PlaquePrompt } from "./LandmarkPlaque";
import { QUEST_DONE_LINE, QUEST_STEPS, QUEST_TITLE, questRows, sealAt, type QuestState } from "../world/questFlow";

const SEAL_COUNT = QUEST_STEPS.filter((s) => s.id.startsWith("seal-")).length;

/**
 * Top-left quest, docked under the title. On arrival it is a one-line chip so the
 * left-hand merchant house and cafe read; it opens once the player starts exploring
 * or clicks it. Open, it lists the server's steps: done, next, still to come.
 */
function QuestCard({ open, quest, onToggle }: { open: boolean; quest: QuestState | null; onToggle: () => void }) {
  const seals = quest?.seals.length ?? 0;
  return (
    <section className={open ? "hud__quest" : "hud__quest is-collapsed"} data-testid="quest" data-open={open}>
      <button type="button" className="hud__quest-toggle" aria-expanded={open} onClick={onToggle}>
        <h2>{QUEST_TITLE}</h2>
        {!open && <span className="hud__quest-count">{seals}/{SEAL_COUNT}</span>}
      </button>
      {open && (
        <ol>
          {questRows(quest).map((row) => (
            <li
              key={row.id}
              className={row.done ? "is-done" : row.current ? "is-current" : undefined}
              aria-current={row.current ? "step" : undefined}
              data-step={row.id}
              data-done={row.done}
            >
              {row.text}
            </li>
          ))}
        </ol>
      )}
      {open && quest?.completed && <p className="hud__quest-done" data-testid="quest-complete">{QUEST_DONE_LINE}</p>}
    </section>
  );
}

/**
 * What the player is standing at: the landmark's name and what can be done there. A seal that can
 * be recovered makes the prompt a button, so a tap works where there is no E key. Otherwise the
 * prompt offers the landmark's plaque (F, or its button).
 */
function LandmarkPrompt({ nearby, quest, onRecoverSeal, plaque }: { nearby: Marker; quest: QuestState | null; onRecoverSeal: () => void; plaque: PlaqueState }) {
  const landmark = landmarkById(nearby.id);
  const touch = usePointerModality() === "coarse";
  const name = landmark?.name ?? nearby.kind ?? "interaction";
  if (sealAt(quest, nearby.seal)) {
    return (
      <button type="button" className="hud__prompt hud__prompt--action" data-testid="seal-prompt" onClick={onRecoverSeal}>
        <span>{name}</span>
        <small>{touch ? "Tap to recover the seal" : "Press E to recover the seal"}</small>
      </button>
    );
  }
  const held = landmark?.seal && quest?.seals.includes(landmark.seal.id) ? landmark.seal.name : null;
  return (
    <div className="hud__prompt" data-testid="landmark-prompt" data-landmark={nearby.id}>
      <span>{name}</span>
      <small>{held ? `${held}: recovered` : landmark ? (touch ? "Its story is in the guide" : "Press G for its story") : nearby.slot}</small>
      {plaque.offer?.id === nearby.id && <PlaquePrompt open={plaque.open !== null} onToggle={plaque.toggle} />}
    </div>
  );
}

export function Hud({
  session,
  nearby,
  quest,
  questOpen,
  onToggleQuest,
  onRecoverSeal,
  notice,
  plaque,
}: {
  session: { displayName: string; role: string; demo: boolean };
  nearby: Marker | null;
  quest: QuestState | null;
  questOpen: boolean;
  onToggleQuest: () => void;
  onRecoverSeal: () => void;
  /** A line the quest just earned (a seal's story); shown for a few seconds. */
  notice: string | null;
  /** The landmark plaque in reach and the one being read (shell/usePlaque). */
  plaque: PlaqueState;
}) {
  const seals = quest?.seals.length ?? 0;
  return (
    <div className="hud">
      <header className="hud__top">
        <div className="hud__brand">
          <div className="hud__wordmark">
            <strong>Nervix World</strong>
            <span className="hud__tag">{session.demo ? "demo session" : session.role}</span>
          </div>
          <QuestCard open={questOpen} quest={quest} onToggle={onToggleQuest} />
        </div>
        {/* The collapsed quest chip already shows the seal count; the separate chip only joins the open card. */}
        {questOpen && <div className="hud__seals">Seals {seals}/{SEAL_COUNT}</div>}
      </header>

      {notice && <p className="hud__notice" role="status" data-testid="seal-notice">{notice}</p>}
      {plaque.open && <PlaqueCard plaque={plaque.open} onClose={plaque.close} />}
      {nearby && <LandmarkPrompt nearby={nearby} quest={quest} onRecoverSeal={onRecoverSeal} plaque={plaque} />}
    </div>
  );
}
