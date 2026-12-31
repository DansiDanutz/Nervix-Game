import test from "node:test";
import assert from "node:assert/strict";

import { LEVELS, resolveLevel, requireLevel, safeAppUrl, safeHouseSiteUrl, AccessError } from "../src/entitlement.mjs";

const verified = { id: "u1", emailVerified: true, profileCompleted: true };
const unverified = { id: "u2", emailVerified: true, profileCompleted: false };
const active = { active: true, source: "fixture" };
const inactive = { active: false, source: "fixture" };

test("signed out is the default and fails closed", () => {
  assert.equal(resolveLevel({ user: null }), LEVELS.SIGNED_OUT);
});

test("signed-up free account explores only", () => {
  assert.equal(resolveLevel({ user: unverified, subscription: active }), LEVELS.EXPLORE);
});

test("completed account browses without a subscription", () => {
  assert.equal(resolveLevel({ user: verified, subscription: inactive }), LEVELS.BROWSE);
});

test("active subscriber with completed account builds", () => {
  assert.equal(resolveLevel({ user: verified, subscription: active }), LEVELS.BUILD);
});

test("no subscription source means nobody builds", () => {
  assert.equal(resolveLevel({ user: verified }), LEVELS.BROWSE);
});

test("level gates are monotonic", () => {
  assert.equal(requireLevel(LEVELS.BUILD, LEVELS.BROWSE), true);
  assert.throws(() => requireLevel(LEVELS.BROWSE, LEVELS.BUILD), AccessError);
  assert.throws(() => requireLevel(LEVELS.EXPLORE, LEVELS.BROWSE), AccessError);
});

test("app urls must be https and credential-free", () => {
  assert.match(safeAppUrl("https://app.example.test/x") ?? "", /^https:\/\/app\.example\.test\/x$/);
  for (const bad of ["http://app.example.test", "https://u:p@app.example.test", "https://localhost/x", "https://svc.internal/x", "javascript:alert(1)"]) {
    assert.equal(safeAppUrl(bad), null, bad);
  }
});
// ---------- M3: the subscription source is the preloaded membership rows ----------

const window = (kind, extra = {}) => ({
  kind, startsAt: new Date(Date.now() - 86_400_000).toISOString(), endsAt: new Date(Date.now() + 86_400_000).toISOString(),
  revokedAt: null, cancelledAt: null, source: "nervixpay", isTest: false, ...extra,
});

test("M3: an active merchant membership row grants build; a creator row alone does not", async () => {
  const { subscriptionState } = await import("../src/entitlement.mjs");
  const merchant = { ...verified, memberships: [window("merchant_membership")] };
  const creator = { ...verified, memberships: [window("creator_membership")] };
  assert.equal(resolveLevel({ user: merchant }), LEVELS.BUILD);
  assert.equal(resolveLevel({ user: creator }), LEVELS.BROWSE);
  assert.equal(subscriptionState(creator).membership.creator.member, true);
  assert.equal(resolveLevel({ user: { ...unverified, memberships: merchant.memberships } }), LEVELS.EXPLORE, "a membership never skips the profile step");
});

test("M3 T8: demo rows grant build only while NERVIXPAY_MODE is not live", async () => {
  const { subscriptionState } = await import("../src/entitlement.mjs");
  const user = { ...verified, memberships: [window("merchant_membership", { source: "demo", isTest: true })] };
  assert.equal(subscriptionState(user, { env: {} }).active, true);
  assert.equal(subscriptionState(user, { env: { NERVIXPAY_MODE: "live" } }).active, false);
  assert.equal(resolveLevel({ user, subscription: subscriptionState(user, { env: { NERVIXPAY_MODE: "live" } }) }), LEVELS.BROWSE);
});

test("M3: a client-supplied flag on the user object is not a membership", () => {
  const forged = { ...verified, subscription: { active: true }, level: "build", isMerchantMember: true, memberships: [] };
  assert.equal(resolveLevel({ user: forged }), LEVELS.BROWSE);
});

test("a house's site is a safe address that is not NervixPay's own", () => {
  assert.equal(safeHouseSiteUrl("https://openplayers.live/"), "https://openplayers.live/");
  assert.equal(safeHouseSiteUrl("https://notnervixpay.live/"), "https://notnervixpay.live/");
  for (const bad of ["https://nervixpay.live/l/abc", "https://NervixPay.live./l/abc", "https://pay.nervixpay.live/", "http://shop.example.test/", null]) {
    assert.equal(safeHouseSiteUrl(bad), null, String(bad));
  }
});
