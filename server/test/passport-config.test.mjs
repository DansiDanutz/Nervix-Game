/** Passport config (src/passport-config.mjs): the plan's defaults, env overrides, refusal of bad values. */
import test from "node:test";
import assert from "node:assert/strict";

import { loadPassportConfig, PASSPORT_DEFAULTS, FETCH_LIMITS, PassportConfigError } from "../src/passport-config.mjs";

test("defaults: manual approval, daily re-check, description required, resubmit allowed, live lookup off", () => {
  const c = loadPassportConfig({});
  assert.deepEqual(
    [c.autoApprove, c.recheckHours, c.offerNeedsDescription, c.allowResubmit, c.nervixpayLookup, c.checkIntervalSeconds, c.checkBurst, c.resubmitCooldownHours],
    [false, 24, true, true, "off", 60, 3, 24],
  );
  assert.equal(c.limits, FETCH_LIMITS);
  assert.deepEqual([FETCH_LIMITS.fetchTimeoutMs, FETCH_LIMITS.bodyCapBytes, FETCH_LIMITS.maxRedirects], [5000, 262144, 3]);
  assert.ok(Object.isFrozen(c) && Object.isFrozen(PASSPORT_DEFAULTS));
});

test("each business default can be overridden", () => {
  const c = loadPassportConfig({
    NERVIX_PASSPORT_RECHECK_HOURS: "6", NERVIX_PASSPORT_AUTO_APPROVE: "1", NERVIX_PASSPORT_OFFER_NEEDS_DESCRIPTION: "0",
    NERVIX_PASSPORT_ALLOW_RESUBMIT: "0", NERVIX_PASSPORT_CHECK_INTERVAL_SECONDS: "300", NERVIX_PASSPORT_NERVIXPAY_LOOKUP: "LIVE",
    NERVIX_PASSPORT_RESUBMIT_COOLDOWN_HOURS: "72",
  });
  assert.deepEqual([c.recheckHours, c.autoApprove, c.offerNeedsDescription, c.allowResubmit, c.checkIntervalSeconds, c.nervixpayLookup, c.resubmitCooldownHours],
    [6, true, false, false, 300, "live", 72]);
});

test("invalid values stop startup and name the variable, never the value", () => {
  const bad = { NERVIX_PASSPORT_RECHECK_HOURS: "0", NERVIX_PASSPORT_AUTO_APPROVE: "yes-secret", NERVIX_PASSPORT_NERVIXPAY_LOOKUP: "sandbox", NERVIX_PASSPORT_CHECK_INTERVAL_SECONDS: "1.5", NERVIX_PASSPORT_RESUBMIT_COOLDOWN_HOURS: "0" };
  assert.throws(() => loadPassportConfig(bad), (e) => {
    assert.ok(e instanceof PassportConfigError);
    for (const name of Object.keys(bad)) assert.match(e.message, new RegExp(name));
    assert.doesNotMatch(e.message, /yes-secret|sandbox/);
    return true;
  });
});
