import { useEffect, useRef, useState } from "react";
import { call } from "../net/api/http";
import { passportEndpoints, type Passport, type QueuedPassport } from "../net/api/passport";
import { useEscapeLayer } from "../input/useEscapeLayer";
import { isStaleReview, offerPriceLabel, refusalMessage, rejectReasonError } from "./passportModel";
import "./PassportPanel.css";

const passports = passportEndpoints(call);
const TITLE_ID = "passport-queue-title";

type Load = { state: "loading" } | { state: "ready"; queue: readonly QueuedPassport[] } | { state: "error"; error: string };

const METHOD_WORDS = Object.freeze({ dns_txt: "DNS TXT", meta_tag: "meta tag" });

function QueueRow({ p, busy, onApprove, onReject }: {
  p: QueuedPassport; busy: boolean; onApprove: () => void; onReject: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const inputId = `passport-reason-${p.merchantId}`;
  function reject() {
    const problem = rejectReasonError(reason);
    setHint(problem);
    if (!problem) onReject(reason.trim());
  }
  return (
    <li className="passport__queue-row" data-testid={`passport-queue-${p.merchantId}`}>
      <strong>{p.merchantName}</strong> <span className="panel__hint">{p.merchantId}</span>
      <dl className="passport__facts">
        <dt>NervixPay</dt>
        <dd>
          {p.nervixpayMerchantId}
          {p.nervixpayClaims > 0 && <em className="passport__warn"> · named by {p.nervixpayClaims} other passport{p.nervixpayClaims === 1 ? "" : "s"}</em>}
        </dd>
        <dt>Website</dt>
        <dd>
          {p.websiteOrigin && <a href={p.websiteOrigin} target="_blank" rel="noopener noreferrer">{p.websiteOrigin}</a>}
          {" "}{p.websiteMethod && `(${METHOD_WORDS[p.websiteMethod]})`}
        </dd>
        <dt>Offer</dt>
        <dd data-testid={`passport-queue-offer-${p.merchantId}`}>
          {p.offer ? `${p.offer.name} · ${offerPriceLabel(p.offer)}${p.offer.eligible ? "" : " · no longer qualifies"}` : `${p.offerListingId} (listing gone)`}
          {p.offer?.description && <span className="passport__offer-desc">{p.offer.description}</span>}
        </dd>
        <dt>Checked</dt><dd>{p.lastCheckedAt ? new Date(p.lastCheckedAt).toUTCString() : "never"}</dd>
      </dl>
      <div className="panel__row">
        <button type="button" disabled={busy} onClick={onApprove} aria-label={`Approve ${p.merchantId}`}>Approve</button>
      </div>
      <label htmlFor={inputId}>Reason for rejecting {p.merchantId}</label>
      <div className="panel__row">
        <input id={inputId} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} aria-invalid={hint !== null} />
        <button type="button" className="passport__reject" disabled={busy} onClick={reject} aria-label={`Reject ${p.merchantId}`}>Reject</button>
      </div>
      {hint && <p className="panel__error" role="alert">{hint}</p>}
    </li>
  );
}

/**
 * Admin queue for Business Passports (M14-lite): the server's ready list,
 * approve, or reject with a reason. Only the server decides who is an admin;
 * the menu button is merely hidden from everyone else.
 */
export function PassportQueue({ onClose }: { onClose: () => void }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEscapeLayer(true, onClose);

  useEffect(() => title.current?.focus(), []);

  useEffect(() => {
    if (load.state !== "loading") return;
    let live = true;
    passports.adminQueue()
      .then((r) => live && setLoad({ state: "ready", queue: r.passports }))
      .catch((e) => live && setLoad({ state: "error", error: refusalMessage(e) }));
    return () => { live = false; };
  }, [load.state]);

  async function decide(action: () => Promise<Passport>, verb: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const decided = await action();
      setNotice(`${decided.merchantId}: ${verb}.`);
      setLoad({ state: "loading" });
    } catch (e) {
      setError(refusalMessage(e));
      if (isStaleReview(e)) setLoad({ state: "loading" }); // show what the passport is now
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel passport" role="dialog" aria-modal="false" aria-labelledby={TITLE_ID}
      data-testid="passport-queue" data-state={load.state}>
      <header className="panel__head">
        <h2 id={TITLE_ID} ref={title} tabIndex={-1} className="passport__title">Passport queue</h2>
        <span className="panel__tag">{load.state === "ready" ? `${load.queue.length} ready` : "admin"}</span>
      </header>
      {load.state === "loading" && <p className="panel__hint">Loading the queue…</p>}
      {load.state === "error" && <p className="panel__error" role="alert">{load.error}</p>}
      {load.state === "ready" && load.queue.length === 0 && <p className="panel__hint">No passport is waiting for a decision.</p>}
      {load.state === "ready" && load.queue.length > 0 && (
        <ul className="passport__queue" aria-label="Ready passports">
          {load.queue.map((p) => (
            <QueueRow key={p.merchantId} p={p} busy={busy}
              onApprove={() => void decide(() => passports.approve(p.merchantId, p.version), "approved")}
              onReject={(reason) => void decide(() => passports.reject(p.merchantId, reason, p.version), "rejected")} />
          ))}
        </ul>
      )}
      <p className="panel__hint" role="status" data-testid="passport-queue-notice">{notice}</p>
      {error && <p className="panel__error" role="alert" data-testid="passport-queue-error">{error}</p>}
      <div className="panel__row">
        <button type="button" className="panel__link" onClick={onClose}>Close</button>
      </div>
    </section>
  );
}
