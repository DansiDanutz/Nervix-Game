/**
 * The per-client sign-in budgets hold in every mode (H1), but a test run
 * (ctx.testMode, NODE_ENV=test) signs every E2E visitor up from the same
 * loopback client, so it gets the larger TEST_AUTH_RATES. The per-email
 * verify budget is the same in both, so a code still cannot be brute-forced.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { createSessionRoutes, AUTH_RATES, TEST_AUTH_RATES, authRatesFor } from "../src/routes/session.mjs";

function fakeStore() {
  const users = new Map();
  const codes = [];
  return {
    async findUserByEmail(email) { return [...users.values()].find((u) => u.email === email) ?? null; },
    async createUser({ id, email, displayName }) { users.set(id, { id, email, displayName, role: "player" }); },
    async createCode(record) { codes.push({ id: codes.length + 1, failedAttempts: 0, consumedAt: null, ...record }); },
    async latestCode(email) { return [...codes].reverse().find((c) => c.email === email) ?? null; },
    async recordFailedCode() { return 1; },
  };
}

const NO_EMAIL = Object.freeze({ available: false, send: async () => false });
const LOOPBACK = Object.freeze({ req: { socket: { remoteAddress: "127.0.0.1" }, headers: {} }, res: { setHeader() {} } });
const routesFor = (testMode) => createSessionRoutes({ db: { store: fakeStore(), email: NO_EMAIL }, testMode, clock: { now: () => 0 } });
const isRateLimited = (error) => /too many sign-in attempts/.test(String(error?.message));

/** How many sign-ups one client gets through in the same instant. */
async function signupsBeforeLimit(routes, upTo) {
  for (let i = 0; i < upTo; i += 1) {
    try {
      await routes["POST /auth/signup"]({ email: `visitor${i}@example.com` }, LOOPBACK);
    } catch (error) {
      if (isRateLimited(error)) return i;
      throw error;
    }
  }
  return upTo;
}

test("outside a test run one client gets the production sign-up burst, then is refused", async () => {
  assert.equal(await signupsBeforeLimit(routesFor(false), AUTH_RATES.signup.burst + 3), AUTH_RATES.signup.burst);
});

test("a test run lets the whole E2E suite sign up from one loopback client, and is still bounded", async () => {
  assert.ok(TEST_AUTH_RATES.signup.burst >= 4 * AUTH_RATES.signup.burst, "room for every E2E sign-up in a minute");
  assert.equal(await signupsBeforeLimit(routesFor(true), TEST_AUTH_RATES.signup.burst + 3), TEST_AUTH_RATES.signup.burst);
});

test("the test budgets only widen the per-client limits; the per-email verify budget never changes", () => {
  assert.equal(authRatesFor({ testMode: false }), AUTH_RATES);
  assert.equal(authRatesFor({ testMode: true }), TEST_AUTH_RATES);
  assert.deepEqual(TEST_AUTH_RATES.verifyPerEmail, AUTH_RATES.verifyPerEmail);
  for (const route of ["signup", "login", "verify"]) {
    assert.ok(TEST_AUTH_RATES[route].burst >= AUTH_RATES[route].burst, route);
    assert.ok(TEST_AUTH_RATES[route].perSecond >= AUTH_RATES[route].perSecond, route);
  }
  assert.ok(Object.isFrozen(TEST_AUTH_RATES) && Object.isFrozen(TEST_AUTH_RATES.signup));
});
