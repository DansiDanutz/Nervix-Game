import test from "node:test";
import assert from "node:assert/strict";
import { createStagingMerchantRead, STAGING_READ_ENV as K } from "../src/nervixpay.staging.mjs";

const owner = "usr_staging_merchant";
const merchant = "np_staging_merchant";
const key = "test_fixture_do_not_use";
const env = { DATABASE_URL: "postgres:///nervix_world_staging", [K.flag]: "1", [K.owner]: owner, [K.merchant]: merchant, [K.key]: key };
const valid = { merchant: { id: merchant, onboardingCompleted: true, blocked: false }, credential: { mode: "test", scopes: ["merchant:read"] } };

test("off by default and fail closed on partial config, public demo, live mode, or a non-staging database", () => {
  assert.equal(createStagingMerchantRead({}), null);
  for (const other of [
    { [K.flag]: "" }, { NERVIX_WORLD_PUBLIC_DEMO: "1" }, { NERVIXPAY_MODE: "live" },
    { NERVIXPAY_AGENT_TOKEN: "different_fixture" }, { DATABASE_URL: "postgres:///nervix_world" },
    { [K.key]: "" }, { [K.origin]: "https://not-nervixpay.example" },
  ]) assert.throws(() => createStagingMerchantRead({ ...env, ...other }), (e) => !e.message.includes(key));
});

test("only the bound World owner and merchant can trigger the documented read-only GET", async () => {
  const calls = [];
  const accounts = createStagingMerchantRead(env, { fetch: async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify(valid));
  } });
  assert.equal((await accounts.lookup(merchant, "usr_other")).ok, false);
  assert.equal((await accounts.lookup("demo_fallback", owner)).ok, false);
  assert.equal(calls.length, 0);
  assert.deepEqual(await accounts.lookup(merchant, owner), { ok: true, detail: { adapter: "staging_merchant_read" } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://nervixpay.live/api/v1/merchant");
  assert.equal(calls[0].options.method, "GET");
  assert.equal(calls[0].options.redirect, "error");
  assert.equal(calls[0].options.headers.authorization, `Bearer ${key}`);
});

test("rejects mismatched, suspended, incomplete, live, or over-scoped provider responses", async () => {
  for (const reply of [
    { ...valid, merchant: { ...valid.merchant, id: "another" } },
    { ...valid, merchant: { ...valid.merchant, blocked: true } },
    { ...valid, merchant: { ...valid.merchant, onboardingCompleted: false } },
    { ...valid, credential: { ...valid.credential, mode: "live" } },
    { ...valid, credential: { ...valid.credential, scopes: ["merchant:read", "payment_links:write"] } },
  ]) {
    const accounts = createStagingMerchantRead(env, { fetch: async () => new Response(JSON.stringify(reply)) });
    assert.equal((await accounts.lookup(merchant, owner)).ok, false);
  }
  for (const fetch of [async () => { throw Error(key); }, async () => new Response(key, { status: 401 })]) {
    const accounts = createStagingMerchantRead(env, { fetch });
    const output = await accounts.lookup(merchant, owner);
    assert.equal(output.ok, false);
    assert.ok(!JSON.stringify(output).includes(key));
  }
});
