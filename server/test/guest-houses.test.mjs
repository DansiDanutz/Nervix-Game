import test from "node:test";
import assert from "node:assert/strict";
import { loadGuestHousePlots } from "../src/guest-houses.mjs";

const env = { NODE_ENV: "test", DATABASE_URL: "postgres:///test" };
test("guest plots are opt-in, validated, and ignored by the existing public demo", () => {
  assert.deepEqual(loadGuestHousePlots(env), []);
  const configured = { ...env, NERVIX_WORLD_GUEST_HOUSE_PLOTS: "slot-14,slot-15" };
  assert.deepEqual(loadGuestHousePlots(configured), ["slot-14", "slot-15"]);
  assert.deepEqual(loadGuestHousePlots(configured, { publicDemo: true }), []);
  assert.throws(() => loadGuestHousePlots({ ...configured, NODE_ENV: "production" }), /real email verification/);
  for (const raw of ["slot-11", "slot-14,slot-14", "slot-14,", "slot-12,slot-13,slot-14,slot-15,slot-16,slot-17"]) {
    assert.throws(() => loadGuestHousePlots({ ...env, NERVIX_WORLD_GUEST_HOUSE_PLOTS: raw }), /distinct contract street plots/);
  }
});
