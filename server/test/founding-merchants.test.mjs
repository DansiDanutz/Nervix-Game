import test from "node:test";
import assert from "node:assert/strict";
import { foundingMerchants, pilotProof } from "../src/founding-merchants.mjs";
import { LEVELS, resolveLevel } from "../src/entitlement.mjs";
import { standingLapse } from "../src/routes/shop-standing.mjs";

const owner = "usr_founding_test";
const payId = "merchant_beta";
const env = { NERVIX_WORLD_FOUNDING_MERCHANTS: JSON.stringify([[owner, payId]]) };
const approved = { id: owner, emailVerified: true, profileCompleted: true, foundingMerchant: true };

test("pilot grants build only to a verified, completed World profile without changing ordinary accounts", () => {
  assert.equal(resolveLevel({ user: approved }), LEVELS.BUILD);
  assert.equal(resolveLevel({ user: { ...approved, emailVerified: false } }), LEVELS.BROWSE);
  assert.equal(resolveLevel({ user: { ...approved, profileCompleted: false } }), LEVELS.EXPLORE);
  assert.equal(resolveLevel({ user: { ...approved, foundingMerchant: false } }), LEVELS.BROWSE);
});

test("pilot config is opt-in and one-to-one; malformed settings never partially grant access", () => {
  assert.equal(foundingMerchants({}).has(owner), false);
  assert.equal(foundingMerchants(env).get(owner), payId);
  for (const raw of ["{", "{}", JSON.stringify([[owner, payId], [owner, "other"]]), JSON.stringify([[owner, payId], ["usr_other", payId]])]) {
    assert.throws(() => foundingMerchants({ NERVIX_WORLD_FOUNDING_MERCHANTS: raw }), /NERVIX_WORLD_FOUNDING_MERCHANTS/);
  }
  assert.equal(foundingMerchants({ ...env, NERVIX_WORLD_PUBLIC_DEMO: "1" }).has(owner), false);
});

test("only the bound World owner can prove a reserved NervixPay ID", () => {
  const pilot = foundingMerchants(env);
  assert.equal(pilotProof(pilot, owner, payId)?.ok, true);
  assert.equal(pilotProof(pilot, "usr_other", payId)?.ok, false);
  assert.equal(pilotProof(pilot, owner, "different"), null);
});

test("an eligible shop still needs an approved passport and a current offer; removal closes an unsubscribed shop", () => {
  const standing = { pilotBuild: true, passport: { merchantId: "mer_a", status: "approved" }, offer: { ok: true } };
  assert.equal(standingLapse(standing, "mer_a"), null);
  assert.equal(standingLapse({ ...standing, passport: null }, "mer_a"), "passport_required");
  assert.equal(standingLapse({ ...standing, offer: null }, "mer_a"), "offer_unqualified");
  assert.equal(standingLapse({ ...standing, pilotBuild: false }, "mer_a"), "membership_lapsed");
});
