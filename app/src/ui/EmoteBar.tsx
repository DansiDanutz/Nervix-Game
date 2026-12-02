import { useEffect, useId, useRef, useState } from "react";
import { useEscapeLayer } from "../input/useEscapeLayer";
import { emoteStore, useEmoteState } from "../net/presenceEmoteStore";
import { EMOTES, readyAt, type EmoteId } from "../world/emotes";
import { emoteBarView, nextOpen, type EmoteOffer } from "./emoteBarModel";
import "./EmoteBar.css";

/** The wake-up is asked for a little late, so the cooldown certainly has its token when it fires. */
const WAKE_SLACK_MS = 20;

/** What the buttons may offer now. Re-renders once more when the cooldown has a token again. */
function useEmoteOffer(): EmoteOffer {
  const { shownAs, bucket } = useEmoteState();
  const [, setWoken] = useState(0);
  const at = readyAt(bucket);
  const ready = at <= Date.now();
  useEffect(() => {
    if (ready) return undefined;
    const id = window.setTimeout(() => setWoken((n) => n + 1), Math.max(0, at - Date.now()) + WAKE_SLACK_MS);
    return () => window.clearTimeout(id);
  }, [ready, at]);
  return { shownAs, ready };
}

/**
 * Emotes without a keyboard: a toggle at the end of the chat's row that opens the four emotes
 * (world/emotes.ts). A pick presses the same store as the 1 to 4 keys and closes the row; Esc
 * closes it too. The buttons are off, with the reason, while nobody can see the player or the
 * cooldown is empty (emoteBarModel.ts). Mounted by App inside PlayerChat, and only once the
 * player has started exploring, so the first untouched frame is as it was (AGENTS.md).
 */
export function EmoteBar() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const rowId = useId();
  const hintId = useId();
  const view = emoteBarView(useEmoteOffer());
  useEscapeLayer(open, () => setOpen((o) => nextOpen(o, "escape")));

  const pick = (id: EmoteId) => {
    emoteStore.press(id);
    setOpen((o) => nextOpen(o, "pick"));
    // The picked button is about to go: keep focus on a control that stays.
    toggle.current?.focus();
  };

  return (
    <div className="emote-bar" data-testid="emote-bar" data-open={open}>
      <button ref={toggle} type="button" className="emote-bar__toggle" aria-expanded={open} aria-controls={rowId}
        data-testid="emote-toggle" title="Emotes (keys 1 to 4)" onClick={() => setOpen((o) => nextOpen(o, "toggle"))}>
        Emote
      </button>
      {open && (
        <div className="emote-bar__row" id={rowId} role="group" aria-label="Emotes" aria-describedby={hintId} data-testid="emote-row">
          {EMOTES.map((e) => (
            <button key={e.id} type="button" className="emote-bar__emote" data-testid={`emote-${e.id}`} aria-keyshortcuts={e.key} disabled={!view.enabled}
              onClick={() => pick(e.id)}>
              <kbd className="emote-bar__key" aria-hidden="true">{e.key}</kbd>
              {e.label}
            </button>
          ))}
          <p className="emote-bar__hint" id={hintId} data-testid="emote-hint">{view.hint}</p>
        </div>
      )}
    </div>
  );
}
