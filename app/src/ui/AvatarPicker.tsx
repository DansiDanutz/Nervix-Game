import { useEffect, useReducer, useRef, type KeyboardEvent } from "react";
import { useKeepInColumn } from "./useKeepInColumn";
import { api, ApiError, AVATAR_PRESETS, type AvatarPreset } from "../net/api";
import { AVATAR_BODIES, DEFAULT_BODY } from "../net/api/avatar";
import { INITIAL_PICKER, canSave, createPickerReducer, radioKeyTarget, radioTabIndex, type PickerState } from "./avatarPickerModel";
import { myBodyStore, myPresetStore } from "../player/useMyPreset";
import "./AvatarPicker.css";

const PRESET_IDS: readonly string[] = AVATAR_PRESETS.map((p) => p.id);
const BODY_IDS: readonly string[] = AVATAR_BODIES.map((b) => b.id);
const reducer = createPickerReducer(PRESET_IDS, BODY_IDS, DEFAULT_BODY);
/** What each body is, under its label (the hero bodies follow the ref3 / A13-A15 reference sheets). */
const BODY_HINTS: Readonly<Record<string, string>> = Object.freeze({
  k1: "Stylised, wears your colours",
  a13_merchant: "A13 hero",
  a14_cafe_keeper: "A14 hero",
  a15_traveler: "A15 hero",
  ref3_artisan: "Artisan hero",
});

const message = (e: unknown, fallback: string) =>
  e instanceof ApiError && e.status === 401 ? "Sign in to choose an appearance." : e instanceof Error ? e.message : fallback;

/** Three stripes (tunic, trim, legs) over the skin tone: enough to tell presets apart. */
function Swatch({ preset }: { preset: AvatarPreset }) {
  const { tunic, trim, legs, skin } = preset.palette;
  return (
    <span className="avatar-picker__swatch" aria-hidden="true" style={{ background: skin }}>
      <span style={{ background: tunic }} />
      <span style={{ background: trim }} />
      <span style={{ background: legs }} />
    </span>
  );
}

function PresetGrid({ state, onChoose }: { state: PickerState; onChoose: (id: string) => void }) {
  const group = useRef<HTMLDivElement>(null);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const next = radioKeyTarget(PRESET_IDS, state.chosen, e.key);
    if (next === null || state.status !== "ready") return;
    // Arrows here pick a preset; they must not also walk the avatar.
    e.preventDefault();
    e.stopPropagation();
    onChoose(next);
    group.current?.querySelector<HTMLButtonElement>(`[data-preset="${next}"]`)?.focus();
  }

  return (
    <div ref={group} className="avatar-picker__grid" role="radiogroup" aria-label="Appearance presets" onKeyDown={onKeyDown}>
      {AVATAR_PRESETS.map((p) => (
        <button
          key={p.id}
          type="button"
          role="radio"
          aria-checked={state.chosen === p.id}
          tabIndex={radioTabIndex(PRESET_IDS, state.chosen, p.id)}
          data-preset={p.id}
          className="avatar-picker__option"
          disabled={state.status !== "ready"}
          onClick={() => onChoose(p.id)}
        >
          <Swatch preset={p} />
          <span className="avatar-picker__label">{p.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Hero body choice: the K1 body (dressed by the preset) or an AV2 hero (A13 merchant, A15 traveler). */
function BodyGrid({ state, onChoose }: { state: PickerState; onChoose: (id: string) => void }) {
  const group = useRef<HTMLDivElement>(null);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const next = radioKeyTarget(BODY_IDS, state.chosenBody, e.key);
    if (next === null || state.status !== "ready") return;
    e.preventDefault();
    e.stopPropagation();
    onChoose(next);
    group.current?.querySelector<HTMLButtonElement>(`[data-body="${next}"]`)?.focus();
  }

  return (
    <div ref={group} className="avatar-picker__grid avatar-picker__bodies" role="radiogroup" aria-label="Body" onKeyDown={onKeyDown}>
      {AVATAR_BODIES.map((b) => (
        <button
          key={b.id}
          type="button"
          role="radio"
          aria-checked={state.chosenBody === b.id}
          tabIndex={radioTabIndex(BODY_IDS, state.chosenBody, b.id)}
          data-body={b.id}
          data-testid={`avatar-body-${b.id}`}
          className="avatar-picker__option"
          disabled={state.status !== "ready"}
          onClick={() => onChoose(b.id)}
        >
          <span className="avatar-picker__label">
            {b.label}
            <span className="avatar-picker__hint">{BODY_HINTS[b.id] ?? ""}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** Appearance picker: reads and writes the signed-in player's own preset and body (GET/PUT /me/avatar). */
export function AvatarPicker({ onClose }: { onClose?: () => void }) {
  const [state, dispatch] = useReducer(reducer, INITIAL_PICKER);
  // The side column scrolls (on a phone, the side sheet) and this opens below other rows: it is kept in view.
  const root = useRef<HTMLElement>(null);
  useKeepInColumn(root);

  useEffect(() => {
    if (state.status !== "loading") return;
    let live = true;
    api.myAvatar()
      .then((a) => live && dispatch({ type: "loaded", preset: a.preset, body: a.body }))
      .catch((e) => live && dispatch({ type: "failed", error: message(e, "could not load your appearance") }));
    return () => { live = false; };
  }, [state.status]);

  async function save() {
    if (!canSave(state) || !state.chosen) return;
    dispatch({ type: "save" });
    try {
      const saved = await api.saveAvatar(state.chosen, state.chosenBody ?? undefined);
      dispatch({ type: "saved", preset: saved.preset, body: saved.body });
      myPresetStore.set(saved.preset); // the local avatar wears it at once
      if (saved.body) myBodyStore.set(saved.body);
    } catch (e) {
      dispatch({ type: "failed", error: message(e, "could not save") });
    }
  }

  return (
    <section ref={root} className="panel avatar-picker" aria-label="Appearance" data-testid="avatar-picker" data-saved-preset={state.saved ?? ""} data-saved-body={state.savedBody ?? ""}>
      <header className="panel__head">
        <strong>Appearance</strong>
        <span className="panel__tag">{state.status === "saving" ? "saving" : "preset"}</span>
      </header>
      {state.status === "loading" && <p className="panel__hint">Loading your appearance…</p>}
      {state.status !== "loading" && state.status !== "error" && (
        <>
          <p className="panel__hint avatar-picker__heading">Body</p>
          <BodyGrid state={state} onChoose={(id) => dispatch({ type: "chooseBody", body: id })} />
          <p className="panel__hint avatar-picker__heading">Colours (classic body)</p>
          <PresetGrid state={state} onChoose={(id) => dispatch({ type: "choose", preset: id })} />
        </>
      )}
      {state.error && <p className="panel__error" role="alert">{state.error}</p>}
      {state.status === "error" && (
        <button type="button" data-testid="avatar-picker-retry" onClick={() => dispatch({ type: "retry" })}>Retry</button>
      )}
      <div className="panel__row">
        <button type="button" onClick={save} disabled={!canSave(state)}>Save appearance</button>
        {onClose && <button type="button" className="panel__link" onClick={onClose}>Close</button>}
      </div>
    </section>
  );
}
