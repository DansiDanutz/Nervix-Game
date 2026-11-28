import test from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../net/api/http.ts";
import { NO_MEMBERSHIP, type Membership, type MembershipPlan } from "../net/api/membership.ts";
import {
  canCancel, canPayNext, choosePlan, formatDay, isCurrentPlan, payNextPeriod, priceLabel, refusalMessage, statusView, unlockBuild,
  type MembershipCalls,
} from "./membershipModel.ts";

const plan = (id: MembershipPlan["id"], priceMinor: number, trialDays = 30): MembershipPlan =>
  Object.freeze({ id, name: id[0].toUpperCase() + id.slice(1), priceMinor, currency: "USDC", network: "polygon", periodDays: 30, trialDays });
const member = (over: Partial<Membership>): Membership => Object.freeze({ ...NO_MEMBERSHIP, ...over });
const ENDS = "2027-02-14T12:00:00.000Z";

test("prices are shown from the server's minor units, per month for a 28-31 day period", () => {
  assert.equal(priceLabel(plan("free", 0, 0)), "$0 / month");
  assert.equal(priceLabel(plan("creator", 299)), "$2.99 USDC / month");
  assert.equal(priceLabel(plan("both", 999)), "$9.99 USDC / month");
  assert.equal(priceLabel({ ...plan("merchant", 799), periodDays: 7 }), "$7.99 USDC / 7 days");
});

test("dates are shown as a UTC day", () => {
  assert.equal(formatDay(ENDS), "Feb 14, 2027");
  assert.equal(formatDay(null), "");
  assert.equal(formatDay("not a date"), "");
});

test("status view: free, first month free, active, cancelled, grace, lapsed and test", () => {
  assert.deepEqual(statusView(NO_MEMBERSHIP), { label: "Free", detail: "Explore and browse for free.", tone: "none", test: false });
  assert.deepEqual(statusView(member({ status: "trial", plan: "merchant", build: true, endsAt: ENDS, test: true })),
    { label: "Active · first month free", detail: "Renews on Feb 14, 2027.", tone: "active", test: true });
  assert.equal(statusView(member({ status: "active", plan: "both", endsAt: ENDS })).detail, "Paid through Feb 14, 2027.");
  assert.equal(statusView(member({ status: "active", plan: "both", endsAt: ENDS, cancelAtPeriodEnd: true })).detail, "Ends on Feb 14, 2027.");
  const grace = statusView(member({ status: "grace", plan: "merchant", endsAt: ENDS, graceEndsAt: "2027-02-28T12:00:00.000Z" }));
  assert.equal(grace.label, "Grace period");
  assert.equal(grace.tone, "grace");
  assert.match(grace.detail, /Renew by Feb 28, 2027/);
  assert.equal(statusView(member({ status: "lapsed", endsAt: ENDS })).label, "Lapsed");
  assert.equal(statusView(member({ status: "revoked" })).label, "Revoked");
});

test("current plan, cancel and pay-next rules follow the server status", () => {
  const live = member({ status: "trial", plan: "merchant", build: true, endsAt: ENDS });
  assert.equal(isCurrentPlan(live, "merchant"), true);
  assert.equal(isCurrentPlan(live, "both"), false);
  assert.equal(isCurrentPlan(NO_MEMBERSHIP, "free"), true);
  assert.equal(canCancel(live), true);
  assert.equal(canCancel({ ...live, cancelAtPeriodEnd: true }), false);
  assert.equal(canCancel(NO_MEMBERSHIP), false);
  assert.equal(canPayNext(live), true);
  assert.equal(canPayNext({ ...live, cancelAtPeriodEnd: true }), false);
  assert.equal(canPayNext(member({ status: "grace", plan: "merchant" })), true, "grace renews");
  assert.equal(canPayNext(NO_MEMBERSHIP), false);
});

test("refusals are explained by their server code", () => {
  assert.match(refusalMessage(new ApiError(403, "insufficient_level", "x")), /complete your profile/i);
  assert.match(refusalMessage(new ApiError(403, "email_unverified", "x")), /verify your email/i);
  assert.match(refusalMessage(new ApiError(403, "live_checkout_disabled", "x")), /not open yet/i);
  assert.match(refusalMessage(new ApiError(409, "pending_order_exists", "x")), /pending/i);
  assert.equal(refusalMessage(new ApiError(400, "other", "server says no")), "server says no");
  assert.equal(refusalMessage(new Error("boom")), "boom");
});

function fakeCalls(over: Partial<MembershipCalls> = {}) {
  const log: string[] = [];
  const after = member({ status: "active", plan: "merchant", build: true, endsAt: ENDS });
  const calls: MembershipCalls = {
    startTrial: async (id) => { log.push(`trial:${id}`); return member({ status: "trial", plan: id, build: true, endsAt: ENDS }); },
    membershipCheckout: async (id) => { log.push(`checkout:${id}`); return { id: "mo_1", plan: id, priceMinor: 799, currency: "USDC", isTest: true }; },
    payMembershipDemo: async (orderId) => { log.push(`pay:${orderId}`); return {}; },
    myMembership: async () => { log.push("me"); return after; },
    ...over,
  };
  return { log, calls };
}

test("choosing a plan starts its free first month when it has one", async () => {
  const { log, calls } = fakeCalls();
  const m = await choosePlan(calls, plan("merchant", 799));
  assert.equal(m.status, "trial");
  assert.deepEqual(log, ["trial:merchant"]);
});

test("after the free month is used, choosing checks out and settles through the demo adapter, then re-reads the server", async () => {
  const { log, calls } = fakeCalls({ startTrial: async () => { throw new ApiError(409, "trial_used", "used"); } });
  const m = await choosePlan(calls, plan("merchant", 799));
  assert.equal(m.status, "active");
  assert.deepEqual(log, ["checkout:merchant", "pay:mo_1", "me"]);
});

test("a plan without a free month goes straight to checkout; other trial refusals stop the flow", async () => {
  const straight = fakeCalls();
  await choosePlan(straight.calls, plan("creator", 299, 0));
  assert.deepEqual(straight.log, ["checkout:creator", "pay:mo_1", "me"]);
  const refused = fakeCalls({ startTrial: async () => { throw new ApiError(403, "insufficient_level", "no"); } });
  await assert.rejects(choosePlan(refused.calls, plan("merchant", 799)), (e) => e instanceof ApiError && e.code === "insufficient_level");
  assert.deepEqual(refused.log, []);
});

test("paying the next period checks out the current plan and re-reads the server", async () => {
  const { log, calls } = fakeCalls();
  await payNextPeriod(calls, "both");
  assert.deepEqual(log, ["checkout:both", "pay:mo_1", "me"]);
});

test("unlockBuild reads /me and provisions only at level build; the server's refusal is reported", async () => {
  const provisions: string[] = [];
  const browse = await unlockBuild({ me: async () => ({ level: "browse" }), provision: async () => { provisions.push("p"); return { property: { id: "prop_1" } }; } });
  assert.deepEqual(browse, { level: "browse", house: null, refusal: null });
  assert.deepEqual(provisions, []);
  const house = await unlockBuild({ me: async () => ({ level: "build" }), provision: async () => ({ property: { id: "prop_1" } }) });
  assert.deepEqual(house, { level: "build", house: "prop_1", refusal: null });
  const noMerchant = await unlockBuild({ me: async () => ({ level: "build" }), provision: async () => { throw new ApiError(403, "not_merchant", "no merchant"); } });
  assert.deepEqual(noMerchant, { level: "build", house: null, refusal: "not_merchant" });
});
