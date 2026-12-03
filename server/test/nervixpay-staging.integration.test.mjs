import assert from "node:assert/strict";
import { passportHarness, passportPath, userOf } from "./helpers/passport-harness.mjs";
import { recheckDuePassports } from "../src/passport-checks.mjs";
import { passportDepsOf } from "../src/routes/passport-context.mjs";

const owner = "stagingowner";
const testMerchantId = "nervixpay_test_profile";
const secret = "local_fixture_not_a_secret";
const calls = [];
let credentialActive = true;
const h = passportHarness({
  prefix: "nervix_world_staging_passport",
  env: {
    NERVIX_WORLD_STAGING_MERCHANT_READ: "1",
    NERVIX_WORLD_STAGING_OWNER_ID: userOf(owner),
    NERVIX_WORLD_STAGING_MERCHANT_ID: testMerchantId,
    NERVIX_WORLD_STAGING_MERCHANT_READ_KEY: secret,
  },
  stagingMerchantFetch: async (url, request) => {
    calls.push({ url, method: request.method, authorization: request.headers.authorization });
    if (!credentialActive) return new Response("denied", { status: 401 });
    return new Response(JSON.stringify({
      merchant: { id: testMerchantId, onboardingCompleted: true, blocked: false, walletAddress: "not_public" },
      credential: { mode: "test", scopes: ["merchant:read"] },
    }));
  },
});

h.it("a World passport verifies only its bound test merchant, and revocation closes the shop without using payments", async () => {
  const pilot = await h.newMerchant(owner);
  const other = await h.newMerchant("other");
  assert.equal(h.ctx.db.payments, null);
  const refused = await h.call("POST", passportPath(other, "nervixpay"), other.key, { nervixpayMerchantId: testMerchantId });
  assert.equal(refused.status, 422, JSON.stringify(refused.body));
  assert.equal(calls.length, 0, "another World owner never sends the credential");
  const notApproved = await h.call("POST", passportPath(pilot, "nervixpay"), owner, { nervixpayMerchantId: "demo_fallback" });
  assert.equal(notApproved.status, 422);
  assert.equal(calls.length, 0, "the connected owner cannot fall back to a canned identity");

  const { checked } = await h.completePassport(pilot, { nervixpay: testMerchantId });
  assert.equal(checked.body.passport.status, "ready");
  assert.equal(calls.length, 2, "proof also runs on the Passport check");
  assert.ok(calls.every((c) => c.url.endsWith("/api/v1/merchant") && c.method === "GET" && c.authorization === `Bearer ${secret}`));
  assert.ok(!JSON.stringify(checked.body).includes(secret));
  assert.ok(!JSON.stringify(checked.body).includes("not_public"));
  assert.equal((await h.approve(pilot)).status, 200);
  assert.equal((await h.call("POST", `/houses/${pilot.propertyId}/publish`, owner, {})).body.house.stage, "open");

  credentialActive = false;
  h.clock.now += 25 * 60 * 60 * 1000;
  await recheckDuePassports(passportDepsOf(h.ctx));
  assert.equal((await h.passportRow(pilot)).status, "revoked");
  const after = await h.sql("SELECT stage, published FROM properties WHERE id = $1", [pilot.propertyId]);
  assert.deepEqual(after, [{ stage: "closed", published: false }]);
});
