/** M3: pure membership state (plan sections 2.3 and 4.1). */
import test from "node:test";
import assert from "node:assert/strict";

import {
  resolveMembership, nextWindowStart, decideMembershipEvent, paidAmountMinor, CREATOR_CAPABILITIES, MEMBERSHIP_KINDS, ignoresTestRows,
} from "../src/membership.mjs";

const DAY = 86_400_000;
const NOW = Date.parse("2027-01-15T12:00:00Z");
const at = (days) => new Date(NOW + days * DAY).toISOString();
const row = (kind, startDays, endDays, extra = {}) => ({
  kind: `${kind}_membership`, startsAt: at(startDays), endsAt: at(endDays), revokedAt: null, cancelledAt: null, source: "nervixpay", isTest: false, ...extra,
});
const resolve = (rows, opts = {}) => resolveMembership(rows, { now: NOW, graceDays: 14, ...opts });

test("no rows: free, no build, no creator capabilities", () => {
  const m = resolve([]);
  assert.equal(m.status, "none");
  assert.equal(m.plan, "free");
  assert.equal(m.build, false);
  assert.equal(m.creator.member, false);
  assert.deepEqual(m.creator.capabilities, []);
});

test("an active merchant row grants build; creator stays off", () => {
  const m = resolve([row("merchant", -1, 29)]);
  assert.equal(m.status, "active");
  assert.equal(m.plan, "merchant");
  assert.equal(m.build, true);
  assert.equal(m.creator.member, false);
  assert.equal(m.endsAt, at(29));
});

test("an active creator row grants the creator capability flags but not build", () => {
  const m = resolve([row("creator", -1, 29)]);
  assert.equal(m.plan, "creator");
  assert.equal(m.build, false);
  assert.equal(m.creator.member, true);
  assert.deepEqual(m.creator.capabilities, [...CREATOR_CAPABILITIES]);
  assert.ok(CREATOR_CAPABILITIES.length > 0 && Object.isFrozen(CREATOR_CAPABILITIES));
});

test("Both: two kinds active is plan both, build and creator", () => {
  const m = resolve([row("creator", -1, 29), row("merchant", -1, 29)]);
  assert.equal(m.plan, "both");
  assert.equal(m.build, true);
  assert.equal(m.creator.member, true);
  assert.deepEqual(MEMBERSHIP_KINDS, ["creator_membership", "merchant_membership"]);
});

test("a trial is active with status trial", () => {
  const m = resolve([row("merchant", -1, 29, { source: "trial" })]);
  assert.equal(m.status, "trial");
  assert.equal(m.build, true);
  assert.equal(m.source, "trial");
});

test("chained renewals report the end of the chain", () => {
  const m = resolve([row("merchant", -20, 10), row("merchant", 10, 40)]);
  assert.equal(m.endsAt, at(40));
});

test("after ends_at: grace for 14 days, read-only (no build), then lapsed", () => {
  const grace = resolve([row("merchant", -40, -10)]);
  assert.equal(grace.status, "grace");
  assert.equal(grace.build, false);
  assert.equal(grace.plan, "merchant");
  assert.equal(grace.graceEndsAt, at(4));
  const lapsed = resolve([row("merchant", -60, -20)]);
  assert.equal(lapsed.status, "lapsed");
  assert.equal(lapsed.plan, "free");
  assert.equal(lapsed.build, false);
});

test("a revoked row drops at once, with no grace", () => {
  const m = resolve([row("merchant", -1, 29, { revokedAt: at(0) })]);
  assert.equal(m.status, "revoked");
  assert.equal(m.build, false);
});

test("cancel at period end keeps the membership until ends_at", () => {
  const m = resolve([row("merchant", -1, 29, { cancelledAt: at(0) })]);
  assert.equal(m.status, "active");
  assert.equal(m.build, true);
  assert.equal(m.cancelAtPeriodEnd, true);
});

test("T8: demo and test rows are ignored when NERVIXPAY_MODE=live", () => {
  const rows = [row("merchant", -1, 29, { source: "demo", isTest: true }), row("creator", -1, 29, { source: "trial", isTest: true })];
  assert.equal(resolve(rows).build, true);
  const live = resolve(rows, { ignoreTest: true });
  assert.equal(live.status, "none");
  assert.equal(live.build, false);
  assert.equal(live.creator.member, false);
  assert.equal(ignoresTestRows({ NERVIXPAY_MODE: "live" }), true);
  assert.equal(ignoresTestRows({ NERVIXPAY_MODE: " LIVE " }), true);
  assert.equal(ignoresTestRows({ NERVIXPAY_MODE: "demo" }), false);
  assert.equal(ignoresTestRows({}), false);
});

test("a row that has not started yet grants nothing yet", () => {
  assert.equal(resolve([row("merchant", 2, 32)]).build, false);
});

test("the next window starts now, or at the latest end of a live window of the same kind and test flag", () => {
  const rows = [row("merchant", -5, 25), row("merchant", 25, 55), row("merchant", -5, 90, { isTest: true, source: "demo" }), row("creator", -5, 99)];
  assert.equal(nextWindowStart(rows, "merchant_membership", { now: NOW, isTest: false }), Date.parse(at(55)));
  assert.equal(nextWindowStart(rows, "creator_membership", { now: NOW, isTest: false }), Date.parse(at(99)));
  assert.equal(nextWindowStart([row("merchant", -60, -1)], "merchant_membership", { now: NOW, isTest: false }), NOW);
  assert.equal(nextWindowStart([row("merchant", -1, 30, { revokedAt: at(0) })], "merchant_membership", { now: NOW, isTest: false }), NOW);
});

test("paid amount: base units floor to cents; the decimal string is a fallback", () => {
  assert.equal(paidAmountMinor({ amountReceivedBaseUnits: "2990123", amountReceived: "2.990123" }), 299);
  assert.equal(paidAmountMinor({ amountReceived: "7.99" }), 799);
  assert.equal(paidAmountMinor({ amountReceived: "7.9" }), 790);
  for (const bad of [{}, { amountReceived: "abc" }, { amountReceivedBaseUnits: "-5" }, { amountReceived: "1e3" }]) assert.equal(paidAmountMinor(bad), null);
});

// ---------- the section 4.1 event table, one case per row ----------

const LINK = Object.freeze({ paymentLinkId: "lnk_1", subjectKind: "membership", subjectId: "mo_1", expectedMinor: 799, currency: "USDC", network: "polygon", isTest: true });
const order = (state) => ({ id: "mo_1", state, planId: "merchant", buyerId: "usr_a" });
const paid = (extra = {}) => ({ type: "payment.paid", amountMinor: 799, currency: "USDC", network: "polygon", isTest: true, ...extra });

test("paid on a pending order grants", () => {
  assert.deepEqual(decideMembershipEvent({ order: order("pending"), link: LINK, event: paid() }), { action: "grant", status: 200 });
});

test("paid with a different amount, currency, network or test flag is a 422 mismatch with no grant", () => {
  for (const extra of [{ amountMinor: 798 }, { amountMinor: null }, { currency: "USDT" }, { network: "base" }, { isTest: false }]) {
    assert.deepEqual(decideMembershipEvent({ order: order("pending"), link: LINK, event: paid(extra) }), { action: "mismatch", status: 422 }, JSON.stringify(extra));
  }
  // Randomised dust above the price is still the right payment.
  assert.equal(decideMembershipEvent({ order: order("pending"), link: LINK, event: paid({ amountMinor: 800 }) }).action, "grant");
});

test("paid on an already paid order is a double payment: recorded, no second grant", () => {
  assert.deepEqual(decideMembershipEvent({ order: order("paid"), link: LINK, event: paid() }), { action: "double_payment", status: 200, refundQueue: true });
});

test("paid on a refunded or expired order grants nothing and goes to the admin refund queue", () => {
  for (const state of ["refunded", "expired"]) {
    assert.deepEqual(decideMembershipEvent({ order: order(state), link: LINK, event: paid() }), { action: "ignore_late_paid", status: 200, ignored: true, refundQueue: true });
  }
});

test("refunded: paid orders revoke, pending orders close, others are recorded only", () => {
  const refunded = { type: "payment.refunded", transactionId: "tx_grant" };
  const paidOrder = { ...order("paid"), paidTransactionId: "tx_grant" };
  assert.deepEqual(decideMembershipEvent({ order: paidOrder, link: LINK, event: refunded }), { action: "refund_paid", status: 200 });
  assert.deepEqual(decideMembershipEvent({ order: order("pending"), link: LINK, event: refunded }), { action: "refund_pending", status: 200 });
  assert.deepEqual(decideMembershipEvent({ order: order("expired"), link: LINK, event: refunded }), { action: "record", status: 200, ignored: true });
});

test("refunded for another transaction on a paid order (a refunded double payment) revokes nothing", () => {
  const paidOrder = { ...order("paid"), paidTransactionId: "tx_grant" };
  for (const transactionId of ["tx_second", null, undefined, ""]) {
    const event = { type: "payment.refunded", transactionId };
    assert.deepEqual(decideMembershipEvent({ order: paidOrder, link: LINK, event }), { action: "refund_of_duplicate", status: 200, ignored: true }, String(transactionId));
  }
  // An order whose granting payment named no transaction can never be matched: the admin decides.
  const unknownGrant = { ...order("paid"), paidTransactionId: null };
  assert.equal(decideMembershipEvent({ order: unknownGrant, link: LINK, event: { type: "payment.refunded", transactionId: null } }).action, "refund_of_duplicate");
});

test("expired and failed close a pending order only", () => {
  for (const type of ["payment.expired", "payment.failed"]) {
    assert.deepEqual(decideMembershipEvent({ order: order("pending"), link: LINK, event: { type } }), { action: "expire", status: 200 });
    assert.deepEqual(decideMembershipEvent({ order: order("paid"), link: LINK, event: { type } }), { action: "record", status: 200, ignored: true });
  }
});

test("test: true when the shown membership comes from demo or test rows, false for a real payment", () => {
  assert.equal(resolve([]).test, false);
  assert.equal(resolve([row("merchant", -1, 29)]).test, false);
  assert.equal(resolve([row("merchant", -1, 29, { source: "trial", isTest: true })]).test, true);
  assert.equal(resolve([row("merchant", -1, 29, { source: "demo", isTest: true })]).test, true);
  assert.equal(resolve([row("merchant", -10, -1, { source: "demo", isTest: true })]).status, "grace");
  assert.equal(resolve([row("merchant", -10, -1, { source: "demo", isTest: true })]).test, true);
});
