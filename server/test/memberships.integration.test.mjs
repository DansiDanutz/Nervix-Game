/**
 * M3 memberships over HTTP, on a throwaway Postgres database and the real
 * API (NODE_ENV=test, demo adapter). The webhook secret is generated here, for
 * this run only, and handed to the server as its test secret.
 *
 * Covers: plans and server prices; checkout authority and one pending order
 * per buyer; the demo adapter through the signed webhook path; one test per
 * row of the plan's 4.1 table; Both grants two entitlements; renewals chain,
 * also under concurrency; one trial per kind; cancel at period end; demo rows
 * ignored with NERVIXPAY_MODE=live (T8); goods routes never reach a
 * membership order (C1).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import pg from "pg";

import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";
import { pickTestPort } from "./helpers/ports.mjs";
import { startServer } from "./helpers/server.mjs";
import { signEvent } from "../src/payments-webhook.mjs";
import { signatureHeader, SIGNATURE_HEADER } from "../src/nervixpay-signature.mjs";

const PORT_SLOT = 24;
const LIVE_MODE_SLOT = 25;
const available = pgAvailable();
const SECRET = randomBytes(32).toString("hex");
const DAY_MS = 86_400_000;

let db;
let pool;
let server;
let liveModeServer;

const sql = async (text, values) => (await pool.query(text, values)).rows;
const sessionOf = (key) => `sess_m3_${key}`;

/** A user with a session: verified and profile-completed unless told otherwise. */
async function newUser(key, { verified = true, profile = true } = {}) {
  const id = `usr_m3_${key}`;
  await pool.query(`INSERT INTO users (id, email, display_name, role, email_verified, profile_completed) VALUES ($1, $2, $1, 'player', $3, $4)`,
    [id, `${id}@fixture.nervix.invalid`, verified, profile]);
  await pool.query("INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '1 day')", [sessionOf(key), id]);
  return id;
}

async function call(method, path, who, body, { base = server.base, headers = {} } = {}) {
  const h = { "content-type": "application/json", ...headers };
  if (who) h.authorization = `Bearer ${sessionOf(who)}`;
  const res = await fetch(`${base}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

/** Delivers a payload signed with `secret` at `t`, as NervixPay would. */
async function deliver(payload, { secret = SECRET, t = Math.floor(Date.now() / 1000), headers } = {}) {
  const signed = signEvent(payload, secret, t);
  const res = await fetch(`${server.base}/webhooks/nervixpay`, { method: "POST", headers: headers ?? signed.headers, body: signed.raw });
  return { status: res.status, body: await res.json() };
}

async function checkout(who, plan) {
  const r = await call("POST", "/memberships/checkout", who, { plan });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { order: r.body.order, linkId: r.body.checkout.paymentLinkId };
}

/** A NervixPay-shaped paid event for an order's link. */
const paidEvent = ({ order, linkId }, extra = {}) => ({
  event: "payment.paid", orderId: `np_${order.id}`, paymentLinkId: linkId, network: "polygon", currencyToken: "USDC",
  amountReceivedBaseUnits: String(order.priceMinor * 10_000), transactionId: "tx1", paidAt: new Date().toISOString(), test: true, ...extra,
});
const windowsOf = (userId) => sql(
  "SELECT kind, starts_at, ends_at, revoked_at, source, is_test, membership_order_id FROM entitlements WHERE user_id = $1 ORDER BY kind, starts_at", [userId]);
const orderState = async (id) => (await sql("SELECT state FROM membership_orders WHERE id = $1", [id]))[0]?.state;
const eventCount = async (prefix) => (await sql("SELECT count(*)::int AS n FROM payment_events WHERE event_id LIKE $1", [`${prefix}%`]))[0].n;
/** True when the event is audited to the admin refund queue (money kept with no entitlement). */
const refundQueued = async (eventId) => (await sql("SELECT count(*)::int AS n FROM audit_events WHERE detail->>'eventId' = $1 AND (detail->>'refundQueue')::boolean", [eventId]))[0].n === 1;
const auditCount = async (action) => (await sql("SELECT count(*)::int AS n FROM audit_events WHERE action = $1", [action]))[0].n;

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_m3" });
  pool = new pg.Pool({ connectionString: db.url });
  server = await startServer({ port: await pickTestPort(PORT_SLOT), env: { DATABASE_URL: db.url, NERVIXPAY_WEBHOOK_SECRET: SECRET } });
  liveModeServer = await startServer({ port: await pickTestPort(LIVE_MODE_SLOT), env: { DATABASE_URL: db.url, NERVIXPAY_MODE: "live" } });
});

test.after(async () => {
  server?.stop();
  liveModeServer?.stop();
  await pool?.end();
  db?.drop();
});

const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);

// ---------- plans and checkout ----------

it("GET /memberships/plans is public and carries the server prices", async () => {
  const r = await call("GET", "/memberships/plans", null);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.plans.map((p) => [p.id, p.priceMinor, p.currency]), [["free", 0, "USDC"], ["creator", 299, "USDC"], ["merchant", 799, "USDC"], ["both", 999, "USDC"]]);
  assert.equal(r.body.graceDays, 14);
});

it("checkout needs a signed-in, verified, profile-completed user", async () => {
  await newUser("unverified", { verified: false, profile: true });
  await newUser("noprofile", { verified: true, profile: false });
  assert.equal((await call("POST", "/memberships/checkout", null, { plan: "merchant" })).status, 401);
  const unverified = await call("POST", "/memberships/checkout", "unverified", { plan: "merchant" });
  assert.deepEqual([unverified.status, unverified.body.error], [403, "email_unverified"]);
  const noProfile = await call("POST", "/memberships/checkout", "noprofile", { plan: "merchant" });
  assert.deepEqual([noProfile.status, noProfile.body.error], [403, "insufficient_level"]);
  assert.deepEqual(await sql("SELECT id FROM membership_orders WHERE buyer_id IN ('usr_m3_unverified', 'usr_m3_noprofile')"), []);
});

it("the price comes from the server: a body price, currency or buyer is ignored, and Free cannot be bought", async () => {
  await newUser("price");
  await newUser("victim");
  const r = await call("POST", "/memberships/checkout", "price", { plan: "merchant", priceMinor: 1, currency: "EUR", buyerId: "usr_m3_victim" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.order.priceMinor, 799);
  assert.equal(r.body.order.currency, "USDC");
  assert.equal(r.body.checkout.demo, true);
  const ttlMs = Date.parse(r.body.checkout.expiresAt) - Date.now();
  assert.ok(ttlMs > 59 * 60_000 && ttlMs <= 60 * 60_000, `the handle expires with the server's checkout TTL (60 min), got ${ttlMs} ms`);
  assert.match(r.body.checkout.url, /\.invalid\//);
  const [row] = await sql("SELECT buyer_id, price_minor, currency, is_test, state FROM membership_orders WHERE id = $1", [r.body.order.id]);
  assert.deepEqual(row, { buyer_id: "usr_m3_price", price_minor: 799, currency: "USDC", is_test: true, state: "pending" });
  const [link] = await sql("SELECT subject_kind, expected_minor, is_test FROM world_payment_links WHERE subject_id = $1", [r.body.order.id]);
  assert.deepEqual(link, { subject_kind: "membership", expected_minor: 799, is_test: true });
  for (const plan of ["free", "gold", undefined]) assert.equal((await call("POST", "/memberships/checkout", "price", { plan })).status, 400, String(plan));
});

it("one pending order per buyer: the same plan returns it, another plan is 409, a stale one expires", async () => {
  await newUser("pending");
  const first = await checkout("pending", "creator");
  const again = await checkout("pending", "creator");
  assert.equal(again.order.id, first.order.id);
  const other = await call("POST", "/memberships/checkout", "pending", { plan: "both" });
  assert.deepEqual([other.status, other.body.error, other.body.order.id], [409, "pending_order_exists", first.order.id]);
  await sql("UPDATE membership_orders SET created_at = now() - interval '30 minutes' WHERE id = $1", [first.order.id]);
  const kept = await call("POST", "/memberships/checkout", "pending", { plan: "creator" });
  assert.equal(kept.body.order.id, first.order.id);
  assert.ok(Date.parse(kept.body.checkout.expiresAt) > Date.now(), "a handle the server still honours is never shown as expired");
  await sql("UPDATE membership_orders SET created_at = now() - interval '2 hours' WHERE id = $1", [first.order.id]);
  const fresh = await checkout("pending", "both");
  assert.notEqual(fresh.order.id, first.order.id);
  assert.equal(await orderState(first.order.id), "expired");
});

// ---------- the demo adapter (same signed path) and levels ----------

it("demo pay: the merchant plan is active only after the signed event, and grants build", async () => {
  await newUser("merchant");
  const { order } = await checkout("merchant", "merchant");
  const before = await call("GET", "/me/membership", "merchant");
  assert.equal(before.body.status, "none");
  assert.equal(before.body.pendingOrder.id, order.id);
  assert.equal((await call("GET", "/me", "merchant")).body.level, "browse");

  const paid = await call("POST", "/memberships/demo/pay", "merchant", { orderId: order.id });
  assert.equal(paid.status, 200, JSON.stringify(paid.body));
  const after = await call("GET", "/me/membership", "merchant");
  assert.equal(after.body.status, "active");
  assert.equal(after.body.plan, "merchant");
  assert.equal(after.body.source, "demo");
  assert.equal(after.body.pendingOrder, null);
  const me = (await call("GET", "/me", "merchant")).body;
  assert.equal(me.level, "build");
  assert.deepEqual(me.subscription, { active: true, source: "demo" });
  const [w] = await windowsOf("usr_m3_merchant");
  assert.equal(w.source, "demo");
  assert.equal(w.is_test, true);
  assert.equal(w.membership_order_id, order.id);
  assert.equal(new Date(w.ends_at) - new Date(w.starts_at), 30 * DAY_MS);
});

it("a creator membership grants the creator flags, not build", async () => {
  await newUser("creator");
  const { order } = await checkout("creator", "creator");
  assert.equal((await call("POST", "/memberships/demo/pay", "creator", { orderId: order.id })).status, 200);
  const m = (await call("GET", "/me/membership", "creator")).body;
  assert.equal(m.plan, "creator");
  assert.equal(m.build, false);
  assert.equal(m.creator.member, true);
  assert.ok(m.creator.capabilities.includes("market.list_assets"));
  assert.equal((await call("GET", "/me", "creator")).body.level, "browse");
});

it("Both grants two entitlements from one payment", async () => {
  await newUser("both");
  const { order } = await checkout("both", "both");
  assert.equal((await call("POST", "/memberships/demo/pay", "both", { orderId: order.id })).status, 200);
  assert.deepEqual((await windowsOf("usr_m3_both")).map((w) => w.kind), ["creator_membership", "merchant_membership"]);
  const m = (await call("GET", "/me/membership", "both")).body;
  assert.equal(m.plan, "both");
  assert.equal((await call("GET", "/me", "both")).body.level, "build");
});

it("demo pay is for this machine and the buyer's own test order only", async () => {
  await newUser("dp_owner");
  await newUser("dp_other");
  const { order } = await checkout("dp_owner", "merchant");
  const remote = await call("POST", "/memberships/demo/pay", "dp_owner", { orderId: order.id }, { headers: { "x-forwarded-for": "203.0.113.9" } });
  assert.deepEqual([remote.status, remote.body.error], [403, "demo_only"]);
  const stranger = await call("POST", "/memberships/demo/pay", "dp_other", { orderId: order.id });
  assert.deepEqual([stranger.status, stranger.body.error], [404, "not_found"]);
  assert.equal(await orderState(order.id), "pending");
});

it("C1: the goods demo routes never reach a membership order", async () => {
  await newUser("c1");
  const { order } = await checkout("c1", "merchant");
  for (const action of ["events", "fulfil", "refund"]) {
    const r = await call("POST", `/orders/${order.id}/${action}`, "c1", { eventId: "e1", type: "payment_succeeded" });
    assert.equal(r.body.error, "not_found", action);
  }
  assert.equal(await orderState(order.id), "pending");
});

// ---------- the 4.1 table, one test per row ----------

it("row: missing, malformed, stale or wrong signature is 401, and nothing is stored or audited", async () => {
  await newUser("sig");
  const target = await checkout("sig", "merchant");
  const audits = (await sql("SELECT count(*)::int AS n FROM audit_events"))[0].n;
  const payload = paidEvent(target, { transactionId: "tx_sig" });
  const signed = signEvent(payload, SECRET);
  for (const headers of [{ "content-type": "application/json" }, { [SIGNATURE_HEADER]: "t=1,v1=zz" }]) {
    const res = await fetch(`${server.base}/webhooks/nervixpay`, { method: "POST", headers, body: signed.raw });
    assert.equal(res.status, 401);
  }
  assert.equal((await deliver(payload, { t: Math.floor(Date.now() / 1000) - 600 })).status, 401, "stale");
  assert.equal((await deliver(payload, { secret: "a-forger-without-the-secret" })).status, 401, "wrong secret");
  const forgedHeader = { [SIGNATURE_HEADER]: signatureHeader(Buffer.from("{}"), SECRET, Math.floor(Date.now() / 1000)) };
  assert.equal((await deliver(payload, { headers: forgedHeader })).status, 401, "signature of another body");
  assert.equal(await orderState(target.order.id), "pending");
  assert.equal(await eventCount(`nervixpay:payment.paid:np_${target.order.id}`), 0);
  assert.equal((await sql("SELECT count(*)::int AS n FROM audit_events"))[0].n, audits);
});

it("row: a signed unknown event type is audited and answered 200 ignored", async () => {
  const before = await auditCount("webhook.ignored");
  const r = await deliver({ event: "payment.teleported", orderId: "np_x" });
  assert.deepEqual([r.status, r.body], [200, { ignored: true }]);
  assert.equal(await auditCount("webhook.ignored"), before + 1);
});

it("row: a payment link the server never created is 422 and audited", async () => {
  const before = await auditCount("webhook.unknown_link");
  const r = await deliver({ event: "payment.paid", orderId: "np_forged", paymentLinkId: "lnk_forged", amountReceivedBaseUnits: "99990000", network: "polygon", currencyToken: "USDC", test: true });
  assert.deepEqual([r.status, r.body.error], [422, "unknown_link"]);
  assert.equal(await auditCount("webhook.unknown_link"), before + 1);
});

it("row: amount, currency, network or test flag differ is 422, no grant, and a later valid delivery still grants", async () => {
  await newUser("mismatch");
  const target = await checkout("mismatch", "merchant");
  const variants = [{ amountReceivedBaseUnits: "7980000" }, { currencyToken: "USDT" }, { network: "base" }, { test: false }];
  for (const extra of variants) {
    const r = await deliver(paidEvent(target, extra));
    assert.deepEqual([r.status, r.body.error], [422, "mismatch"], JSON.stringify(extra));
  }
  assert.equal(await orderState(target.order.id), "pending");
  assert.equal(await eventCount(`nervixpay:payment.paid:np_${target.order.id}`), 0, "a rejection never lands in payment_events");
  assert.equal(await auditCount("membership.mismatch") >= variants.length, true);
  const ok = await deliver(paidEvent(target));
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(await orderState(target.order.id), "paid");
});

it("row: paid on a pending order grants once; the same event again is a 200 duplicate, even five at a time", async () => {
  await newUser("dupe");
  const target = await checkout("dupe", "merchant");
  const results = await Promise.all(Array.from({ length: 5 }, () => deliver(paidEvent(target, { transactionId: "tx_dupe" }))));
  assert.deepEqual(results.map((r) => r.status), [200, 200, 200, 200, 200]);
  assert.equal(results.filter((r) => r.body.duplicate === true).length, 4);
  assert.equal((await windowsOf("usr_m3_dupe")).length, 1);
  assert.equal(await eventCount(`nervixpay:payment.paid:np_${target.order.id}`), 1);
});

it("row: a second payment (new event id) on a paid order is recorded and audited for refund, with no second grant", async () => {
  await newUser("double");
  const target = await checkout("double", "merchant");
  assert.equal((await deliver(paidEvent(target, { transactionId: "tx_a" }))).status, 200);
  const before = await auditCount("membership.double_payment");
  const second = await deliver(paidEvent(target, { transactionId: "tx_b" }));
  assert.equal(second.status, 200);
  assert.equal(second.body.doublePayment, true);
  assert.equal((await windowsOf("usr_m3_double")).length, 1);
  assert.equal(await eventCount(`nervixpay:payment.paid:np_${target.order.id}`), 2);
  assert.equal(await auditCount("membership.double_payment"), before + 1);
  assert.equal(await refundQueued(`nervixpay:payment.paid:np_${target.order.id}:tx_b`), true);
});

it("row: refunded on a paid order revokes at once, with no grace", async () => {
  await newUser("refund");
  const target = await checkout("refund", "merchant");
  assert.equal((await deliver(paidEvent(target))).status, 200);
  assert.equal((await call("GET", "/me", "refund")).body.level, "build");
  // Assumed shape (confirm in the NervixPay test-mode round trip): a refund names the transaction it refunds.
  const r = await deliver({ event: "payment.refunded", orderId: `np_${target.order.id}`, paymentLinkId: target.linkId, transactionId: "tx1" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await orderState(target.order.id), "refunded");
  assert.ok((await windowsOf("usr_m3_refund")).every((w) => w.revoked_at !== null));
  assert.equal((await call("GET", "/me/membership", "refund")).body.status, "revoked");
  assert.equal((await call("GET", "/me", "refund")).body.level, "browse");
});

it("row: refunding a double payment keeps the membership the buyer paid for, and is audited", async () => {
  await newUser("dup_refund");
  const target = await checkout("dup_refund", "merchant");
  assert.equal((await deliver(paidEvent(target, { transactionId: "tx_grant" }))).status, 200);
  assert.equal((await deliver(paidEvent(target, { transactionId: "tx_extra" }))).body.doublePayment, true);
  const before = await auditCount("membership.refund_of_duplicate");
  const refund = (transactionId) => deliver({ event: "payment.refunded", orderId: `np_${target.order.id}`, paymentLinkId: target.linkId, transactionId });
  const r = await refund("tx_extra");
  assert.deepEqual([r.status, r.body.ignored, r.body.state], [200, true, "paid"], JSON.stringify(r.body));
  assert.equal(await orderState(target.order.id), "paid");
  assert.ok((await windowsOf("usr_m3_dup_refund")).every((w) => w.revoked_at === null));
  assert.equal((await call("GET", "/me", "dup_refund")).body.level, "build");
  assert.equal(await auditCount("membership.refund_of_duplicate"), before + 1);
  assert.equal(await eventCount(`nervixpay:payment.refunded:np_${target.order.id}`), 1, "recorded");
  // The granting payment's refund still revokes.
  assert.equal((await refund("tx_grant")).body.state, "refunded");
  assert.equal((await call("GET", "/me", "dup_refund")).body.level, "browse");
});

it("row: refund before paid closes the order; the late paid event is ignored and grants nothing", async () => {
  await newUser("early");
  const target = await checkout("early", "merchant");
  assert.equal((await deliver({ event: "payment.refunded", orderId: `np_${target.order.id}`, paymentLinkId: target.linkId })).status, 200);
  assert.equal(await orderState(target.order.id), "refunded");
  const late = await deliver(paidEvent(target));
  assert.deepEqual([late.status, late.body.ignored, late.body.refundDue], [200, true, true]);
  assert.deepEqual(await windowsOf("usr_m3_early"), []);
});

it("row: expired or failed closes a pending order; a paid event after that is ignored", async () => {
  await newUser("expire");
  const target = await checkout("expire", "creator");
  assert.equal((await deliver({ event: "payment.expired", orderId: `np_${target.order.id}`, paymentLinkId: target.linkId })).status, 200);
  assert.equal(await orderState(target.order.id), "expired");
  const late = await deliver(paidEvent(target));
  assert.deepEqual([late.status, late.body.ignored, late.body.refundDue], [200, true, true], JSON.stringify(late.body));
  assert.equal(await refundQueued(`nervixpay:payment.paid:np_${target.order.id}:tx1`), true, "the buyer's money is queued for refund");
  assert.deepEqual(await windowsOf("usr_m3_expire"), []);
  await newUser("failed");
  const other = await checkout("failed", "creator");
  assert.equal((await deliver({ event: "payment.failed", orderId: `np_${other.order.id}`, paymentLinkId: other.linkId })).status, 200);
  assert.equal(await orderState(other.order.id), "expired");
});

it("row: without the secret the webhook is 503 (a server that may not hand out demo payments)", async () => {
  // The live-mode-flag server is still a test run, so it has a demo secret; build the case directly instead.
  const { createPaymentsWebhook } = await import("../src/payments-webhook.mjs");
  const hook = createPaymentsWebhook({ store: {}, secret: null, planFor: () => null });
  assert.equal((await hook.handle(Buffer.from("{}"), {})).status, 503);
});

// ---------- renewals, trials, cancel ----------

it("a renewal chains after the current window instead of overlapping", async () => {
  await newUser("renew");
  const first = await checkout("renew", "merchant");
  assert.equal((await call("POST", "/memberships/demo/pay", "renew", { orderId: first.order.id })).status, 200);
  const second = await checkout("renew", "merchant");
  assert.notEqual(second.order.id, first.order.id);
  assert.equal((await call("POST", "/memberships/demo/pay", "renew", { orderId: second.order.id })).status, 200);
  const [a, b] = await windowsOf("usr_m3_renew");
  assert.equal(new Date(b.starts_at).getTime(), new Date(a.ends_at).getTime());
  assert.equal((await call("GET", "/me/membership", "renew")).body.endsAt, new Date(b.ends_at).toISOString());
});

it("concurrent grants for one user are serialized: a trial and a payment chain, never overlap", async () => {
  await newUser("race");
  const target = await checkout("race", "merchant");
  const [paid, trial] = await Promise.all([
    call("POST", "/memberships/demo/pay", "race", { orderId: target.order.id }),
    call("POST", "/memberships/trial", "race", { plan: "merchant" }),
  ]);
  assert.equal(paid.status, 200, JSON.stringify(paid.body));
  assert.equal(trial.status, 200, JSON.stringify(trial.body));
  const [a, b] = (await windowsOf("usr_m3_race")).sort((x, y) => x.starts_at - y.starts_at);
  assert.equal(new Date(b.starts_at).getTime(), new Date(a.ends_at).getTime());
});

it("the free first month: once per user per kind, then 409", async () => {
  await newUser("trial");
  const r = await call("POST", "/memberships/trial", "trial", { plan: "merchant" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.membership.status, "trial");
  assert.equal((await call("GET", "/me", "trial")).body.level, "build");
  const again = await call("POST", "/memberships/trial", "trial", { plan: "merchant" });
  assert.deepEqual([again.status, again.body.error], [409, "trial_used"]);
  assert.equal((await call("POST", "/memberships/trial", "trial", { plan: "both" })).status, 409, "Both includes the used merchant kind");
  assert.equal((await call("POST", "/memberships/trial", "trial", { plan: "creator" })).status, 200, "the creator kind is still free");
  assert.equal((await sql("SELECT count(*)::int AS n FROM entitlements WHERE user_id = 'usr_m3_trial' AND source = 'trial'"))[0].n, 2);
  assert.equal((await call("POST", "/memberships/trial", "noprofile", { plan: "creator" })).status, 403);
});

it("a test-mode trial never uses up the live trial for the kind (T8), and each is once per kind", async () => {
  const { PostgresStore } = await import("../src/store.mjs");
  const { loadMembershipConfig, planById } = await import("../src/membership-config.mjs");
  const plan = planById(loadMembershipConfig({}), "merchant");
  const userId = await newUser("trial_modes");
  assert.equal((await call("POST", "/memberships/trial", "trial_modes", { plan: "merchant" })).status, 200, "test-mode trial");
  const store = new PostgresStore(db.url);
  try {
    const live = await store.grantTrial({ userId, plan, now: Date.now(), isTest: false });
    assert.ok(Array.isArray(live.windows), JSON.stringify(live));
    assert.deepEqual(await store.grantTrial({ userId, plan, now: Date.now(), isTest: false }), { error: "trial_used" });
    assert.deepEqual(await store.grantTrial({ userId, plan, now: Date.now(), isTest: true }), { error: "trial_used" });
  } finally {
    await store.close();
  }
});

it("cancel ends at the period end: still active, marked, and a pending order is closed", async () => {
  await newUser("cancel");
  const paid = await checkout("cancel", "merchant");
  assert.equal((await call("POST", "/memberships/demo/pay", "cancel", { orderId: paid.order.id })).status, 200);
  const pending = await checkout("cancel", "creator");
  const r = await call("POST", "/memberships/cancel", "cancel", {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.membership.status, "active");
  assert.equal(r.body.membership.cancelAtPeriodEnd, true);
  assert.equal(await orderState(pending.order.id), "expired");
  assert.equal((await call("GET", "/me", "cancel")).body.level, "build");
  assert.equal((await call("POST", "/memberships/cancel", null, {})).status, 401);
});

// ---------- the session preload ----------

it("the membership preload (every authenticated request) is an index scan, revoked rows included", async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL enable_seqscan = off");
    // The exact query of membershipRows in store/memberships.mjs.
    const { rows } = await client.query(
      `EXPLAIN SELECT kind, ref, membership_order_id, starts_at, ends_at, revoked_at, cancelled_at, source, is_test
         FROM entitlements WHERE user_id = $1 AND kind = ANY($2::text[])
        ORDER BY ends_at DESC LIMIT $3`,
      ["usr_m3_merchant", ["creator_membership", "merchant_membership"], 200]);
    const plan = rows.map((r) => r["QUERY PLAN"]).join("\n");
    assert.doesNotMatch(plan, /Seq Scan on entitlements/, plan);
    assert.match(plan, /entitlements_user_kind_ends/, plan);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

// ---------- T8 ----------

it("T8: with NERVIXPAY_MODE=live, demo and test rows grant nothing", async () => {
  const base = liveModeServer.base;
  assert.equal((await call("GET", "/me", "merchant")).body.level, "build", "precondition: build in demo mode");
  assert.equal((await call("GET", "/me", "merchant", undefined, { base })).body.level, "browse");
  const m = (await call("GET", "/me/membership", "merchant", undefined, { base })).body;
  assert.equal(m.status, "none");
  assert.equal(m.build, false);
});
