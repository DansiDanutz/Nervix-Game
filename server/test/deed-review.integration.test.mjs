/**
 * Adversarial review of M4: each test states a rule the plan requires and
 * failed before its fix (R1-R9 in docs/evidence/m4/README.md).
 */
import assert from "node:assert/strict";

import { deedHarness } from "./helpers/deed-harness.mjs";

const h = deedHarness("nervix_world_m4r");
const path = (propertyId, action) => `/houses/${propertyId}/${action}`;
const errorOf = (r) => [r.status, r.body.error];

/** A member whose passport is approved (merchant verified) but who holds no plot. */
async function approvedWithoutHold(key) {
  const m = await h.newMember(key);
  await h.completePassport(m);
  const approved = await h.approve(m);
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  return m;
}

h.it("R1 publishing needs a plot hold: a house from POST /businesses (no hold) must not open", async () => {
  const m = await approvedWithoutHold("nohold");
  const made = await h.call("POST", "/businesses", m.key, { businessType: "merchant" });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const propertyId = made.body.property.id;
  assert.equal((await h.sql("SELECT count(*)::int AS n FROM plot_holds WHERE user_id = $1", [m.owner]))[0].n, 0);
  const opened = await h.call("POST", path(propertyId, "publish"), m.key, {});
  assert.equal(opened.status, 403, `opened without any hold: ${JSON.stringify(opened.body)}`);
});

h.it("R2 provisioning never takes a contract street plot without a hold", async () => {
  // Occupy the non-street merchant plots, as on a busy database.
  const { rows } = await h.pool.query("SELECT id FROM plots pl WHERE NOT street AND NOT EXISTS (SELECT 1 FROM properties p WHERE p.plot_id = pl.id OR p.slot_id = pl.id)");
  for (const [i, r] of rows.entries()) {
    const u = await h.newUser(`filler${i}`, { member: false });
    await h.pool.query(`INSERT INTO properties (id, owner_id, plot_id, slot_id, district, template, address, published)
      VALUES ($1, $2, $3, $3, 'merchant-quarter', 'merchant_house', $3, false)`, [`prop_fill_${i}`, u, r.id]);
  }
  const m = await approvedWithoutHold("sniper");
  const made = await h.call("POST", "/businesses", m.key, { businessType: "merchant" });
  const onStreet = await h.sql(
    "SELECT p.plot_id FROM properties p JOIN plots pl ON pl.id = p.plot_id WHERE pl.street AND p.owner_id = $1", [m.owner]);
  assert.deepEqual(onStreet, [], `provisioning took street plot ${onStreet[0]?.plot_id} with no hold (${made.status})`);
  assert.notEqual(made.status, 200, "no free non-street plot: provisioning is refused, not moved to the street");
  for (const r of rows.entries()) await h.sql("DELETE FROM properties WHERE id = $1", [`prop_fill_${r[0]}`]);
});

h.it("R1b a provisioned, never-opened house moves onto the street plot its owner holds, then opens", async () => {
  const m = await approvedWithoutHold("mover");
  const made = await h.call("POST", "/businesses", m.key, { businessType: "merchant" });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const propertyId = made.body.property.id;
  const oldPlot = (await h.sql("SELECT plot_id FROM properties WHERE id = $1", [propertyId]))[0].plot_id;
  const held = await h.hold(m, "slot-17");
  assert.deepEqual([held.status, held.body.house?.propertyId, held.body.house?.plotId], [200, propertyId, "slot-17"], JSON.stringify(held.body));
  assert.equal((await h.sql("SELECT count(*)::int AS n FROM properties WHERE plot_id = $1", [oldPlot]))[0].n, 0, "the old plot is freed");
  const opened = await h.call("POST", path(propertyId, "publish"), m.key, {});
  assert.deepEqual([opened.status, opened.body.house?.stage], [200, "open"], JSON.stringify(opened.body));
  // An opened house is placed for good: it never moves to another plot.
  assert.equal((await h.call("POST", path(propertyId, "unpublish"), m.key, {})).status, 200);
  assert.deepEqual(errorOf(await h.hold(m, "slot-18")), [409, "already_housed"]);
});

h.it("R3 the owner can always close their own shop (offer listing deactivated)", async () => {
  const m = await h.newMember("closer");
  const propertyId = await h.readyToPublish(m, "slot-16");
  assert.equal((await h.call("POST", path(propertyId, "publish"), m.key, {})).status, 200);
  await h.sql("UPDATE builder_offerings SET active = false WHERE id = $1", [`off_${m.key}_1`]);
  const closed = await h.call("POST", path(propertyId, "unpublish"), m.key, {});
  assert.equal(closed.status, 200, `owner cannot close: ${JSON.stringify(closed.body)}`);
});

h.it("R4 the draft cannot feature another house's listing (checkFeaturedListings)", async () => {
  const a = await h.newMember("feat");
  await h.newMember("featother");
  const propertyId = (await h.hold(a, "slot-13")).body.house.propertyId;
  const r = await h.call("PATCH", path(propertyId, "draft"), a.key, { display: { featuredListingIds: ["off_featother_1"] } });
  const stored = await h.sql("SELECT display FROM house_profiles WHERE property_id = $1", [propertyId]).catch((e) => [{ err: e.message }]);
  assert.deepEqual([r.status, r.body.error], [400, "invalid_profile"], `foreign featured listing saved: ${JSON.stringify(stored)}`);
  assert.equal((await h.call("PATCH", path(propertyId, "draft"), a.key, { display: { featuredListingIds: ["off_feat_1"] } })).status, 200, "its own listing may be featured");
  assert.equal((await h.release(a, "slot-13")).status, 200);
});

h.it("R5 an unvetted owner-chosen address is not published for a construction site", async () => {
  const m = await h.newMember("leak");
  const propertyId = (await h.hold(m, "slot-14")).body.house.propertyId;
  assert.equal((await h.call("PATCH", path(propertyId, "draft"), m.key, { slug: "free-crypto-at-evil-example" })).status, 200);
  const site = (await h.world()).find((x) => x.propertyId === propertyId);
  assert.equal(site.merchantName, null);
  assert.equal(site.slug, null, `unvetted slug is public: ${site.slug}`);
  assert.equal((await h.call("GET", "/world/houses/free-crypto-at-evil-example")).status, 404, "a construction slug does not resolve");
  assert.equal((await h.deed(m)).house.slug, "free-crypto-at-evil-example", "the owner still sees their own draft address");
  assert.equal((await h.release(m, "slot-14")).status, 200);
});

h.it("R6 release (or expiry) and hold again do not renew the window: the same plot is on cooldown for that member", async () => {
  const m = await h.newMember("renew");
  const other = await h.newMember("renewrival");
  assert.equal((await h.hold(m, "slot-15")).status, 200);
  await h.sql("UPDATE plot_holds SET expires_at = now() + interval '1 minute' WHERE plot_id = 'slot-15'");
  assert.equal((await h.release(m, "slot-15")).status, 200);
  assert.deepEqual(errorOf(await h.hold(m, "slot-15")), [409, "hold_cooldown"]);
  // Another member may take it at once; after expiry the first holder is on cooldown too.
  assert.equal((await h.hold(other, "slot-15")).status, 200);
  await h.expireHold("slot-15");
  assert.deepEqual(errorOf(await h.hold(other, "slot-15")), [409, "hold_cooldown"]);
  const until = (await h.sql("SELECT until - now() AS left FROM plot_hold_cooldowns WHERE plot_id = 'slot-15' AND user_id = $1", [other.owner]))[0];
  assert.ok(until, "the expiry recorded a cooldown");
  // Once the cooldown has passed, the member may hold that plot again (if free).
  await h.sql("UPDATE plot_hold_cooldowns SET until = now() - interval '1 second' WHERE user_id = $1", [m.owner]);
  assert.equal((await h.hold(m, "slot-15")).status, 200);
  assert.equal((await h.release(m, "slot-15")).status, 200);
});

h.it("R3b an open shop whose membership lapses or whose offer stops qualifying is closed by the standing sweep", async () => {
  const a = await h.newMember("lapse");
  const b = await h.newMember("offerless");
  const pa = await h.readyToPublish(a, "slot-12");
  const pb = await h.readyToPublish(b, "slot-18");
  for (const [m, p] of [[a, pa], [b, pb]]) assert.equal((await h.call("POST", path(p, "publish"), m.key, {})).status, 200);
  assert.ok((await h.world()).some((x) => x.propertyId === pa));
  await h.sql("UPDATE entitlements SET revoked_at = now() WHERE user_id = $1", [a.owner]);
  await h.sql("UPDATE builder_offerings SET active = false WHERE id = $1", [`off_${b.key}_1`]);
  const shown = (await h.world()).map((x) => x.propertyId);
  assert.ok(!shown.includes(pa) && !shown.includes(pb), "lapsed shops leave the street");
  const rows = await h.sql("SELECT id, stage FROM properties WHERE id = ANY($1) ORDER BY id", [[pa, pb]]);
  assert.deepEqual(rows.map((r) => r.stage), ["closed", "closed"]);
  const causes = await h.sql("SELECT subject, detail->>'cause' AS cause FROM audit_events WHERE action = 'house.close' AND subject = ANY($1) ORDER BY subject", [[pa, pb]]);
  assert.deepEqual(causes.map((c) => c.cause).sort(), ["membership_lapsed", "offer_unqualified"]);
  // The lapsed owner cannot reopen until the membership is back.
  assert.equal((await h.call("POST", path(pa, "publish"), a.key, {})).status, 403);
});

h.it("R7 an expired hold row locked by another transaction still frees the plot for the next member", async () => {
  const a = await h.newMember("lockedold");
  const b = await h.newMember("lockednew");
  assert.equal((await h.hold(a, "slot-13")).status, 200);
  await h.expireHold("slot-13");
  const blocker = await h.pool.connect();
  try {
    await blocker.query("BEGIN");
    await blocker.query("SELECT * FROM plot_holds WHERE plot_id = 'slot-13' FOR UPDATE");
    const racing = h.hold(b, "slot-13");
    await new Promise((resolve) => setTimeout(resolve, 300));
    await blocker.query("COMMIT");
    const r = await racing;
    assert.equal(r.status, 200, `expired hold misreported: ${JSON.stringify(r.body)}`);
  } finally {
    blocker.release();
  }
  assert.equal((await h.release(b, "slot-13")).status, 200);
});

h.it("R9 after approval the shop name and address are locked to what the admin approved", async () => {
  const m = await h.newMember("renamer");
  const propertyId = await h.readyToPublish(m, "slot-14");
  assert.deepEqual(errorOf(await h.call("PATCH", path(propertyId, "draft"), m.key, { name: "Totally Different" })), [409, "name_locked"]);
  assert.deepEqual(errorOf(await h.call("PATCH", path(propertyId, "draft"), m.key, { slug: "totally-different" })), [409, "name_locked"]);
  assert.equal((await h.sql("SELECT name FROM merchants WHERE id = $1", [m.merchantId]))[0].name, `Shop ${m.key}`);
  // The rest of the draft stays editable.
  assert.equal((await h.call("PATCH", path(propertyId, "draft"), m.key, { welcome: "Still welcome" })).status, 200);
});
