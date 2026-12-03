import assert from "node:assert/strict";
import { passportHarness, userOf, passportPath } from "./helpers/passport-harness.mjs";
import { closeLapsedShops } from "../src/routes/shop-standing.mjs";

const key = "founding";
const payId = "nervixpay_pilot_one";
const claim = "/me/deed/founding-merchant";
const h = passportHarness({ prefix: "nervix_world_founding", env: {
  NERVIX_WORLD_FOUNDING_MERCHANTS: JSON.stringify([[userOf(key), payId], [userOf("existing"), "nervixpay_pilot_two"], [userOf("unverified"), "nervixpay_pilot_three"]]),
} });

h.it("a verified invite can claim and open one free house, but only with its bound account and approved Passport", async () => {
  const owner = await h.newUser(key, { member: false });
  await h.newUser("unverified", { member: false });
  await h.sql("UPDATE users SET email_verified = false WHERE id = $1", [userOf("unverified")]);
  assert.equal((await h.call("POST", claim)).status, 401);
  assert.equal((await h.call("POST", claim, "unverified")).status, 403);
  assert.equal((await h.call("POST", claim, "stranger", { userId: owner, foundingMerchant: true })).status, 403);

  const entitled = await h.call("GET", "/me", key);
  assert.equal(entitled.body.level, "build");
  assert.equal(entitled.body.subscription.active, false);
  assert.equal((await h.call("GET", "/me/deed", key)).body.foundingMerchant, true);
  assert.equal((await h.call("GET", "/me/deed", key)).body.merchant, null);

  const claims = await Promise.all([h.call("POST", claim, key), h.call("POST", claim, key)]);
  assert.deepEqual(claims.map((r) => r.status), [200, 200]);
  const rows = await h.sql("SELECT id, status FROM merchants WHERE owner_id = $1", [owner]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "pending");
  assert.equal((await h.sql("SELECT id FROM entitlements WHERE user_id = $1", [owner])).length, 0);
  assert.equal((await h.sql("SELECT id FROM audit_events WHERE actor_id = $1 AND action = 'merchant.founding_claim'", [owner])).length, 1);

  const merchantId = rows[0].id;
  const m = { key, owner, merchantId, host: "founding.shop.example.com" };
  const existing = await h.newMerchant("existing");
  assert.equal((await h.call("POST", claim, existing.key)).status, 200);
  assert.deepEqual(await h.sql("SELECT id FROM merchants WHERE owner_id = $1", [existing.owner]), [{ id: existing.merchantId }]);
  assert.equal((await h.call("POST", passportPath(existing, "nervixpay"), existing.key, { nervixpayMerchantId: payId })).status, 422);

  const held = await h.call("POST", "/plots/slot-14/hold", key, {});
  assert.equal(held.status, 200, JSON.stringify(held.body));
  const propertyId = held.body.house.propertyId;
  const publish = `/houses/${propertyId}/publish`;
  assert.equal((await h.call("POST", publish, key)).status, 403);
  assert.equal((await h.call("POST", publish, "stranger")).status, 403);

  await h.sql("INSERT INTO builders (id, owner_id, name, merchant_id) VALUES ('bld_founding', $1, 'Founding shop', $2)", [owner, merchantId]);
  await h.sql(`INSERT INTO builder_offerings (id, builder_id, name, description, price_minor, currency, active)
                VALUES ('off_founding_1', 'bld_founding', 'Template', 'A digital template', 500, 'USDC', true)`);
  await h.completePassport(m, { nervixpay: "demo_wrong" });
  assert.equal((await h.approve(m)).status, 200);
  // A different, otherwise approved Passport must not satisfy the free grant.
  assert.equal((await h.call("POST", publish, key)).body.error, "pilot_account_mismatch");
  h.clock.now += 60_000;
  await h.completePassport(m, { nervixpay: payId });
  assert.equal((await h.approve(m)).status, 200);

  const opened = await h.call("POST", publish, key);
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  assert.equal(opened.body.house.stage, "open");
  assert.deepEqual(await closeLapsedShops(h.ctx), []);
  assert.equal((await h.call("POST", "/plots/slot-15/hold", key, {})).body.error, "already_housed");

  // Removing the grant leaves the existing house intact but closes its public storefront.
  assert.deepEqual(await closeLapsedShops({ ...h.ctx, foundingMerchants: new Map() }), [propertyId]);
  assert.deepEqual(await h.sql("SELECT stage, published FROM properties WHERE id = $1", [propertyId]), [{ stage: "closed", published: false }]);
});
