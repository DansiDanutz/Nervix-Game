/**
 * M4 draft, publish and unpublish over HTTP (plan 2.2, T7, T22): a pending
 * merchant drafts but cannot publish; publishing needs a verified merchant
 * (the approved Business Passport), a merchant membership and the plot hold;
 * another user's publish is 403; a revoked passport closes the shop; a
 * merchant membership grant creates the pending merchant record.
 */
import assert from "node:assert/strict";

import { deedHarness } from "./helpers/deed-harness.mjs";

const h = deedHarness("nervix_world_m4p");
const path = (propertyId, action) => `/houses/${propertyId}/${action}`;
const errorOf = (r) => [r.status, r.body.error];

h.it("a pending merchant writes the draft (name, address, welcome, interior) but cannot publish", async () => {
  const m = await h.newMember("draft");
  const propertyId = (await h.hold(m, "slot-12")).body.house.propertyId;
  const saved = await h.call("PATCH", path(propertyId, "draft"), m.key, { name: "Draft Lamps", slug: "draft-lamps", welcome: "Opening soon", decor: { theme: "gallery", accent: "#336699" } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.house.slug, "draft-lamps");
  assert.deepEqual(saved.body.profile, { welcome: "Opening soon", decor: { theme: "gallery", accent: "#336699" } });
  assert.equal((await h.sql("SELECT name FROM merchants WHERE id = $1", [m.merchantId]))[0].name, "Draft Lamps");
  assert.deepEqual(errorOf(await h.call("POST", path(propertyId, "publish"), m.key, {})), [403, "unverified_merchant"]);
  // Bad input is refused, never repaired; a body cannot set the stage.
  assert.deepEqual(errorOf(await h.call("PATCH", path(propertyId, "draft"), m.key, { slug: "Bad Slug" })), [400, "invalid_slug"]);
  assert.deepEqual(errorOf(await h.call("PATCH", path(propertyId, "draft"), m.key, { name: "<b>x</b>" })), [400, "invalid_profile"]);
  assert.deepEqual(errorOf(await h.call("PATCH", path(propertyId, "draft"), m.key, { stage: "open" })), [400, "invalid_profile"]);
  assert.equal((await h.sql("SELECT stage FROM properties WHERE id = $1", [propertyId]))[0].stage, "construction");
});

h.it("an address another house uses is 409 slug_taken; another member cannot touch my draft", async () => {
  const a = await h.newMember("slugA");
  const b = await h.newMember("slugB");
  const pa = (await h.hold(a, "slot-13")).body.house.propertyId;
  const pb = (await h.hold(b, "slot-14")).body.house.propertyId;
  assert.equal((await h.call("PATCH", path(pa, "draft"), a.key, { slug: "corner-shop" })).status, 200);
  assert.deepEqual(errorOf(await h.call("PATCH", path(pb, "draft"), b.key, { slug: "corner-shop" })), [409, "slug_taken"]);
  assert.deepEqual(errorOf(await h.call("PATCH", path(pa, "draft"), b.key, { welcome: "mine now" })), [403, "cross_owner"]);
  assert.equal((await h.call("POST", path(pa, "publish"), b.key, {})).status, 403);
  assert.equal((await h.call("PATCH", path(pa, "draft"), null, { welcome: "x" })).status, 401);
});

h.it("approved passport + membership + live hold: the owner opens the shop; the plot becomes the house's for good", async () => {
  const m = await h.newMember("opener");
  const propertyId = await h.readyToPublish(m, "slot-15");
  // Another verified merchant member: still not their house.
  const stranger = await h.newMember("rival");
  await h.sql("UPDATE merchants SET verified_at = now() WHERE id = $1", [stranger.merchantId]);
  assert.deepEqual(errorOf(await h.call("POST", path(propertyId, "publish"), stranger.key, {})), [403, "cross_owner"]);
  const opened = await h.call("POST", path(propertyId, "publish"), m.key, { stage: "closed", publishedBy: "someone" });
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  assert.deepEqual([opened.body.house.stage, opened.body.house.publishedBy, opened.body.house.slug], ["open", m.owner, "shop-opener"]);
  assert.equal((await h.sql("SELECT count(*)::int AS n FROM plot_holds WHERE property_id = $1", [propertyId]))[0].n, 0);
  const listed = (await h.world()).find((x) => x.propertyId === propertyId);
  assert.deepEqual([listed.stage, listed.merchantName, listed.verified, listed.slug], ["open", "Shop opener", true, "shop-opener"]);
  const link = await h.call("GET", "/world/houses/shop-opener");
  assert.deepEqual([link.status, link.body.house.propertyId], [200, propertyId]);
  assert.deepEqual(errorOf(await h.call("GET", "/world/houses/no-such-shop")), [404, "unknown_house"]);
  // A visitor may enter the open shop.
  await h.newUser("visitor", { member: false });
  assert.equal((await h.call("GET", `/houses/${propertyId}`, "visitor")).status, 200);
  // An open house is edited live (authorizeHouseEdit), never as a draft (T7).
  assert.deepEqual(errorOf(await h.call("PATCH", path(propertyId, "draft"), m.key, { welcome: "x" })), [403, "house_open"]);
  assert.equal((await h.call("PATCH", path(propertyId, "profile"), m.key, { welcome: "Open!" })).status, 200);

  // Unpublish closes it; publishing again needs no new hold: the plot is permanent now.
  const closed = await h.call("POST", path(propertyId, "unpublish"), m.key, {});
  assert.deepEqual([closed.status, closed.body.house.stage], [200, "closed"]);
  assert.ok(!(await h.world()).some((x) => x.propertyId === propertyId));
  assert.deepEqual(errorOf(await h.call("GET", "/world/houses/shop-opener")), [404, "unknown_house"]);
  assert.equal((await h.call("POST", path(propertyId, "publish"), m.key, {})).body.house.stage, "open");
});

h.it("publishing needs the hold: an expired hold refuses with hold_expired, a released one with plot_required", async () => {
  const m = await h.newMember("expiring");
  const propertyId = await h.readyToPublish(m, "slot-16");
  await h.expireHold("slot-16");
  assert.deepEqual(errorOf(await h.call("POST", path(propertyId, "publish"), m.key, {})), [403, "hold_expired"]);
  assert.deepEqual((await h.deed(m)).publishBlocker, "plot_required", "the deed read sweeps the expired hold");
  assert.deepEqual(errorOf(await h.call("POST", path(propertyId, "publish"), m.key, {})), [403, "plot_required"]);
  // The same plot is on cooldown for this member (no renewing the window); once it has passed they may hold it again.
  assert.deepEqual(errorOf(await h.hold(m, "slot-16")), [409, "hold_cooldown"]);
  await h.sql("UPDATE plot_hold_cooldowns SET until = now() - interval '1 second' WHERE user_id = $1", [m.owner]);
  assert.equal((await h.hold(m, "slot-16")).status, 200);
  assert.equal((await h.deed(m)).publishBlocker, null);
  assert.equal((await h.call("POST", path(propertyId, "publish"), m.key, {})).status, 200);
});

h.it("a verified merchant whose membership ended cannot publish, but may still close; nobody else may close", async () => {
  const m = await h.newMember("unpaid");
  const propertyId = await h.readyToPublish(m, "slot-17");
  await h.sql("UPDATE entitlements SET revoked_at = now() WHERE user_id = $1", [m.owner]);
  assert.deepEqual(errorOf(await h.call("POST", path(propertyId, "publish"), m.key, {})), [403, "insufficient_level"]);
  const closed = await h.call("POST", path(propertyId, "unpublish"), m.key, {});
  assert.deepEqual([closed.status, closed.body.house.stage], [200, "construction"], "closing a house that is not open leaves it as it is");
  assert.deepEqual(errorOf(await h.call("POST", path(propertyId, "unpublish"), "stranger", {})), [403, "not_merchant"]);
  assert.deepEqual(errorOf(await h.call("POST", path(propertyId, "unpublish"), null, {})), [401, "unauthorized"]);
});

h.it("a revoked passport closes the open shop (suspension revokes it), audited", async () => {
  const m = await h.newMember("revoked");
  const propertyId = await h.readyToPublish(m, "slot-18");
  assert.equal((await h.call("POST", path(propertyId, "publish"), m.key, {})).status, 200);
  assert.equal((await h.call("POST", `/admin/merchants/${m.merchantId}/suspend`, "admin", {})).status, 200);
  assert.equal((await h.passportRow(m)).status, "revoked");
  assert.deepEqual((await h.sql("SELECT stage, published FROM properties WHERE id = $1", [propertyId]))[0], { stage: "closed", published: false });
  const audit = await h.sql("SELECT detail FROM audit_events WHERE action = 'house.close' AND subject = $1", [propertyId]);
  assert.deepEqual(audit.map((a) => a.detail.cause), ["passport_revoked"]);
  assert.ok(!(await h.world()).some((x) => x.propertyId === propertyId));
});

h.it("a merchant membership grant creates the member's pending merchant record once; a creator grant does not", async () => {
  const buyer = await h.newUser("granted", { member: false });
  const trial = await h.call("POST", "/memberships/trial", "granted", { plan: "merchant" });
  assert.equal(trial.status, 200, JSON.stringify(trial.body));
  const rows = await h.sql("SELECT id, status, created_via, name FROM merchants WHERE owner_id = $1", [buyer]);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].status, rows[0].created_via, rows[0].name], ["pending", "membership", buyer]);
  assert.match(rows[0].id, /^mer_[0-9a-f]{12}$/);
  // The new member passes the hold authority at once (every street plot is taken by earlier tests here: 409, not 403).
  assert.deepEqual(errorOf(await h.hold({ key: "granted" }, "slot-13")), [409, "plot_held"]);
  assert.equal((await h.call("GET", "/me/deed", "granted")).body.merchant.status, "pending");

  const creator = await h.newUser("creatoronly", { member: false });
  assert.equal((await h.call("POST", "/memberships/trial", "creatoronly", { plan: "creator" })).status, 200);
  assert.equal((await h.sql("SELECT count(*)::int AS n FROM merchants WHERE owner_id = $1", [creator]))[0].n, 0);

  const existing = await h.newMember("hasone", { member: false });
  assert.equal((await h.call("POST", "/memberships/trial", "hasone", { plan: "merchant" })).status, 200);
  assert.deepEqual((await h.sql("SELECT id FROM merchants WHERE owner_id = $1", [existing.owner])).map((r) => r.id), [existing.merchantId]);
});
