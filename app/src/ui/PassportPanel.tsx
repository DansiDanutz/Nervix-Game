import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useKeepInColumn } from "./useKeepInColumn";
import { call } from "../net/api/http";
import { passportEndpoints, type OwnerPassport, type PartKind } from "../net/api/passport";
import { draftCatalogueEndpoints } from "../net/api/draftCatalogue";
import { useEscapeLayer } from "../input/useEscapeLayer";
import {
  EDIT_AFTER_APPROVAL_WARNING, STEPS, businessNameError, canRunCheck, draftListing, nameLockedMessage, editNeedsConfirm, loadErrorView, offerPriceLabel, offerReasonText, overallView, refusalMessage,
  stepView, type LoadErrorView,
} from "./passportModel";
import { WebsiteProof } from "./WebsiteProof";
import "./PassportPanel.css";

const passports = passportEndpoints(call);
const drafts = draftCatalogueEndpoints(call);
const TITLE_ID = "passport-title";

type Load = { state: "loading" } | { state: "ready"; owner: OwnerPassport } | { state: "error"; error: LoadErrorView };
type Action = (merchantId: string) => Promise<OwnerPassport>;

/** Asked before a part edit that would revoke an approved passport. */
function ConfirmEdit({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="passport__confirm" role="alert" data-testid="passport-confirm">
      <p>{EDIT_AFTER_APPROVAL_WARNING}</p>
      <div className="panel__row">
        <button type="button" onClick={onConfirm}>Change it</button>
        <button type="button" className="panel__link" onClick={onCancel} autoFocus>Keep my approval</button>
      </div>
    </div>
  );
}

const STEP_TITLES: Readonly<Record<PartKind, string>> = Object.freeze({
  nervixpay: "Connect your NervixPay account",
  website: "Prove your website",
  offer: "Choose your first offer",
});

const STATE_WORDS = Object.freeze({ done: "Done", failed: "Failed", todo: "To do" });

function Step({ owner, kind, index, children }: { owner: OwnerPassport; kind: PartKind; index: number; children: ReactNode }) {
  const view = stepView(owner, kind);
  return (
    <li className="passport__step" data-testid={`passport-step-${kind}`} data-state={view.state}>
      <div className="passport__step-head">
        <h3 className="passport__step-title">{index + 1}. {STEP_TITLES[kind]}</h3>
        <span className={`passport__badge passport__badge--${view.state}`}>{STATE_WORDS[view.state]}</span>
      </div>
      <p className="passport__step-detail" data-testid={`passport-detail-${kind}`}>{view.detail}</p>
      {children}
    </li>
  );
}

function NervixpayForm({ owner, busy, onSubmit }: { owner: OwnerPassport; busy: boolean; onSubmit: (id: string) => void }) {
  const [id, setId] = useState(owner.passport.nervixpayMerchantId ?? "");
  const submit = (e: FormEvent) => { e.preventDefault(); onSubmit(id.trim()); };
  return (
    <form className="passport__form" onSubmit={submit}>
      <label htmlFor="passport-nervixpay">NervixPay merchant id</label>
      <div className="panel__row">
        <input id="passport-nervixpay" value={id} onChange={(e) => setId(e.target.value)} autoComplete="off" spellCheck={false} maxLength={64} required />
        <button type="submit" disabled={busy || id.trim() === ""}>Connect</button>
      </div>
    </form>
  );
}

function WebsiteForm({ owner, busy, onStart, onCheck }: { owner: OwnerPassport; busy: boolean; onStart: (origin: string) => void; onCheck: () => void }) {
  const p = owner.passport;
  const [origin, setOrigin] = useState(p.websiteOrigin ?? "https://");
  const submit = (e: FormEvent) => { e.preventDefault(); onStart(origin.trim()); };
  return (
    <>
      <form className="passport__form" onSubmit={submit}>
        <label htmlFor="passport-origin">Website</label>
        <div className="panel__row">
          <input id="passport-origin" type="url" inputMode="url" value={origin} onChange={(e) => setOrigin(e.target.value)} autoComplete="url" spellCheck={false} required />
          <button type="submit" disabled={busy}>Start website proof</button>
        </div>
      </form>
      {p.instructions && p.websiteToken && <WebsiteProof token={p.websiteToken} instructions={p.instructions} />}
      <div className="panel__row">
        <button type="button" onClick={onCheck} disabled={busy || !canRunCheck(p)}>Check</button>
      </div>
    </>
  );
}

/**
 * B4: the business name the shop opens under, asked first and prefilled with the server's
 * current name. Approval locks it (the server refuses a change with name_locked).
 */
function BusinessNameForm({ owner, busy, onSave, onInvalid }: {
  owner: OwnerPassport; busy: boolean; onSave: (name: string) => void; onInvalid: (message: string) => void;
}) {
  const [name, setName] = useState(owner.businessName ?? "");
  const locked = owner.passport.status === "approved";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const problem = businessNameError(name);
    if (problem) onInvalid(problem);
    else onSave(name.trim().replace(/\s+/g, " "));
  };
  return (
    <form className="passport__form passport__name" onSubmit={submit} data-testid="passport-business-name" data-locked={locked}>
      <label htmlFor="passport-business-name">Business name</label>
      <div className="panel__row">
        <input id="passport-business-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="organization"
          disabled={locked} required />
        <button type="submit" disabled={busy || locked || name.trim() === "" || name.trim() === owner.businessName}>Save name</button>
      </div>
      <p className="panel__hint" data-testid="passport-business-name-hint">
        {locked && owner.businessName ? nameLockedMessage(owner.businessName) : "Your shop opens under this name. The admin approves it with your passport, which locks it."}
      </p>
    </form>
  );
}

/** B1: a first (draft) listing, made before approval; it stays hidden until the shop opens. */
function DraftListingForm({ busy, onAdd, onInvalid }: {
  busy: boolean; onAdd: (listing: NonNullable<ReturnType<typeof draftListing>["listing"]>) => void; onInvalid: (message: string) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("EUR");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const made = draftListing({ name, description, price, currency });
    if (made.listing) onAdd(made.listing);
    else onInvalid(made.error ?? "Check the listing.");
  };
  return (
    <form className="passport__form passport__draft" onSubmit={submit} data-testid="passport-draft-listing" aria-label="Add a listing">
      <p className="panel__hint">Add a listing for your first offer. It stays a draft, hidden from visitors, until your shop opens.</p>
      <label htmlFor="passport-listing-name">Listing name</label>
      <input id="passport-listing-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" required />
      <label htmlFor="passport-listing-description">Description</label>
      <input id="passport-listing-description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} autoComplete="off" required />
      <div className="panel__row">
        <label htmlFor="passport-listing-price">Price</label>
        <input id="passport-listing-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="24.00" autoComplete="off" required />
        <label htmlFor="passport-listing-currency">Currency</label>
        <input id="passport-listing-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} maxLength={3} size={4} autoComplete="off" required />
      </div>
      <div className="panel__row"><button type="submit" disabled={busy}>Add listing</button></div>
    </form>
  );
}

function OfferForm({ owner, busy, onChoose, onAddListing, onInvalid }: {
  owner: OwnerPassport; busy: boolean; onChoose: (listingId: string) => void;
  onAddListing: (listing: NonNullable<ReturnType<typeof draftListing>["listing"]>) => void; onInvalid: (message: string) => void;
}) {
  const [chosen, setChosen] = useState(owner.passport.offerListingId ?? "");
  const [adding, setAdding] = useState(false);
  const draft = <DraftListingForm busy={busy} onAdd={(l) => { setAdding(false); onAddListing(l); }} onInvalid={onInvalid} />;
  if (owner.offers.length === 0) return draft;
  const submit = (e: FormEvent) => { e.preventDefault(); if (chosen) onChoose(chosen); };
  return (
    <>
    <form className="passport__form" onSubmit={submit}>
      <fieldset className="passport__offers">
        <legend>Your listings</legend>
        {owner.offers.map((o) => (
          <label key={o.id} className="passport__offer" data-eligible={o.eligible}>
            <input type="radio" name="passport-offer" value={o.id} checked={chosen === o.id} disabled={!o.eligible}
              onChange={() => setChosen(o.id)} />
            <span>{o.name} · {offerPriceLabel(o)}</span>
            {!o.eligible && <em className="passport__offer-reason">{offerReasonText(o.reason)}</em>}
          </label>
        ))}
      </fieldset>
      <div className="panel__row">
        <button type="submit" disabled={busy || chosen === "" || chosen === owner.passport.offerListingId}>Use this offer</button>
      </div>
    </form>
    {adding ? draft : <button type="button" className="panel__link" onClick={() => setAdding(true)}>Add another listing</button>}
    </>
  );
}

/**
 * Business Passport (M14-lite): the owner's three-step checklist. Each step
 * shows the server's status; the server checks every part (the account
 * lookup, the website proof, the offer) and decides the overall status. A
 * labelled dialog: focus moves in on open, Esc closes.
 */
export function PassportPanel({ userId, onClose, onOpenMembership }: { userId: string; onClose: () => void; onOpenMembership: () => void }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // The side column scrolls (on a phone, the side sheet) and this opens below other rows: it is kept in view.
  const root = useRef<HTMLElement>(null);
  useKeepInColumn(root);
  useEscapeLayer(true, onClose);

  useEffect(() => title.current?.focus(), []);

  useEffect(() => {
    if (load.state !== "loading") return;
    let live = true;
    passports.myPassport()
      .then((owner) => live && setLoad({ state: "ready", owner }))
      .catch((e) => live && setLoad({ state: "error", error: loadErrorView(e) }));
    return () => { live = false; };
  }, [load.state]);

  /** A part edit: an approved passport asks first, since the server revokes it for a new decision. */
  function edit(action: Action) {
    if (load.state === "ready" && editNeedsConfirm(load.owner.passport)) setPending(() => action);
    else void run(action);
  }

  async function run(action: Action) {
    if (load.state !== "ready") return;
    setBusy(true);
    setError(null);
    try {
      setLoad({ state: "ready", owner: await action(load.owner.merchantId) });
    } catch (e) {
      setError(refusalMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const owner = load.state === "ready" ? load.owner : null;
  const overall = owner ? overallView(owner.passport) : null;
  return (
    <section ref={root} className="panel passport" role="dialog" aria-modal="false" aria-labelledby={TITLE_ID}
      data-testid="passport-panel" data-state={load.state} aria-busy={busy}>
      <header className="panel__head">
        <h2 id={TITLE_ID} ref={title} tabIndex={-1} className="passport__title">Business passport</h2>
        <span className="panel__tag">{busy ? "checking" : "3 steps"}</span>
      </header>
      {load.state === "loading" && <p className="panel__hint">Loading your passport…</p>}
      {load.state === "error" && (
        <>
          <p className="panel__error" role="alert" data-testid="passport-load-error">{load.error.message}</p>
          {load.error.retry && <button type="button" onClick={() => setLoad({ state: "loading" })}>Retry</button>}
          {load.error.membership && <button type="button" onClick={onOpenMembership}>Open Membership</button>}
        </>
      )}
      {owner && overall && (
        <>
          <div className={`passport__status passport__status--${overall.tone}`} role="status" data-testid="passport-status"
            data-status={owner.passport.status}>
            <span className="passport__status-label">{overall.label}</span>
            <span className="passport__status-detail" data-testid="passport-status-detail">{overall.detail}</span>
          </div>
          {pending && (
            <ConfirmEdit onCancel={() => setPending(null)} onConfirm={() => { setPending(null); void run(pending); }} />
          )}
          <BusinessNameForm key={owner.businessName ?? ""} owner={owner} busy={busy} onInvalid={setError}
            onSave={(name) => void run((m) => passports.setBusinessName(m, name))} />
          <ol className="passport__steps" aria-label="Passport steps">
            {STEPS.map((kind, index) => (
              <Step key={kind} owner={owner} kind={kind} index={index}>
                {kind === "nervixpay" && (
                  <NervixpayForm owner={owner} busy={busy} onSubmit={(id) => edit((m) => passports.setNervixpay(m, id))} />
                )}
                {kind === "website" && (
                  <WebsiteForm owner={owner} busy={busy} onStart={(origin) => edit((m) => passports.startWebsite(m, origin))}
                    onCheck={() => void run(passports.checkPassport)} />
                )}
                {kind === "offer" && (
                  <OfferForm owner={owner} busy={busy} onChoose={(id) => edit((m) => passports.chooseOffer(m, id))} onInvalid={setError}
                    onAddListing={(listing) => void run(async () => {
                      await drafts.addDraftListing(userId, owner.businessName ?? "My shop", listing);
                      return passports.myPassport();
                    })} />
                )}
              </Step>
            ))}
          </ol>
        </>
      )}
      {error && <p className="panel__error" role="alert" data-testid="passport-error">{error}</p>}
      <div className="panel__row">
        <button type="button" className="panel__link" onClick={onClose}>Close</button>
      </div>
    </section>
  );
}
