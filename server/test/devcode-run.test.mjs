/**
 * H2: a run that hands out devCode (no email provider, not the public demo)
 * must only ever answer this machine. Sign-in requests that came through a
 * proxy (X-Forwarded-For or Forwarded) or from a non-loopback page Origin are
 * refused before any code is issued, and allow-listed origins never widen the
 * trusted Host list in that mode.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { createSessionRoutes } from "../src/routes/session.mjs";
import { AccessError } from "../src/entitlement.mjs";
import { trustedHosts } from "../src/startup-guard.mjs";

function fakeStore() {
  const codes = [];
  const users = new Map([["usr_a", { id: "usr_a", email: "a@example.com", displayName: "A", role: "player" }]]);
  return {
    codes,
    async findUserByEmail(email) { return [...users.values()].find((u) => u.email === email) ?? null; },
    async createUser({ id, email, displayName }) { users.set(id, { id, email, displayName, role: "player" }); },
    async createCode(record) { codes.push({ id: codes.length + 1, failedAttempts: 0, consumedAt: null, ...record }); },
    async latestCode(email) { return [...codes].reverse().find((c) => c.email === email) ?? null; },
    async recordFailedCode() { return 1; },
  };
}

const NO_EMAIL = Object.freeze({ available: false, send: async () => false });
const EMAIL = Object.freeze({ available: true, send: async () => true });
const routesFor = (store, { email = NO_EMAIL, publicDemo = false } = {}) => createSessionRoutes({ db: { store, email }, publicDemo, clock: { now: () => 0 } });
const withHeaders = (headers) => ({ req: { socket: { remoteAddress: "127.0.0.1" }, headers }, res: { setHeader() {} } });

const SIGN_IN = Object.freeze([
  ["POST /auth/signup", { email: "new@example.com" }],
  ["POST /auth/login", { email: "a@example.com" }],
  ["POST /auth/verify", { email: "a@example.com", code: "123456" }],
]);
const PROXIED = Object.freeze({
  "x-forwarded-for": { "x-forwarded-for": "203.0.113.9" },
  forwarded: { forwarded: "for=203.0.113.9;proto=https" },
  "public origin": { origin: "https://world.example" },
  "null origin": { origin: "null" },
});
const isLocalOnly = (error) => error instanceof AccessError && error.code === "devcode_local_only";

test("a devCode run refuses proxied or foreign-origin sign-in before any code is issued", async () => {
  for (const [route, body] of SIGN_IN) {
    for (const [label, headers] of Object.entries(PROXIED)) {
      const store = fakeStore();
      await assert.rejects(routesFor(store)[route](body, withHeaders(headers)), isLocalOnly, `${route} ${label}`);
      assert.equal(store.codes.length, 0, `${route} ${label}`);
    }
  }
});

test("a devCode run still serves this machine: no Origin, or a loopback page (the Vite dev proxy)", async () => {
  for (const headers of [{}, { origin: "http://localhost:5173" }, { origin: "http://127.0.0.1:4173" }]) {
    const out = await routesFor(fakeStore())["POST /auth/login"]({ email: "a@example.com" }, withHeaders(headers));
    assert.match(out.devCode, /^\d{6}$/, JSON.stringify(headers));
  }
});

test("with an email provider, proxied sign-in is served and no code is returned", async () => {
  const out = await routesFor(fakeStore(), { email: EMAIL })["POST /auth/login"]({ email: "a@example.com" }, withHeaders(PROXIED["x-forwarded-for"]));
  assert.equal(out.devCode, null);
});

test("a devCode run trusts only loopback Host names, whatever the allow-list says", () => {
  const hosts = trustedHosts({ NODE_ENV: "production", PRESENCE_ALLOWED_ORIGINS: "https://world.example" });
  assert.ok(!hosts.includes("world.example"));
  assert.deepEqual([...hosts].sort(), ["127.0.0.1", "::1", "[::1]", "localhost"].sort());
});
