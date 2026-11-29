/** NervixPay account lookup for the passport (src/passport-nervixpay.mjs). No live calls: the live adapter gets a fake fetch. */
import test from "node:test";
import assert from "node:assert/strict";

import { createDemoAccounts, createLiveAccounts, nervixpayAccountsFor, DEMO_ACCOUNT_PREFIX } from "../src/passport-nervixpay.mjs";
import { loadPassportConfig } from "../src/passport-config.mjs";

const LIVE_ENV = Object.freeze({ NERVIXPAY_MODE: "live", NERVIX_WORLD_SLICE: "0", NERVIXPAY_AGENT_TOKEN: "tok_test_only", NERVIXPAY_BASE_URL: "https://pay.example.com" });

test("the demo adapter is deterministic: demo_ ids exist, anything else does not", async () => {
  const demo = createDemoAccounts();
  assert.equal(DEMO_ACCOUNT_PREFIX, "demo_");
  assert.deepEqual(await demo.lookup("demo_acme"), { ok: true, detail: { adapter: "demo" } });
  assert.deepEqual(await demo.lookup("demo_acme"), { ok: true, detail: { adapter: "demo" } });
  assert.deepEqual(await demo.lookup("npm_real_123"), { ok: false, detail: { adapter: "demo", reason: "not_found" } });
});

test("outside live payments the adapter is the demo one, whatever the lookup flag says (tests, devCode, public demo)", () => {
  const live = loadPassportConfig({ NERVIX_PASSPORT_NERVIXPAY_LOOKUP: "live" });
  assert.equal(nervixpayAccountsFor({}, live).kind, "demo");
  assert.equal(nervixpayAccountsFor({ ...LIVE_ENV, NODE_ENV: "test" }, live).kind, "demo");
  assert.equal(nervixpayAccountsFor({ ...LIVE_ENV, NERVIX_WORLD_SLICE: "1" }, live).kind, "demo");
});

test("with live payments the live lookup stays off (fails closed) unless NERVIX_PASSPORT_NERVIXPAY_LOOKUP=live", async () => {
  const off = nervixpayAccountsFor(LIVE_ENV, loadPassportConfig({}));
  assert.equal(off.kind, "unavailable");
  assert.deepEqual(await off.lookup("demo_acme"), { ok: false, detail: { adapter: "unavailable", reason: "lookup_unavailable" } });
  assert.equal(nervixpayAccountsFor(LIVE_ENV, loadPassportConfig({ NERVIX_PASSPORT_NERVIXPAY_LOOKUP: "live" }), { fetch: async () => ({}) }).kind, "live");
});

test("the live adapter looks the merchant up with the server token and maps the answer", async () => {
  const calls = [];
  const answers = { npm_ok: [200, { merchant: { id: "npm_ok" } }], npm_gone: [404, {}], npm_other: [200, { merchant: { id: "npm_someone_else" } }], npm_err: [500, {}] };
  const fetch = async (url, init) => {
    calls.push({ url, auth: init.headers.authorization, method: init.method, signal: Boolean(init.signal) });
    const [status, body] = answers[decodeURIComponent(url.split("/").pop())];
    return { status, ok: status === 200, json: async () => body };
  };
  const live = createLiveAccounts({ baseUrl: "https://pay.example.com/", agentToken: "tok_test_only", fetch });
  assert.deepEqual(await live.lookup("npm_ok"), { ok: true, detail: { adapter: "live" } });
  assert.deepEqual(await live.lookup("npm_gone"), { ok: false, detail: { adapter: "live", reason: "not_found" } });
  assert.deepEqual(await live.lookup("npm_other"), { ok: false, detail: { adapter: "live", reason: "id_mismatch" } });
  assert.deepEqual(await live.lookup("npm_err"), { ok: false, detail: { adapter: "live", reason: "lookup_failed" } });
  assert.deepEqual(calls[0], { url: "https://pay.example.com/api/v1/merchants/npm_ok", auth: "Bearer tok_test_only", method: "GET", signal: true });
  const throwing = createLiveAccounts({ baseUrl: "https://pay.example.com", agentToken: "t", fetch: async () => { throw new Error("ECONNRESET tok_test_only"); } });
  assert.deepEqual(await throwing.lookup("npm_ok"), { ok: false, detail: { adapter: "live", reason: "lookup_failed" } });
});

test("the live adapter needs its base URL and token", () => {
  assert.throws(() => createLiveAccounts({ baseUrl: "", agentToken: "t" }), /baseUrl and agentToken/);
});
