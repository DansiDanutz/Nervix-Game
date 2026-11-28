/**
 * M3 (T6): the webhook dispatcher against a fake store. The rows of the 4.1
 * table that are decided before the membership transaction (signature,
 * configuration, payload, event type, link resolution, transient errors) and
 * the status codes it answers with. The transaction rows run on Postgres in
 * memberships.integration.test.mjs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { createPaymentsWebhook, webhookSecretFor, signEvent, normalizeEvent } from "../src/payments-webhook.mjs";
import { statusAndBody } from "../src/routes/http.mjs";
import { signatureHeader, SIGNATURE_HEADER } from "../src/nervixpay-signature.mjs";

const SECRET = randomBytes(32).toString("hex");
const NOW_MS = 1_800_000_000_000;
const LINK = Object.freeze({ paymentLinkId: "lnk_1", subjectKind: "membership", subjectId: "mo_1", expectedMinor: 799, currency: "USDC", network: "polygon", isTest: true });
const PAID = Object.freeze({ event: "payment.paid", orderId: "np_1", paymentLinkId: "lnk_1", network: "polygon", currencyToken: "USDC", amountReceivedBaseUnits: "7990000", transactionId: "tx1", test: true });

function fakeStore({ links = { lnk_1: LINK }, fail = null } = {}) {
  const audits = [];
  const applied = [];
  return {
    audits,
    applied,
    async auditPaymentEvent(action, subject, detail) { audits.push({ action, subject, detail }); },
    async getPaymentLink(id) {
      if (fail) throw fail;
      return links[id] ?? null;
    },
    async applyMembershipEvent(args) {
      applied.push(args);
      return { status: 200, body: { ok: true, decision: args.decide({ id: "mo_1", state: "pending" }) } };
    },
  };
}

const quiet = () => {};
const make = (store, extra = {}) => createPaymentsWebhook({ store, secret: SECRET, planFor: () => null, now: () => NOW_MS, log: quiet, ...extra });
const signed = (payload, t = NOW_MS / 1000) => signEvent(payload, SECRET, t);
async function deliver(hook, { raw, headers }) {
  const [status, body] = statusAndBody(await hook.handle(raw, headers));
  return { status, body };
}

test("no secret configured: 503 and nothing is read", async () => {
  const store = fakeStore();
  const hook = createPaymentsWebhook({ store, secret: null, planFor: () => null, log: quiet });
  assert.deepEqual(await deliver(hook, signed(PAID)), { status: 503, body: { error: "not_configured" } });
  assert.equal(store.audits.length + store.applied.length, 0);
});

test("missing, malformed, stale or wrong signature: 401 with the code, no audit row and no apply", async () => {
  const store = fakeStore();
  const hook = make(store);
  const { raw } = signed(PAID);
  const cases = [
    [{}, "missing_signature"],
    [{ [SIGNATURE_HEADER]: "garbage" }, "malformed_signature"],
    [{ [SIGNATURE_HEADER]: signatureHeader(raw, SECRET, NOW_MS / 1000 - 301) }, "stale_signature"],
    [{ [SIGNATURE_HEADER]: signatureHeader(raw, "not-the-secret", NOW_MS / 1000) }, "invalid_signature"],
  ];
  for (const [headers, code] of cases) assert.deepEqual(await deliver(hook, { raw, headers }), { status: 401, body: { error: code } }, code);
  // The body changed after signing.
  const tampered = { raw: Buffer.from(raw.toString().replace("7990000", "1")), headers: signed(PAID).headers };
  assert.equal((await deliver(hook, tampered)).status, 401);
  assert.equal(store.audits.length + store.applied.length, 0);
});

test("signed but not JSON, or without an event or order id: 400, audited", async () => {
  const store = fakeStore();
  const hook = make(store);
  const notJson = Buffer.from("{nope");
  assert.equal((await deliver(hook, { raw: notJson, headers: { [SIGNATURE_HEADER]: signatureHeader(notJson, SECRET, NOW_MS / 1000) } })).status, 400);
  assert.equal((await deliver(hook, signed({ event: "payment.paid" }))).status, 400);
  assert.deepEqual(store.audits.map((a) => a.action), ["webhook.invalid_payload", "webhook.invalid_payload"]);
});

test("signed, unknown event type: audited, 200 ignored", async () => {
  const store = fakeStore();
  const r = await deliver(make(store), signed({ ...PAID, event: "payment.teleported" }));
  assert.deepEqual(r, { status: 200, body: { ignored: true } });
  assert.equal(store.audits[0].action, "webhook.ignored");
  assert.equal(store.applied.length, 0);
});

test("a link the server never created: 422 unknown_link, audited with event id and code only", async () => {
  const store = fakeStore();
  const r = await deliver(make(store), signed({ ...PAID, paymentLinkId: "lnk_forged" }));
  assert.deepEqual(r, { status: 422, body: { error: "unknown_link" } });
  assert.deepEqual(store.audits[0].detail, { eventId: "nervixpay:payment.paid:np_1:tx1", code: "unknown_link" });
});

test("a link for another subject kind is 422 until that kind is wired", async () => {
  const store = fakeStore({ links: { lnk_1: { ...LINK, subjectKind: "campaign" } } });
  assert.deepEqual(await deliver(make(store), signed(PAID)), { status: 422, body: { error: "unsupported_subject" } });
});

test("in live mode an unknown link for a paid event falls back to the goods path; its rejection is 422", async () => {
  const calls = [];
  const goods = async (body) => (calls.push(body.raw.length), calls.length === 1 ? { ok: true, order: "ord_1" } : { error: "unknown_order" });
  const hook = make(fakeStore({ links: {} }), { goods });
  assert.equal((await deliver(hook, signed(PAID))).status, 200);
  assert.deepEqual(await deliver(hook, signed(PAID)), { status: 422, body: { error: "unknown_order" } });
  assert.equal(calls.length, 2);
});

test("a membership link runs the transaction with the decided action", async () => {
  const store = fakeStore();
  const r = await deliver(make(store), signed(PAID));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.decision, { action: "grant", status: 200 });
  assert.equal(store.applied[0].event.eventId, "nervixpay:payment.paid:np_1:tx1");
  assert.equal(store.applied[0].event.amountMinor, 799);
});

test("a database or other transient error is 503, so NervixPay retries", async () => {
  const r = await deliver(make(fakeStore({ fail: new Error("connection reset") })), signed(PAID));
  assert.deepEqual(r, { status: 503, body: { error: "unavailable" } });
});

test("stored payloads keep no customer email or reference", () => {
  const raw = Buffer.from("x");
  const event = normalizeEvent({ ...PAID, customerEmail: "a@b.example", customerReference: "usr_1", originSite: "x.example" }, { rawBody: raw, signatureT: 1 });
  assert.doesNotMatch(JSON.stringify(event.payload), /a@b\.example|usr_1|x\.example/);
  assert.equal(normalizeEvent({ ...PAID, test: "yes" }, { rawBody: raw, signatureT: 1 }).isTest, false, "only a literal true marks a test");
});

test("the secret per mode: live env secret, none in the public demo, a random local one for demo runs", () => {
  const live = { NERVIXPAY_MODE: "live", NERVIX_WORLD_SLICE: "0", NERVIXPAY_AGENT_TOKEN: "t", NERVIXPAY_BASE_URL: "https://pay.example", NERVIXPAY_WEBHOOK_SECRET: SECRET };
  assert.deepEqual(webhookSecretFor(live), { secret: SECRET, demo: false });
  assert.deepEqual(webhookSecretFor({ ...live, NERVIXPAY_WEBHOOK_SECRET: "" }), { secret: null, demo: false });
  assert.deepEqual(webhookSecretFor({ NERVIX_WORLD_PUBLIC_DEMO: "1" }, { publicDemo: true }), { secret: null, demo: false });
  assert.deepEqual(webhookSecretFor({ NODE_ENV: "test", NERVIXPAY_WEBHOOK_SECRET: SECRET }), { secret: SECRET, demo: true });
  const a = webhookSecretFor({});
  const b = webhookSecretFor({});
  assert.equal(a.demo, true);
  assert.match(a.secret, /^[0-9a-f]{64}$/);
  assert.notEqual(a.secret, b.secret, "a fresh secret per process, never in env or git");
  assert.equal(webhookSecretFor({ NODE_ENV: "production", NERVIXPAY_WEBHOOK_SECRET: SECRET }).secret === SECRET, false, "outside a test run the env secret never signs demo events");
  // A server with an email provider hands out no demo payments, so there is no demo secret.
  assert.deepEqual(webhookSecretFor({ RESEND_API_KEY: "k" }), { secret: null, demo: false });
});
