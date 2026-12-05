/**
 * The OpenPlayers casino entry check: the hostess at the reception desk asks
 * the server, never the client, whether the caller holds enough OpenPlayers
 * chips to go in. Chips are play money; the only adapter today is a labelled
 * demo adapter, because OpenPlayers (DanGG) has no balance endpoint yet.
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  CASINO_ENTRY_DEFAULTS,
  CasinoEntryConfigError,
  decideCasinoEntry,
  loadCasinoEntryConfig,
} from "../src/casino-entry.mjs";
import { createCasinoRoutes, CASINO_ENTRY_RATE } from "../src/routes/casino.mjs";
import { AccessError } from "../src/entitlement.mjs";

test("defaults: a 1,000-chip minimum and a 5,000-chip demo stack, so a signed-in player gets in", () => {
  const config = loadCasinoEntryConfig({});
  assert.deepEqual(config, CASINO_ENTRY_DEFAULTS);
  assert.ok(Object.isFrozen(config));
  assert.equal(config.minimum, 1000);
  assert.equal(config.demoChips, 5000);
});

test("both numbers can be set from the environment", () => {
  assert.deepEqual(loadCasinoEntryConfig({ OPENPLAYERS_ENTRY_MIN_CHIPS: " 2500 ", OPENPLAYERS_DEMO_CHIPS: "100" }), { minimum: 2500, demoChips: 100 });
});

test("an invalid value stops startup and the error names the variable, not the value", () => {
  for (const bad of ["-1", "1.5", "lots", "1e3", "1000000001"]) {
    assert.throws(() => loadCasinoEntryConfig({ OPENPLAYERS_ENTRY_MIN_CHIPS: bad }), (e) =>
      e instanceof CasinoEntryConfigError && e.message.includes("OPENPLAYERS_ENTRY_MIN_CHIPS") && !e.message.includes(bad));
  }
  assert.throws(() => loadCasinoEntryConfig({ OPENPLAYERS_DEMO_CHIPS: "x" }), CasinoEntryConfigError);
});

test("a visitor with no session is asked to sign in, with no balance shown", () => {
  const decision = decideCasinoEntry(null, CASINO_ENTRY_DEFAULTS);
  assert.deepEqual(decision, { status: "sign_in", admitted: false, chips: null, minimum: 1000, demo: true });
  assert.ok(Object.isFrozen(decision));
});

test("a player at or above the minimum is admitted; below it is told the shortfall", () => {
  const user = { id: "usr_a" };
  assert.deepEqual(decideCasinoEntry(user, { minimum: 1000, demoChips: 1000 }), { status: "admitted", admitted: true, chips: 1000, minimum: 1000, demo: true });
  assert.deepEqual(decideCasinoEntry(user, { minimum: 1000, demoChips: 999 }), { status: "short", admitted: false, chips: 999, minimum: 1000, shortBy: 1, demo: true });
});

const USERS = Object.freeze({ tok_a: Object.freeze({ id: "usr_a" }) });
const params = (token, ip = "10.0.0.1") => ({ req: { headers: token ? { authorization: `Bearer ${token}` } : {}, socket: { remoteAddress: ip } } });
const ctxWith = (casinoEntryConfig = CASINO_ENTRY_DEFAULTS) =>
  Object.freeze({ db: { store: { getSession: async (t) => USERS[t] ?? null } }, casinoEntryConfig });

test("GET /casino/entry answers from the session, whatever the request carries", async () => {
  const routes = createCasinoRoutes(ctxWith());
  assert.equal((await routes["GET /casino/entry"]({}, params(null))).status, "sign_in");
  const forged = await routes["GET /casino/entry"]({ chips: 1e9, admitted: true }, params("tok_nope"));
  assert.equal(forged.admitted, false);
  assert.equal((await routes["GET /casino/entry"]({}, params("tok_a"))).status, "admitted");
});

test("GET /casino/entry uses the configured minimum", async () => {
  const routes = createCasinoRoutes(ctxWith({ minimum: 6000, demoChips: 5000 }));
  const decision = await routes["GET /casino/entry"]({}, params("tok_a"));
  assert.equal(decision.status, "short");
  assert.equal(decision.shortBy, 1000);
});

test("GET /casino/entry is budgeted per client", async () => {
  const routes = createCasinoRoutes(ctxWith());
  for (let i = 0; i < CASINO_ENTRY_RATE.burst; i += 1) await routes["GET /casino/entry"]({}, params("tok_a"));
  await assert.rejects(routes["GET /casino/entry"]({}, params("tok_a")));
  assert.equal((await routes["GET /casino/entry"]({}, params("tok_a", "10.0.0.2"))).status, "admitted");
});

test("a context without casino config falls back to the defaults, never to an open door", async () => {
  const routes = createCasinoRoutes(Object.freeze({ db: { store: null } }));
  const decision = await routes["GET /casino/entry"]({}, params("tok_a"));
  assert.equal(decision.admitted, false);
  assert.ok(!(decision instanceof AccessError));
});
