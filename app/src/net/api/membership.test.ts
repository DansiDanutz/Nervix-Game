import test from "node:test";
import assert from "node:assert/strict";
import type { Call } from "./http.ts";
import { membershipEndpoints, parseMembership, parsePlans, NO_MEMBERSHIP } from "./membership.ts";

type Rec = [string, unknown, string | undefined];
function recorder(reply: unknown = {}) {
  const calls: Rec[] = [];
  const call = (async (path: string, body?: unknown, method?: string) => {
    calls.push([path, body, method]);
    return reply;
  }) as Call;
  return { calls, call };
}

const PLAN = { id: "merchant", name: "Merchant", priceMinor: 799, currency: "USDC", network: "polygon", periodDays: 30, trialDays: 30, grants: ["merchant_membership"] };

test("membership endpoints keep their paths and send a plan id only (never a price or a user id)", async () => {
  const { calls, call } = recorder();
  const m = membershipEndpoints(call);
  await m.membershipPlans(); await m.myMembership();
  await m.startTrial("merchant"); await m.membershipCheckout("both");
  await m.payMembershipDemo("mo_1"); await m.cancelMembership();
  assert.deepEqual(calls, [
    ["/memberships/plans", undefined, undefined],
    ["/me/membership", undefined, undefined],
    ["/memberships/trial", { plan: "merchant" }, undefined],
    ["/memberships/checkout", { plan: "both" }, undefined],
    ["/memberships/demo/pay", { orderId: "mo_1" }, undefined],
    ["/memberships/cancel", {}, undefined],
  ]);
  assert.equal(m.startTrial.length, 1, "a plan id is the only argument");
  assert.equal(m.membershipCheckout.length, 1, "a plan id is the only argument");
});

test("parsePlans keeps well-formed plans in server order and drops malformed ones", () => {
  const free = { ...PLAN, id: "free", name: "Free", priceMinor: 0, trialDays: 0, grants: [] };
  const plans = parsePlans({ plans: [free, PLAN, { id: "x", priceMinor: "1" }, null], graceDays: 14 });
  assert.deepEqual(plans.plans.map((p) => [p.id, p.priceMinor, p.trialDays]), [["free", 0, 0], ["merchant", 799, 30]]);
  assert.equal(plans.graceDays, 14);
  assert.ok(Object.isFrozen(plans.plans));
  assert.deepEqual(parsePlans(null), { plans: [], graceDays: 0 });
});

test("parseMembership reads the server view defensively", () => {
  const m = parseMembership({
    status: "trial", plan: "merchant", build: true, endsAt: "2027-01-01T00:00:00.000Z", graceEndsAt: null, source: "trial",
    cancelAtPeriodEnd: false, test: true, pendingOrder: { id: "mo_1", plan: "both", priceMinor: 999, currency: "USDC", state: "pending", isTest: true },
  });
  assert.equal(m.status, "trial");
  assert.equal(m.plan, "merchant");
  assert.equal(m.build, true);
  assert.equal(m.test, true);
  assert.deepEqual(m.pendingOrder, { id: "mo_1", plan: "both", priceMinor: 999, currency: "USDC", isTest: true });
  // Unknown values fall back to the free, no-build view.
  assert.deepEqual(parseMembership({ status: "gold", plan: "vip", build: "yes", test: 1 }), NO_MEMBERSHIP);
  assert.deepEqual(parseMembership(undefined), NO_MEMBERSHIP);
});

test("trial and cancel responses return the parsed membership", async () => {
  const { call } = recorder({ windows: [], membership: { status: "active", plan: "both", build: true, endsAt: "2027-01-01T00:00:00.000Z", cancelAtPeriodEnd: true } });
  const m = membershipEndpoints(call);
  assert.equal((await m.startTrial("both")).status, "active");
  const cancelled = await m.cancelMembership();
  assert.equal(cancelled.cancelAtPeriodEnd, true);
  assert.equal(cancelled.plan, "both");
});

test("checkout returns the server's order (price and currency from the server)", async () => {
  const { call } = recorder({ order: { id: "mo_9", plan: "merchant", priceMinor: 799, currency: "USDC", state: "pending", isTest: true }, checkout: { url: "https://x.invalid" } });
  const order = await membershipEndpoints(call).membershipCheckout("merchant");
  assert.deepEqual(order, { id: "mo_9", plan: "merchant", priceMinor: 799, currency: "USDC", isTest: true });
});
