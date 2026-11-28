/**
 * H1: sign-in is bounded in every mode, not only in the public demo. The auth
 * limiters run outside the public demo too, and a code is burnt after
 * MAX_CODE_ATTEMPTS wrong tries (counted on the server, in the code's row).
 */
import test from "node:test";
import assert from "node:assert/strict";

import { createSessionRoutes, AUTH_RATES } from "../src/routes/session.mjs";
import { MAX_CODE_ATTEMPTS, hashCode } from "../src/auth.mjs";
import { AccessError } from "../src/entitlement.mjs";

/** The PostgresStore code and user methods the auth routes use, in memory. */
function fakeStore() {
  const users = new Map([["usr_admin", { id: "usr_admin", email: "admin@example.com", displayName: "Admin", role: "admin" }]]);
  const codes = [];
  return {
    users, codes,
    async findUserByEmail(email) { return [...users.values()].find((u) => u.email === email) ?? null; },
    async createUser({ id, email, displayName }) { users.set(id, { id, email, displayName, role: "player" }); },
    async createCode(record) { codes.push({ id: codes.length + 1, failedAttempts: 0, consumedAt: null, ...record }); },
    async latestCode(email) { return [...codes].reverse().find((c) => c.email === email) ?? null; },
    async consumeCode(id, { codeHash, maxAttempts }) {
      const code = codes[id - 1];
      if (code.consumedAt || code.failedAttempts >= maxAttempts || code.codeHash !== codeHash) return false;
      code.consumedAt = "now";
      return true;
    },
    async recordFailedCode(id, maxAttempts) {
      const code = codes[id - 1];
      code.failedAttempts += 1;
      if (code.failedAttempts >= maxAttempts) code.consumedAt ??= "burnt";
      return code.failedAttempts;
    },
    async markVerified() {},
    async createSession() { return "sess_new"; },
  };
}

// An email provider: these clients sit on other machines, which a devCode run refuses
// outright (H2/R1). The code is read back from the store row instead of devCode.
const EMAIL = Object.freeze({ available: true, send: async () => true });
const routesFor = (store, extra = {}) => createSessionRoutes({ db: { store, email: EMAIL }, clock: { now: () => 0 }, ...extra });
const issuedCode = (store) => store.codes.at(-1).code;
const from = (remoteAddress) => ({ req: { socket: { remoteAddress }, headers: {} }, res: { setHeader() {} } });
const isCap = (error) => error instanceof AccessError && error.code === "cap_reached";

for (const [route, body, rate] of [
  ["POST /auth/signup", (i) => ({ email: `new${i}@example.com` }), AUTH_RATES.signup],
  ["POST /auth/login", () => ({ email: "admin@example.com" }), AUTH_RATES.login],
]) {
  test(`outside the public demo ${route} is rate limited per client`, async () => {
    const routes = routesFor(fakeStore());
    for (let i = 0; i < rate.burst; i += 1) await routes[route](body(i), from("198.51.100.7"));
    await assert.rejects(routes[route](body(rate.burst), from("198.51.100.7")), isCap);
    await routes[route](body(rate.burst + 1), from("198.51.100.8"));
  });
}

test("outside the public demo verify is rate limited per email across clients", async () => {
  const routes = routesFor(fakeStore());
  await routes["POST /auth/login"]({ email: "admin@example.com" }, from("198.51.100.1"));
  for (let i = 0; i < AUTH_RATES.verifyPerEmail.burst; i += 1) {
    await routes["POST /auth/verify"]({ email: "admin@example.com", code: "x" }, from(`198.51.100.${10 + i}`));
  }
  await assert.rejects(routes["POST /auth/verify"]({ email: "admin@example.com", code: "x" }, from("198.51.100.99")), isCap);
});

test("a code is burnt after MAX_CODE_ATTEMPTS wrong tries; the right code then fails", async () => {
  const store = fakeStore();
  // A fresh routes object per guess, so the per-email limiter never hides the code rule.
  await routesFor(store)["POST /auth/login"]({ email: "admin@example.com" }, from("198.51.100.1"));
  const devCode = issuedCode(store);
  const wrong = devCode === "000000" ? "111111" : "000000";
  for (let i = 0; i < MAX_CODE_ATTEMPTS; i += 1) {
    assert.deepEqual(await routesFor(store)["POST /auth/verify"]({ email: "admin@example.com", code: wrong }, from("198.51.100.2")), { error: "mismatch" }, `try ${i + 1}`);
  }
  assert.equal(store.codes[0].failedAttempts, MAX_CODE_ATTEMPTS);
  assert.notEqual(store.codes[0].consumedAt, null, "the code row is burnt");
  const late = await routesFor(store)["POST /auth/verify"]({ email: "admin@example.com", code: devCode }, from("198.51.100.3"));
  assert.ok(late.error, "the right code no longer signs in");
  assert.equal(store.codes[0].codeHash, hashCode(devCode));
});

test("fewer wrong tries leave the code usable", async () => {
  const store = fakeStore();
  await routesFor(store)["POST /auth/login"]({ email: "admin@example.com" }, from("198.51.100.1"));
  const devCode = issuedCode(store);
  const wrong = devCode === "000000" ? "111111" : "000000";
  for (let i = 0; i < MAX_CODE_ATTEMPTS - 1; i += 1) await routesFor(store)["POST /auth/verify"]({ email: "admin@example.com", code: wrong }, from("198.51.100.2"));
  const ok = await routesFor(store)["POST /auth/verify"]({ email: "admin@example.com", code: devCode }, from("198.51.100.3"));
  assert.equal(ok.verified, true);
});
