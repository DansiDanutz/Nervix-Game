/**
 * The Deed wizard (M4): choose a street plot, name the shop, pick an interior,
 * write a welcome, then open the shop. Each step writes the server's draft
 * and shows what the server answered; whether the shop may open is the
 * server's publishBlocker. A labelled dialog: focus moves in on open, Esc closes.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { call } from "../../net/api/http";
import { THEMES, deedEndpoints, type Deed, type DeedCalls, type StreetPlot, type Theme } from "../../net/api/deed";
import { useEscapeLayer } from "../../input/useEscapeLayer";
import { loadSliceLayout } from "../../scene/slice";
import type { District } from "../../scene/districts";
import { worldRefresh } from "../../world/worldRefresh";
import {
  STEPS, STEP_TITLES, blockerNeedsMembership, blockerNeedsPassport, blockerText, draftLocked, holdText, loadErrorView, nameLockNotice, needsMembership,
  plotMap, refusalText, shopPath, stepState, type MapPoint, type Step,
} from "./deedModel";
import "./DeedWizard.css";

const deeds: DeedCalls = deedEndpoints(call);
const TITLE_ID = "deed-title";
const THEME_WORDS: Readonly<Record<Theme, string>> = Object.freeze({ salon: "Salon", workshop: "Workshop", gallery: "Gallery", cafe: "Café" });
const STATE_WORDS = Object.freeze({ done: "Done", todo: "To do", locked: "Later" });

type Load = { state: "loading" } | { state: "ready"; deed: Deed; plots: readonly StreetPlot[] } | { state: "error"; message: string };

function StepItem({ deed, step, index, children }: { deed: Deed; step: Step; index: number; children: ReactNode }) {
  const state = stepState(deed, step);
  return (
    <li className="deed__step" data-testid={`deed-step-${step}`} data-state={state}>
      <div className="deed__step-head">
        <h3 className="deed__step-title">{index + 1}. {STEP_TITLES[step]}</h3>
        <span className={`deed__badge deed__badge--${state}`}>{STATE_WORDS[state]}</span>
      </div>
      {state !== "locked" && children}
    </li>
  );
}

function PlotMap({ points, chosen, onChoose }: { points: readonly MapPoint[]; chosen: string; onChoose: (id: string) => void }) {
  if (points.length === 0) return null;
  return (
    <svg className="deed__map" viewBox="0 0 100 100" role="img" aria-label="Street plots map" data-testid="deed-map">
      {points.map((p) => (
        <circle key={p.id} cx={p.x} cy={p.y} r={p.id === chosen ? 5 : 3.5} className={`deed__dot deed__dot--${p.mark}`}
          data-plot={p.id} onClick={p.mark === "free" ? () => onChoose(p.id) : undefined}>
          <title>{p.id}</title>
        </circle>
      ))}
    </svg>
  );
}

function PlotStep({ deed, plots, district, busy, onHold, onRelease }: {
  deed: Deed; plots: readonly StreetPlot[]; district: District; busy: boolean; onHold: (id: string) => void; onRelease: (id: string) => void;
}) {
  const [chosen, setChosen] = useState(plots[0]?.plotId ?? "");
  const [points, setPoints] = useState<readonly MapPoint[]>([]);
  const mine = deed.hold?.plotId ?? null;
  useEffect(() => {
    let live = true;
    loadSliceLayout({ base: district.base, district: district.id })
      .then((layout) => live && setPoints(plotMap(layout.plots ?? [], plots, mine))).catch(() => live && setPoints([]));
    return () => { live = false; };
  }, [plots, mine, district]);
  if (deed.hold) {
    return (
      <div className="deed__held">
        <p data-testid="deed-held">Plot {deed.hold.plotId}. {holdText(deed.hold.expiresAt, Date.now())}</p>
        {deed.house?.stage !== "open" && (
          <button type="button" className="panel__link" disabled={busy} onClick={() => onRelease(deed.hold!.plotId)}>Release this plot</button>
        )}
      </div>
    );
  }
  if (deed.house?.plotId) return <p data-testid="deed-held">Your shop stands on plot {deed.house.plotId}.</p>;
  if (plots.length === 0) return <p className="panel__hint">No street plot is free right now. Try again later.</p>;
  const submit = (e: FormEvent) => { e.preventDefault(); if (chosen) onHold(chosen); };
  return (
    <form className="deed__form" onSubmit={submit}>
      <PlotMap points={points} chosen={chosen} onChoose={setChosen} />
      <label htmlFor="deed-plot">Free plots</label>
      <div className="panel__row">
        <select id="deed-plot" value={chosen} onChange={(e) => setChosen(e.target.value)}>
          {plots.map((p) => <option key={p.plotId} value={p.plotId}>{p.plotId} · {p.district}</option>)}
        </select>
        <button type="submit" disabled={busy || chosen === ""}>Hold this plot</button>
      </div>
      <p className="panel__hint">A hold keeps the plot yours for {Math.round(deed.holdTtlMinutes / 60)} hours while you set up.</p>
    </form>
  );
}

function TextStep({ id, label, initial, max, busy, locked, button, notice = null, onSave }: {
  id: string; label: string; initial: string; max: number; busy: boolean; locked: boolean; button: string; notice?: string | null; onSave: (v: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const submit = (e: FormEvent) => { e.preventDefault(); onSave(value.trim()); };
  return (
    <form className="deed__form" onSubmit={submit}>
      <label htmlFor={id}>{label}</label>
      <div className="panel__row">
        <input id={id} value={value} onChange={(e) => setValue(e.target.value)} maxLength={max} disabled={locked} autoComplete="off" required />
        <button type="submit" disabled={busy || locked || value.trim() === ""}>{button}</button>
      </div>
      {notice && <p className="panel__hint deed__notice" data-testid={`${id}-notice`}>{notice}</p>}
    </form>
  );
}

function InteriorStep({ deed, busy, locked, onSave }: { deed: Deed; busy: boolean; locked: boolean; onSave: (t: Theme) => void }) {
  const [theme, setTheme] = useState<Theme>(deed.profile?.theme ?? THEMES[0]);
  return (
    <form className="deed__form" onSubmit={(e) => { e.preventDefault(); onSave(theme); }}>
      <fieldset className="deed__themes" disabled={locked}>
        <legend>Interior</legend>
        {THEMES.map((t) => (
          <label key={t} className="deed__theme">
            <input type="radio" name="deed-theme" value={t} checked={theme === t} onChange={() => setTheme(t)} />
            <span>{THEME_WORDS[t]}</span>
          </label>
        ))}
      </fieldset>
      <div className="panel__row"><button type="submit" disabled={busy || locked}>Save interior</button></div>
    </form>
  );
}

function OpenStep({ deed, busy, onPublish, onUnpublish, onPassport, onMembership }: {
  deed: Deed; busy: boolean; onPublish: () => void; onUnpublish: () => void; onPassport: () => void; onMembership: () => void;
}) {
  const blocker = blockerText(deed.publishBlocker);
  if (deed.house?.stage === "open") {
    return (
      <div className="deed__open">
        <p data-testid="deed-open">Your shop is open at <a href={shopPath(deed.house.slug ?? "")} data-testid="deed-link">{shopPath(deed.house.slug ?? "")}</a></p>
        <button type="button" className="panel__link" disabled={busy} onClick={onUnpublish}>Close my shop</button>
      </div>
    );
  }
  return (
    <div className="deed__open">
      {blocker && <p className="deed__blocker" data-testid="deed-blocker" data-code={deed.publishBlocker}>{blocker}</p>}
      {blockerNeedsPassport(deed.publishBlocker) && <button type="button" onClick={onPassport}>Open Business passport</button>}
      {blockerNeedsMembership(deed.publishBlocker) && <button type="button" onClick={onMembership}>Open Membership</button>}
      <div className="panel__row">
        <button type="button" disabled={busy || blocker !== null} onClick={onPublish}>Open my shop</button>
      </div>
    </div>
  );
}

export interface DeedWizardProps {
  /** The district whose plot map is drawn (App's ?district=). */
  readonly district: District;
  readonly onClose: () => void;
  readonly onOpenPassport: () => void;
  readonly onOpenMembership: () => void;
}

export function DeedWizard({ district, onClose, onOpenPassport, onOpenMembership }: DeedWizardProps) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEscapeLayer(true, onClose);
  useEffect(() => title.current?.focus(), []);

  useEffect(() => {
    if (load.state !== "loading") return;
    let live = true;
    Promise.all([deeds.myDeed(), deeds.availablePlots()])
      .then(([deed, plots]) => live && setLoad({ state: "ready", deed, plots }))
      .catch((e) => live && setLoad({ state: "error", message: loadErrorView(e).message }));
    return () => { live = false; };
  }, [load.state]);

  /**
   * Every write is followed by a fresh read: the wizard shows the server's deed, never a guess.
   * A write that changes the street (hold, open, close, release) also refreshes the world's
   * directory, so the scaffold and the door show without a reload (B3/B5).
   */
  async function run(action: () => Promise<unknown>, changesStreet = false) {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (changesStreet) worldRefresh.request();
    } catch (e) {
      setError(refusalText(e));
    } finally {
      setBusy(false);
      setLoad({ state: "loading" });
    }
  }

  const deed = load.state === "ready" ? load.deed : null;
  const propertyId = deed?.house?.propertyId ?? "";
  const locked = deed ? draftLocked(deed) : true;
  const save = (draft: Parameters<DeedCalls["saveDraft"]>[1]) => run(() => deeds.saveDraft(propertyId, draft));
  return (
    <section className="panel deed" role="dialog" aria-modal="false" aria-labelledby={TITLE_ID}
      data-testid="deed-panel" data-state={load.state} aria-busy={busy}>
      <header className="panel__head">
        <h2 id={TITLE_ID} ref={title} tabIndex={-1} className="deed__title">Build your shop</h2>
        <span className="panel__tag">{busy ? "saving" : `${STEPS.length} steps`}</span>
      </header>
      {load.state === "loading" && <p className="panel__hint">Loading your deed…</p>}
      {load.state === "error" && (
        <>
          <p className="panel__error" role="alert" data-testid="deed-load-error">{load.message}</p>
          <button type="button" onClick={() => setLoad({ state: "loading" })}>Retry</button>
        </>
      )}
      {deed?.foundingMerchant && (
        <p className="panel__hint" data-testid="founding-merchant-offer">
          Your founding merchant invite covers one storefront. No World subscription is needed.
        </p>
      )}
      {deed?.foundingMerchant && !deed.merchant && (
        <button type="button" disabled={busy} onClick={() => void run(deeds.claimFoundingHouse)}>
          Claim my free storefront
        </button>
      )}
      {deed && needsMembership(deed) && !deed.foundingMerchant && (
        <>
          <p className="panel__hint" data-testid="deed-needs-membership">A merchant membership lets you build a shop on the street.</p>
          <button type="button" onClick={onOpenMembership}>Open Membership</button>
        </>
      )}
      {deed && load.state === "ready" && !needsMembership(deed) && (
        <ol className="deed__steps" aria-label="Shop setup steps">
          {STEPS.map((step, index) => (
            <StepItem key={step} deed={deed} step={step} index={index}>
              {step === "plot" && (
                <PlotStep deed={deed} plots={load.plots} district={district} busy={busy}
                  onHold={(id) => void run(() => deeds.holdPlot(id), true)} onRelease={(id) => void run(() => deeds.releasePlot(id), true)} />
              )}
              {step === "name" && (
                <TextStep key={deed.merchant?.name ?? ""} id="deed-name" label="Shop name" initial={deed.merchant?.name ?? ""} max={60} busy={busy}
                  locked={locked || deed.nameLocked} notice={nameLockNotice(deed)} button="Save name" onSave={(name) => void save({ name })} />
              )}
              {step === "interior" && <InteriorStep deed={deed} busy={busy} locked={locked} onSave={(theme) => void save({ decor: { theme } })} />}
              {step === "welcome" && (
                <TextStep id="deed-welcome" label="Welcome line" initial={deed.profile?.welcome ?? ""} max={280} busy={busy} locked={locked}
                  button="Save welcome" onSave={(welcome) => void save({ welcome })} />
              )}
              {step === "open" && (
                <OpenStep deed={deed} busy={busy} onPassport={onOpenPassport} onMembership={onOpenMembership}
                  onPublish={() => void run(() => deeds.publish(propertyId), true)} onUnpublish={() => void run(() => deeds.unpublish(propertyId), true)} />
              )}
            </StepItem>
          ))}
        </ol>
      )}
      {error && <p className="panel__error" role="alert" data-testid="deed-error">{error}</p>}
      <div className="panel__row">
        <button type="button" className="panel__link" onClick={onClose}>Close</button>
      </div>
    </section>
  );
}
