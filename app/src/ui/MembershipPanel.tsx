import { useEffect, useRef, useState } from "react";
import { useKeepInColumn } from "./useKeepInColumn";
import { api } from "../net/api";
import { call } from "../net/api/http";
import { membershipEndpoints, paidPlans, type Membership, type MembershipPlan, type MembershipPlans } from "../net/api/membership";
import { useEscapeLayer } from "../input/useEscapeLayer";
import {
  canCancel, canPayNext, choosePlan, isCurrentPlan, payNextPeriod, priceLabel, refusalMessage, statusView, unlockBuild, type BuildUnlock,
} from "./membershipModel";
import "./MembershipPanel.css";

const memberships = membershipEndpoints(call);
const TITLE_ID = "membership-title";

type Load = { state: "loading" } | { state: "ready"; plans: MembershipPlans; membership: Membership } | { state: "error"; error: string };

const UNLOCK_TEXT: Readonly<Record<string, string>> = Object.freeze({
  not_merchant: "Building is unlocked. Opening your house also needs a merchant record, which an admin verifies.",
  unverified_merchant: "Building is unlocked. Your house opens once an admin verifies your merchant record.",
  suspended: "Building is unlocked, but your merchant record is suspended.",
});

function unlockText(u: BuildUnlock): string {
  if (u.level !== "build") return `Your access level is ${u.level}.`;
  if (u.house) return "Building is unlocked: your house is reserved.";
  // B2: a new merchant has no house until it holds a plot in the Deed wizard.
  return (u.refusal && UNLOCK_TEXT[u.refusal]) ?? "Building is unlocked. Fill in your Business passport, then choose a plot in Build a shop.";
}

function PlanRow({ plan, current, busy, onChoose }: { plan: MembershipPlan; current: boolean; busy: boolean; onChoose: () => void }) {
  return (
    <li className="membership__plan" data-testid={`membership-plan-${plan.id}`} data-current={current}>
      <div className="membership__plan-text">
        <strong>{plan.name}</strong>
        <span className="membership__price" data-testid={`membership-price-${plan.id}`}>{priceLabel(plan)}</span>
        {plan.trialDays > 0 && <span className="membership__trial">First month free</span>}
      </div>
      {current ? (
        <span className="membership__current">Current</span>
      ) : (
        plan.id !== "free" && (
          <button type="button" onClick={onChoose} disabled={busy} aria-label={`Choose ${plan.name}`}>Choose</button>
        )
      )}
    </li>
  );
}

/**
 * Membership (M3): the server's plans and prices, the caller's status, choose
 * and cancel. In local and test runs a paid checkout settles through the
 * server's demo adapter (a signed webhook); the status shown is always the
 * server's. A labelled dialog: focus moves in on open, Esc closes.
 */
export function MembershipPanel({ onClose }: { onClose: () => void }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unlock, setUnlock] = useState<BuildUnlock | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // The side column scrolls (on a phone, the side sheet) and this opens below other rows: it is kept in view.
  const root = useRef<HTMLElement>(null);
  useKeepInColumn(root);
  useEscapeLayer(true, onClose);

  useEffect(() => title.current?.focus(), []);

  useEffect(() => {
    if (load.state !== "loading") return;
    let live = true;
    Promise.all([memberships.membershipPlans(), memberships.myMembership()])
      .then(([plans, membership]) => live && setLoad({ state: "ready", plans, membership }))
      .catch((e) => live && setLoad({ state: "error", error: refusalMessage(e) }));
    return () => { live = false; };
  }, [load.state]);

  async function run(action: () => Promise<Membership>) {
    if (load.state !== "ready") return;
    setBusy(true);
    setError(null);
    try {
      const membership = await action();
      setLoad({ ...load, membership });
      setUnlock(membership.build ? await unlockBuild({ me: api.me, provision: () => api.provision("merchant") }) : null);
    } catch (e) {
      setError(refusalMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const ready = load.state === "ready" ? load : null;
  const status = ready ? statusView(ready.membership) : null;
  return (
    <section ref={root} className="panel membership" role="dialog" aria-modal="false" aria-labelledby={TITLE_ID}
      data-testid="membership-panel" data-state={load.state}>
      <header className="panel__head">
        <h2 id={TITLE_ID} ref={title} tabIndex={-1} className="membership__title">Membership</h2>
        <span className="panel__tag">{busy ? "working" : "plans"}</span>
      </header>
      {load.state === "loading" && <p className="panel__hint">Loading plans…</p>}
      {load.state === "error" && (
        <>
          <p className="panel__error" role="alert">{load.error}</p>
          <button type="button" onClick={() => setLoad({ state: "loading" })}>Retry</button>
        </>
      )}
      {ready && status && (
        <>
          <div className={`membership__status membership__status--${status.tone}`} data-testid="membership-status"
            data-status={ready.membership.status} data-plan={ready.membership.plan} role="status">
            <span className="membership__status-label">
              {status.label}
              {status.test && <span className="membership__test" title="Demo or test payment: never counted with live payments">Test</span>}
            </span>
            <span className="membership__status-detail" data-testid="membership-detail">{status.detail}</span>
          </div>
          <ul className="membership__plans" aria-label="Plans">
            {ready.plans.plans.map((p) => (
              <PlanRow key={p.id} plan={p} current={isCurrentPlan(ready.membership, p.id)} busy={busy}
                onChoose={() => void run(() => choosePlan(memberships, p))} />
            ))}
          </ul>
          {paidPlans(ready.plans.plans).length === 0 && <p className="panel__hint">No paid plans are offered right now.</p>}
          <div className="panel__row membership__actions">
            {canPayNext(ready.membership) && (
              <button type="button" disabled={busy} onClick={() => void run(() => payNextPeriod(memberships, ready.membership.plan))}>
                Pay next month
              </button>
            )}
            {canCancel(ready.membership) && (
              <button type="button" className="membership__cancel" disabled={busy} onClick={() => void run(memberships.cancelMembership)}>
                Cancel membership
              </button>
            )}
          </div>
          {unlock && <p className="panel__hint membership__unlock" data-testid="membership-unlock" data-level={unlock.level}>{unlockText(unlock)}</p>}
        </>
      )}
      {error && <p className="panel__error" role="alert" data-testid="membership-error">{error}</p>}
      <div className="panel__row">
        <button type="button" className="panel__link" onClick={onClose}>Close</button>
      </div>
    </section>
  );
}
