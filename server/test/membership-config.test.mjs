/** M3: membership plans and business numbers are server config with validated env overrides. */
import test from "node:test";
import assert from "node:assert/strict";

import { loadMembershipConfig, MembershipConfigError, MEMBERSHIP_DEFAULTS, publicPlans, planById, publicDemoMembershipsEnabled } from "../src/membership-config.mjs";

test("the defaults are Dan's business numbers: Creator 2.99, Merchant 7.99, Both 9.99 USDC a month, first month free, 14-day grace", () => {
  const config = loadMembershipConfig({});
  assert.deepEqual(config.plans.map((p) => [p.id, p.priceMinor, p.grants]), [
    ["creator", 299, ["creator_membership"]],
    ["merchant", 799, ["merchant_membership"]],
    ["both", 999, ["creator_membership", "merchant_membership"]],
  ]);
  assert.equal(config.currency, "USDC");
  assert.equal(config.network, "polygon");
  assert.equal(config.periodDays, 30);
  assert.equal(config.trialDays, 30);
  assert.equal(config.graceDays, 14);
  assert.equal(config.free.priceMinor, 0);
  assert.ok(Object.isFrozen(config) && Object.isFrozen(config.plans[0]) && Object.isFrozen(config.plans[0].grants));
  assert.equal(MEMBERSHIP_DEFAULTS.graceDays, 14);
});

test("env overrides change prices and windows", () => {
  const config = loadMembershipConfig({
    NERVIX_MEMBERSHIP_PRICE_CREATOR_MINOR: "199",
    NERVIX_MEMBERSHIP_PRICE_MERCHANT_MINOR: "899",
    NERVIX_MEMBERSHIP_PRICE_BOTH_MINOR: "1000",
    NERVIX_MEMBERSHIP_TRIAL_DAYS: "0",
    NERVIX_MEMBERSHIP_GRACE_DAYS: "7",
  });
  assert.deepEqual(config.plans.map((p) => p.priceMinor), [199, 899, 1000]);
  assert.equal(config.trialDays, 0);
  assert.equal(config.graceDays, 7);
});

test("invalid overrides fail startup with every problem named and no value echoed", () => {
  const bad = {
    NERVIX_MEMBERSHIP_PRICE_CREATOR_MINOR: "2.99",
    NERVIX_MEMBERSHIP_PRICE_MERCHANT_MINOR: "-1",
    NERVIX_MEMBERSHIP_PRICE_BOTH_MINOR: "99999999",
    NERVIX_MEMBERSHIP_CURRENCY: "EUR",
    NERVIX_MEMBERSHIP_NETWORK: "moon",
    NERVIX_MEMBERSHIP_PERIOD_DAYS: "0",
    NERVIX_MEMBERSHIP_GRACE_DAYS: "abc",
  };
  assert.throws(() => loadMembershipConfig(bad), (error) => {
    assert.ok(error instanceof MembershipConfigError);
    for (const name of Object.keys(bad)) assert.match(error.message, new RegExp(name), name);
    assert.doesNotMatch(error.message, /99999999|moon/);
    return true;
  });
});

test("Both must not cost more than Creator and Merchant together", () => {
  assert.throws(() => loadMembershipConfig({ NERVIX_MEMBERSHIP_PRICE_BOTH_MINOR: "1200" }), /BOTH/);
});

test("the public plan list carries server prices only, with Free first", () => {
  const plans = publicPlans(loadMembershipConfig({}));
  assert.deepEqual(plans.map((p) => p.id), ["free", "creator", "merchant", "both"]);
  assert.deepEqual(plans[3], {
    id: "both", name: "Both", priceMinor: 999, currency: "USDC", network: "polygon",
    periodDays: 30, trialDays: 30, grants: ["creator_membership", "merchant_membership"],
  });
});

test("planById knows only the paid plans", () => {
  const config = loadMembershipConfig({});
  assert.equal(planById(config, "merchant").priceMinor, 799);
  for (const id of ["free", "Both", "", null, "__proto__", "constructor"]) assert.equal(planById(config, id), null, String(id));
});

test("public demo memberships are off unless NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1", () => {
  assert.equal(publicDemoMembershipsEnabled({}), false);
  assert.equal(publicDemoMembershipsEnabled({ NERVIX_PUBLIC_DEMO_MEMBERSHIPS: "true" }), false);
  assert.equal(publicDemoMembershipsEnabled({ NERVIX_PUBLIC_DEMO_MEMBERSHIPS: "1" }), true);
  assert.equal(loadMembershipConfig({}).publicDemo.days, 7);
  assert.throws(() => loadMembershipConfig({ NERVIX_PUBLIC_DEMO_MEMBERSHIP_DAYS: "365" }), /NERVIX_PUBLIC_DEMO_MEMBERSHIP_DAYS/);
});

test("the server refuses to start with an invalid membership override", async () => {
  const { spawnSync } = await import("node:child_process");
  const { SERVER_ENTRY, testEnv } = await import("./helpers/server.mjs");
  const run = spawnSync(process.execPath, [SERVER_ENTRY], {
    env: testEnv({ PORT: "1", NERVIX_MEMBERSHIP_PRICE_MERCHANT_MINOR: "free" }), encoding: "utf8", timeout: 20000,
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /NERVIX_MEMBERSHIP_PRICE_MERCHANT_MINOR/);
});
