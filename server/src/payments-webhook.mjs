/**
 * The single NervixPay webhook dispatcher (M3, plan section 4.1).
 *
 * 1. No secret for this mode: 503 (nothing read).
 * 2. HMAC-SHA256 over the raw bytes with a 300 s window (nervixpay-signature.mjs):
 *    401 on a missing, malformed, stale or wrong signature. These are logged,
 *    not audited: an unsigned request must not be able to write rows.
 * 3. Signed but not JSON or without an order id: 400, audited.
 * 4. Signed, unknown event type: audited, 200 {ignored:true}.
 * 5. Resolve only through `world_payment_links`; a membership link runs the
 *    4.1 table in one transaction (store/memberships.mjs). An unknown link is
 *    422, except that in live mode a paid event for a goods order falls back
 *    to the pre-M3 goods path (`goods`), whose links live in the external
 *    registry, until goods and campaign links are registered here too.
 * 6. Any other error: 503, so NervixPay retries.
 *
 * The secret: live mode uses NERVIXPAY_WEBHOOK_SECRET. A local demo or test
 * run (demoPaymentsAllowed, never the public demo) uses a random per-process
 * secret, or in a test run the NERVIXPAY_WEBHOOK_SECRET the test generated;
 * the dev-only demo adapter signs with that same secret, so a demo payment
 * passes exactly this verification. Demo orders are is_test, so their rows
 * are source='demo' and are ignored whenever NERVIXPAY_MODE=live.
 */

import { createHash, randomBytes } from "node:crypto";
import { verifySignature, signatureHeader, SIGNATURE_HEADER } from "./nervixpay-signature.mjs";
import { decideMembershipEvent, paidAmountMinor, KNOWN_EVENTS, PAID } from "./membership.mjs";
import { livePaymentsAllowed } from "./payments-config.mjs";
import { demoPaymentsAllowed } from "./startup-guard.mjs";
import { httpResponse } from "./routes/http.mjs";

const DEMO_SECRET_BYTES = 32;
const respond = (status, body) => httpResponse(status, Object.freeze(body));

/**
 * { secret, demo } for this environment: demo is true when the secret is the
 * local one the demo adapter may sign with. secret is null when none applies.
 */
export function webhookSecretFor(env = process.env, { publicDemo = false } = {}) {
  if (livePaymentsAllowed(env)) return Object.freeze({ secret: env.NERVIXPAY_WEBHOOK_SECRET || null, demo: false });
  if (publicDemo || !demoPaymentsAllowed(env)) return Object.freeze({ secret: null, demo: false });
  if (env.NODE_ENV === "test" && env.NERVIXPAY_WEBHOOK_SECRET) return Object.freeze({ secret: env.NERVIXPAY_WEBHOOK_SECRET, demo: true });
  return Object.freeze({ secret: randomBytes(DEMO_SECRET_BYTES).toString("hex"), demo: true });
}

/** Signs a demo payload the same way NervixPay signs a delivery: { raw, headers }. */
export function signEvent(payload, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  const raw = Buffer.from(JSON.stringify(payload), "utf8");
  return { raw, headers: { [SIGNATURE_HEADER]: signatureHeader(raw, secret, nowSeconds), "content-type": "application/json" } };
}

const text = (value) => (typeof value === "string" && value.length > 0 && value.length <= 200 ? value : null);

/**
 * The fields the dispatcher uses. The event id is one per (event, NervixPay
 * order, transaction): NervixPay's retries of one delivery reuse it, and its
 * docs ask for idempotency by order id. Only these fields are stored (no
 * customer email or reference).
 */
export function normalizeEvent(payload, { rawBody, signatureT }) {
  const type = text(payload?.event);
  const orderId = text(payload?.orderId);
  if (!type || !orderId) return null;
  const transactionId = text(payload.transactionId) ?? "";
  const kept = {
    event: type, orderId, paymentLinkId: text(payload.paymentLinkId), transactionId: transactionId || null,
    network: text(payload.network), currencyToken: text(payload.currencyToken), amountMinor: paidAmountMinor(payload),
    paidAt: text(payload.paidAt), test: payload.test === true,
  };
  return Object.freeze({
    eventId: `nervixpay:${type}:${orderId}:${transactionId}`,
    type,
    paymentLinkId: kept.paymentLinkId,
    // The paid transaction, or for a refund the transaction it refunds (assumed shape: confirm in the test-mode round trip).
    transactionId: kept.transactionId,
    amountMinor: kept.amountMinor,
    currency: kept.currencyToken,
    network: kept.network,
    // A delivery from NervixPay is always live; only the local demo signer marks an event as a test.
    isTest: kept.test,
    payload: Object.freeze(kept),
    payloadHash: createHash("sha256").update(rawBody).digest("hex"),
    signatureT,
  });
}

function parse(rawBody) {
  try {
    return JSON.parse(rawBody.toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * The handler: (raw, headers) => httpResponse. `store` is a PostgresStore (or
 * null: 503), `planFor(id)` the server-config plan, `goods` the live goods
 * fallback or null.
 */
export function createPaymentsWebhook({ store, secret, planFor, goods = null, now = Date.now, log = console.error }) {
  async function rejectSigned(status, code, subject, eventId = null) {
    await store.auditPaymentEvent(`webhook.${code}`, subject, { eventId, code });
    return respond(status, { error: code });
  }

  async function dispatch(rawBody, headers) {
    const verdict = verifySignature(rawBody, headers?.[SIGNATURE_HEADER], secret, { nowSeconds: now() / 1000 });
    if (!verdict.ok) {
      log(`[webhook] rejected: ${verdict.code}`);
      return respond(401, { error: verdict.code });
    }
    const event = normalizeEvent(parse(rawBody), { rawBody, signatureT: verdict.t });
    if (!event) return rejectSigned(400, "invalid_payload", "nervixpay");
    if (!KNOWN_EVENTS.includes(event.type)) {
      await store.auditPaymentEvent("webhook.ignored", "nervixpay", { eventId: event.eventId, code: "unknown_event" });
      return respond(200, { ignored: true });
    }
    const link = await store.getPaymentLink(event.paymentLinkId);
    if (!link) {
      if (goods && event.type === PAID) return goodsResponse(await goods({ raw: rawBody, headers }));
      return rejectSigned(422, "unknown_link", "nervixpay", event.eventId);
    }
    if (link.subjectKind !== "membership") return rejectSigned(422, "unsupported_subject", link.paymentLinkId, event.eventId);
    const { status, body } = await store.applyMembershipEvent({
      event, link, planFor, now: now(), decide: (order) => decideMembershipEvent({ order, link, event }),
    });
    return respond(status, body);
  }

  return Object.freeze({
    async handle(rawBody, headers) {
      if (!secret) return respond(503, { error: "not_configured" });
      if (!store) return respond(503, { error: "requires_database" });
      try {
        return await dispatch(rawBody, headers);
      } catch (error) {
        log(`[webhook] failed: ${error?.message ?? error}`);
        return respond(503, { error: "unavailable" });
      }
    },
  });
}

/** The pre-M3 goods path answers bodies; a rejection becomes 422 so NervixPay sees it. */
function goodsResponse(result) {
  return respond(result?.ok ? 200 : 422, result ?? { error: "invalid_payload" });
}
