import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api } from "../net/api";
import { useEscapeLayer } from "../input/useEscapeLayer";
import { canEnterBusinesses } from "../profile/access";
import { checkDisplayName, nameMessage, refusalFromError, type NameRefusal } from "../profile/displayName";
import "./ProfileCard.css";

export type ProfileReason = "welcome" | "door";

const LEAD: Readonly<Record<ProfileReason, string>> = Object.freeze({
  welcome: "Welcome to Nervix World! Pick the name other visitors will see. It unlocks the shops, their catalogues and their AI assistants.",
  door: "One quick step before you go inside: pick the name other visitors will see. Then we will take you straight in.",
});

const SAVE_FAILED = "Your profile could not be saved. Check your connection and try again.";

/** Saves the name, then confirms the level the server now grants. Resolves to an error message or null. */
async function saveProfile(name: string): Promise<{ refusal: NameRefusal | null; error: string | null }> {
  try {
    await api.completeProfile(name);
    const me = await api.me();
    return canEnterBusinesses(me.level) ? { refusal: null, error: null } : { refusal: null, error: SAVE_FAILED };
  } catch (e) {
    const refusal = refusalFromError(e);
    return { refusal, error: refusal ? null : SAVE_FAILED };
  }
}

/**
 * "Finish your profile": opened from the "Choose your name" chip (never over
 * the arrival view) and when an explorer tries a door. Asks for the display name (checked like the server
 * does); the character look stays optional until the character creator (M2).
 * Focus starts in the name field and returns to where it was on close; Esc
 * closes it like the other panels.
 */
export function ProfileCard({ reason, onDone, onDismiss }: {
  reason: ProfileReason;
  onDone: (displayName: string) => void;
  onDismiss: () => void;
}) {
  const [name, setName] = useState("");
  const [refusal, setRefusal] = useState<NameRefusal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // False once the card is closed: a save still in flight then neither moves the player nor sets state.
  const open = useRef(true);
  const titleId = useId();
  const nameId = useId();
  const hintId = useId();
  const errorId = useId();
  useEscapeLayer(true, onDismiss);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    open.current = true;
    input.current?.focus();
    return () => {
      open.current = false;
      opener?.focus?.();
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const check = checkDisplayName(name);
    if (!check.ok) {
      setRefusal(check.reason);
      setError(null);
      input.current?.focus();
      return;
    }
    setBusy(true);
    const saved = await saveProfile(check.name);
    // Dismissed while saving ("Not now" or Esc): the name is saved, but the player stays where they chose to be.
    if (!open.current) return;
    setBusy(false);
    setRefusal(saved.refusal);
    setError(saved.error);
    if (!saved.refusal && !saved.error) onDone(check.name);
    else input.current?.focus();
  }

  const problem = refusal ? nameMessage(refusal) : error;
  return (
    <section className="profile-card" role="dialog" aria-labelledby={titleId} data-testid="profile-card" data-reason={reason}
      onKeyDown={(e) => {
        // The shell ignores keys typed into fields, so Esc in the name field is handled here.
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onDismiss();
      }}>
      <form className="profile-card__form" onSubmit={submit} noValidate>
        <h2 id={titleId} className="profile-card__title">Finish your profile</h2>
        <p className="profile-card__lead">{LEAD[reason]}</p>
        <label htmlFor={nameId} className="profile-card__label">Display name</label>
        <input
          id={nameId} ref={input} value={name} autoComplete="nickname" maxLength={60} placeholder="For example, Mara Fountain"
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${hintId} ${errorId}` : hintId}
          onChange={(e) => { setName(e.target.value); setRefusal(null); setError(null); }}
        />
        <p id={hintId} className="profile-card__hint">2 to 40 characters. Letters, numbers and spaces work best.</p>
        {problem && <p id={errorId} className="profile-card__error" role="alert">{problem}</p>}
        <p className="profile-card__optional">
          Character look: optional for now. You can choose one any time under Menu, Appearance.
        </p>
        <div className="profile-card__actions">
          <button type="submit" disabled={busy}>{busy ? "Saving…" : reason === "door" ? "Save and go in" : "Save profile"}</button>
          <button type="button" className="profile-card__later" onClick={onDismiss}>Not now</button>
        </div>
      </form>
    </section>
  );
}
