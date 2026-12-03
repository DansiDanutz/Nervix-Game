import assert from "node:assert/strict";
import { passportHarness } from "./helpers/passport-harness.mjs";

const h = passportHarness({ prefix: "nervix_world_guest", env: {
  NERVIX_WORLD_GUEST_HOUSE_PLOTS: "slot-14,slot-15",
  NERVIX_PLOT_HOLD_BURST: "100",
  NERVIX_SHOP_STANDING_SWEEP_SECONDS: "0",
} });

h.it("a free guest places one visible, locked house and opens that same house only after the merchant gates", async () => {
  const key = "guest";
  const owner = await h.newUser(key, { member: false });
  const guest = { key, owner, host: "guest.shop.example.com" };
  const hold = (plot, user = key) => h.call("POST", `/plots/${plot}/hold`, user, {});
  const deed = () => h.call("GET", "/me/deed", key);
  assert.deepEqual((await deed()).body.guestPlots, ["slot-14", "slot-15"]);
  assert.equal((await hold("slot-16")).status, 403);
  const held = await hold("slot-14");
  assert.equal(held.status, 200, JSON.stringify(held.body));
  assert.equal((await hold("slot-15")).body.error, "already_holding");
  const { propertyId, slug } = held.body.house;
  const merchantId = (await deed()).body.merchant.id;
  assert.equal((await hold("slot-14")).body.hold.expiresAt, held.body.hold.expiresAt, "same hold is never renewed");
  assert.equal((await h.sql("SELECT id FROM entitlements WHERE user_id = $1", [owner])).length, 0);
  assert.equal((await h.sql("SELECT id FROM properties WHERE owner_id = $1", [owner])).length, 1);
  const publicPreview = (await h.call("GET", "/world/houses")).body.houses.find((house) => house.propertyId === propertyId);
  assert.deepEqual([publicPreview.stage, publicPreview.merchantName, publicPreview.slug], ["construction", null, null]);
  assert.equal((await h.call("GET", `/world/houses/${slug}`)).status, 404);
  assert.equal((await h.call("GET", `/houses/${propertyId}`, "stranger")).body.error, "unknown_house");
  assert.equal((await h.call("PATCH", `/houses/${propertyId}/draft`, key, { welcome: "Opening soon" })).status, 200);
  assert.equal((await h.call("PATCH", `/houses/${propertyId}/draft`, "stranger", { welcome: "not mine" })).status, 403);
  const publish = () => h.call("POST", `/houses/${propertyId}/publish`, key, {});
  assert.equal((await publish()).body.error, "insufficient_level");
  assert.equal((await h.call("POST", "/memberships/trial", key, { plan: "merchant" })).status, 200);
  assert.equal((await publish()).body.error, "unverified_merchant");
  await h.sql("INSERT INTO builders (id, owner_id, name, merchant_id) VALUES ('bld_guest', $1, 'Guest shop', $2)", [owner, merchantId]);
  await h.sql(`INSERT INTO builder_offerings (id, builder_id, name, description, price_minor, currency, active)
                VALUES ('off_guest_1', 'bld_guest', 'Template', 'A digital template', 500, 'USDC', true)`);
  await h.completePassport({ ...guest, merchantId });
  assert.equal((await h.approve({ ...guest, merchantId })).status, 200);
  assert.equal((await publish()).body.house.stage, "open");
  assert.equal((await h.call("GET", `/world/houses/${slug}`)).body.house.propertyId, propertyId);
  assert.equal((await h.call("GET", `/houses/${propertyId}`, "stranger")).status, 200);
});

h.it("an unverified or incomplete visitor cannot occupy a preview plot", async () => {
  for (const [key, column] of [["pending_email", "email_verified"], ["pending_profile", "profile_completed"]]) {
    const owner = await h.newUser(key, { member: false });
    await h.sql(`UPDATE users SET ${column} = false WHERE id = $1`, [owner]);
    assert.equal((await h.call("POST", "/plots/slot-14/hold", key, {})).status, 403);
    assert.equal((await h.sql("SELECT id FROM merchants WHERE owner_id = $1", [owner])).length, 0);
  }
  assert.equal((await h.call("POST", "/plots/slot-14/hold", null, {})).status, 401);
});

h.it("a preview expires and keeps its draft without keeping the street plot", async () => {
  const key = "temporary";
  const owner = await h.newUser(key, { member: false });
  const held = await h.call("POST", "/plots/slot-15/hold", key, {});
  assert.equal(held.status, 200);
  const { propertyId } = held.body.house;
  const greeting = "Still in the draft";
  assert.equal((await h.call("PATCH", `/houses/${propertyId}/draft`, key, { welcome: greeting })).status, 200);
  await h.sql("UPDATE plot_holds SET expires_at = now() - interval '1 minute' WHERE user_id = $1", [owner]);
  const { body } = await h.call("GET", "/me/deed", key);
  assert.equal(body.house.plotId, null);
  assert.equal(body.house.propertyId, propertyId);
  assert.equal(body.profile.welcome, greeting);
  assert.equal((await h.call("POST", "/plots/slot-15/hold", key, {})).body.error, "hold_cooldown");
  assert.ok(!(await h.call("GET", "/world/houses")).body.houses.some((house) => house.propertyId === propertyId));
});
