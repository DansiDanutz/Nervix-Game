/** M4 Deed flow business defaults: configuration, validated once, never constants in route code. */
import test from "node:test";
import assert from "node:assert/strict";

import { DEED_DEFAULTS, DeedConfigError, loadDeedConfig } from "../src/deed-config.mjs";

test("the defaults are the plan of record: a 48 h hold, three hold changes per 10 minutes, a 24 h re-hold cooldown", () => {
  assert.deepEqual(DEED_DEFAULTS, { holdTtlMinutes: 2880, holdBurst: 3, holdIntervalSeconds: 200, holdCooldownMinutes: 1440, standingSweepSeconds: 60 });
  const config = loadDeedConfig({});
  assert.equal(config.holdTtlMs, 2880 * 60_000);
  assert.equal(config.holdCooldownMs, 1440 * 60_000);
  assert.equal(config.standingSweepMs, 60_000);
  assert.deepEqual(config.holdRate, { burst: 3, perSecond: 1 / 200 });
  assert.ok(Object.isFrozen(config) && Object.isFrozen(config.holdRate));
});

test("each default can be overridden by its environment variable", () => {
  const config = loadDeedConfig({ NERVIX_PLOT_HOLD_TTL_MINUTES: "30", NERVIX_PLOT_HOLD_BURST: "10", NERVIX_PLOT_HOLD_INTERVAL_SECONDS: "5" });
  assert.equal(config.holdTtlMinutes, 30);
  assert.equal(config.holdTtlMs, 30 * 60_000);
  assert.deepEqual(config.holdRate, { burst: 10, perSecond: 1 / 5 });
  const zero = loadDeedConfig({ NERVIX_PLOT_HOLD_COOLDOWN_MINUTES: "0", NERVIX_SHOP_STANDING_SWEEP_SECONDS: "0" });
  assert.deepEqual([zero.holdCooldownMs, zero.standingSweepMs], [0, 0], "0 turns the cooldown off and sweeps on every directory read");
});

test("an invalid override is refused, naming the variable but never its value", () => {
  for (const [name, value] of [["NERVIX_PLOT_HOLD_TTL_MINUTES", "0"], ["NERVIX_PLOT_HOLD_TTL_MINUTES", "20000"], ["NERVIX_PLOT_HOLD_BURST", "x9"], ["NERVIX_PLOT_HOLD_INTERVAL_SECONDS", "-1"], ["NERVIX_PLOT_HOLD_COOLDOWN_MINUTES", "20000"], ["NERVIX_SHOP_STANDING_SWEEP_SECONDS", "1.5"]]) {
    assert.throws(() => loadDeedConfig({ [name]: value }), (e) => e instanceof DeedConfigError && e.message.includes(name) && !e.message.includes(`=${value}`), name);
  }
  assert.throws(() => loadDeedConfig({ NERVIX_PLOT_HOLD_TTL_MINUTES: "0", NERVIX_PLOT_HOLD_BURST: "0" }), /TTL_MINUTES.*BURST/);
});
