/**
 * Starting-version walkthrough gaps (B1, B2, B4), on the deed harness: a new
 * member whose merchant record came from the membership grant (created_via
 * 'membership', named after the member's display name), with no catalogue and
 * no house, the way sign-up leaves them.
 *
 * B1 a pending merchant with a membership may build a draft catalogue, so the
 *    passport's offer step has a listing; drafts stay hidden from everyone else.
 * B2 provisioning never puts a deed-flow merchant on a plot: the hold does.
 * B4 the shop name is the passport's business name; once approved it is locked,
 *    and the refusal names the locked name.
 */
import assert from "node:assert/strict";

import { deedHarness } from "./helpers/deed-harness.mjs";
import { metaPage, passportPath } from "./helpers/passport-harness.mjs";

const h = deedHarness("nervix_world_sv");
const errorOf = (r) => [r.status, r.body.error];
const LISTING = Object.freeze({ name: "Brass Lamp", description: "A hand-made brass lamp.", priceMinor: 2400, currency: "EUR" });

/** A member straight from sign-up and the merchant membership: pending merchant, no catalogue, no house. */
async function newcomer(key, { member = true, displayName = "Mara Walker" } = {}) {
  const owner = await h.newUser(key, { member });
  await h.sql("UPDATE users SET display_name = $2 WHERE id = $1", [owner, displayName]);
  const merchantId = `mer_sv_${key}`;
  await h.sql("INSERT INTO merchants (id, owner_id, business_type, name, created_via) VALUES ($1, $2, 'merchant', $3, 'membership')",
    [merchantId, owner, displayName]);
  return { key, owner, merchantId, host: `${key}.shop.example.com` };
}

/** POST /builders then one listing in it, as the member. */
async function draftCatalogue(m) {
  const made = await h.call("POST", "/builders", m.key, { name: "Walker Lamps" });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const listing = await h.call("POST", `/builders/${made.body.builder.id}/offerings`, m.key, LISTING);
  assert.equal(listing.status, 200, JSON.stringify(listing.body));
  return { builderId: made.body.builder.id, listingId: listing.body.offering.id };
}

/** The three passport parts with the member's own draft listing as the offer, then the owner's check. */
async function completeWith(m, listingId) {
  assert.equal((await h.call("POST", passportPath(m, "nervixpay"), m.key, { nervixpayMerchantId: `demo_${m.key}` })).status, 200);
  const site = await h.call("POST", passportPath(m, "website"), m.key, { origin: `https://${m.host}` });
  assert.equal(site.status, 200, JSON.stringify(site.body));
  h.sites.set(m.host, { html: metaPage(site.body.token) });
  const offer = await h.call("POST", passportPath(m, "offer"), m.key, { listingId });
  assert.equal(offer.status, 200, JSON.stringify(offer.body));
  const checked = await h.call("POST", passportPath(m, "check"), m.key);
  assert.equal(checked.body.passport.status, "ready", JSON.stringify(checked.body));
}

async function approved(m) {
  const { listingId } = await draftCatalogue(m);
  await completeWith(m, listingId);
  const decision = await h.approve(m);
  assert.equal(decision.status, 200, JSON.stringify(decision.body));
  return listingId;
}

const builderIds = async (who) => (await h.call("GET", "/builders", who)).body.builders.map((b) => b.id);

// ---- B1: draft catalogue before verification

h.it("B1 a pending member builds a draft catalogue and listing, and the offer step accepts it: the passport reaches ready", async () => {
  const m = await newcomer("draft");
  const { builderId, listingId } = await draftCatalogue(m);
  const edited = await h.call("PATCH", `/builders/${builderId}/offerings/${listingId}`, m.key, { priceMinor: 2600 });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  const passport = await h.call("GET", "/me/passport", m.key);
  assert.deepEqual(passport.body.offers.map((o) => [o.id, o.eligible]), [[listingId, true]]);
  await completeWith(m, listingId);
  assert.equal(await h.merchantVerified(m), false, "only the admin's approval verifies");
  assert.deepEqual(await h.sql("SELECT merchant_id FROM builders WHERE id = $1", [builderId]), [{ merchant_id: m.merchantId }]);
});

h.it("B1 drafts stay hidden from everyone else: builders list, house, world directory and deep link", async () => {
  const m = await newcomer("hidden");
  const { builderId } = await draftCatalogue(m);
  for (const who of ["stranger", "admin"]) assert.ok(!(await builderIds(who)).includes(builderId), `draft catalogue leaked to ${who}`);
  assert.equal((await h.call("GET", "/builders")).body.builders, undefined, "anonymous callers list no catalogues");
  assert.ok((await builderIds(m.key)).includes(builderId), "the owner sees their own draft");
  const held = await h.hold(m, "slot-13");
  assert.equal(held.status, 200, JSON.stringify(held.body));
  const propertyId = held.body.house.propertyId;
  assert.equal((await h.call("GET", `/houses/${propertyId}`, "stranger")).body.error, "unknown_house");
  assert.equal((await h.call("GET", `/businesses/${propertyId}/catalog`, "stranger")).body.error, "not_found");
  const site = (await h.world()).find((w) => w.propertyId === propertyId);
  assert.deepEqual([site?.stage, site?.merchantName, site?.slug, site?.listings], ["construction", null, null, undefined]);
  const slug = held.body.house.slug;
  assert.deepEqual(errorOf(await h.call("GET", `/world/houses/${slug}`)), [404, "unknown_house"]);
  assert.deepEqual(errorOf(await h.release(m, "slot-13")), [200, undefined]);
});

h.it("B1 a published house of an unverified merchant does not publish its catalogue", async () => {
  const m = await newcomer("legacyopen");
  const { builderId } = await draftCatalogue(m);
  await h.sql("INSERT INTO plots (id, district, template, sort_order) VALUES ('sv-legacy', 'merchant-quarter', 'merchant_house', 7001)");
  await h.sql(`INSERT INTO properties (id, owner_id, merchant_id, plot_id, slot_id, district, template, address, published)
    VALUES ('prop_sv_legacy', $1, $2, 'sv-legacy', 'sv-legacy', 'merchant-quarter', 'merchant_house', 'x', true)`, [m.owner, m.merchantId]);
  try {
    assert.ok(!(await builderIds("stranger")).includes(builderId), "an unverified merchant's catalogue is a draft, house open or not");
    // A live house is never edited as a draft: listings on it need verification.
    const add = await h.call("POST", `/builders/${builderId}/offerings`, m.key, LISTING);
    assert.deepEqual(errorOf(add), [403, "unverified_merchant"]);
  } finally {
    await h.sql("DELETE FROM properties WHERE id = 'prop_sv_legacy'");
  }
});

h.it("B1 without a merchant membership there is no draft catalogue: 403", async () => {
  const m = await newcomer("nomember", { member: false });
  assert.deepEqual(errorOf(await h.call("POST", "/builders", m.key, { name: "x" })), [403, "insufficient_level"]);
  assert.equal((await h.sql("SELECT count(*)::int AS n FROM builders WHERE owner_id = $1", [m.owner]))[0].n, 0);
  // A catalogue made while a member stays frozen once the membership lapses.
  const lapsed = await newcomer("lapsed");
  const { builderId } = await draftCatalogue(lapsed);
  await h.sql("UPDATE entitlements SET ends_at = now() - interval '40 days', starts_at = now() - interval '70 days' WHERE user_id = $1", [lapsed.owner]);
  assert.deepEqual(errorOf(await h.call("POST", `/builders/${builderId}/offerings`, lapsed.key, LISTING)), [403, "insufficient_level"]);
});

h.it("B1 a suspended merchant, a stranger and an anonymous caller cannot write a draft catalogue", async () => {
  const m = await newcomer("susp");
  const { builderId } = await draftCatalogue(m);
  assert.deepEqual(errorOf(await h.call("POST", `/builders/${builderId}/offerings`, "stranger", LISTING)), [403, "not_merchant"]);
  assert.equal((await h.call("POST", `/builders/${builderId}/offerings`, null, LISTING)).status, 401);
  await h.sql("UPDATE merchants SET suspended = true WHERE id = $1", [m.merchantId]);
  assert.deepEqual(errorOf(await h.call("POST", `/builders/${builderId}/offerings`, m.key, LISTING)), [403, "suspended"]);
});

// ---- B2: provisioning leaves plot choice to the hold

h.it("B2 provisioning a deed-flow merchant without a house allocates nothing, before and after approval", async () => {
  const m = await newcomer("noplot");
  const before = await h.call("POST", "/merchants/provision", m.key, { businessType: "merchant" });
  assert.deepEqual([before.status, before.body.property, before.body.created], [200, null, false], "quiet for a pending merchant");
  await approved(m);
  for (const path of ["/merchants/provision", "/businesses"]) {
    const after = await h.call("POST", path, m.key, { businessType: "merchant" });
    assert.deepEqual([after.status, after.body.property, after.body.created], [200, null, false], path);
  }
  assert.equal((await h.sql("SELECT count(*)::int AS n FROM properties WHERE owner_id = $1", [m.owner]))[0].n, 0);
  const deed = await h.deed(m);
  assert.deepEqual([deed.house, deed.hold, deed.publishBlocker], [null, null, "plot_required"]);
  const held = await h.hold(m, "slot-14");
  assert.equal(held.status, 200, JSON.stringify(held.body));
  const again = await h.call("POST", "/merchants/provision", m.key, { businessType: "merchant" });
  assert.deepEqual([again.status, again.body.property?.id, again.body.created], [200, held.body.house.propertyId, false]);
  assert.equal((await h.sql("SELECT plot_id FROM properties WHERE owner_id = $1", [m.owner]))[0].plot_id, "slot-14");
  assert.equal((await h.release(m, "slot-14")).status, 200);
});

h.it("B2 provisioning still refuses a caller without a membership or a merchant record", async () => {
  const m = await newcomer("provnomember", { member: false });
  assert.deepEqual(errorOf(await h.call("POST", "/merchants/provision", m.key, {})), [403, "insufficient_level"]);
  assert.deepEqual(errorOf(await h.call("POST", "/merchants/provision", "stranger", {})), [403, "not_merchant"]);
});

// ---- B4: the shop name is the passport's business name

h.it("B4 the passport's business name becomes the shop name, the admin sees it, and it carries over approval", async () => {
  const m = await newcomer("named");
  const named = await h.call("POST", passportPath(m, "name"), m.key, { businessName: "  Walker   Lamp Works " });
  assert.equal(named.status, 200, JSON.stringify(named.body));
  assert.equal(named.body.businessName, "Walker Lamp Works");
  assert.equal((await h.call("GET", "/me/passport", m.key)).body.businessName, "Walker Lamp Works");
  await approved(m);
  assert.equal((await h.sql("SELECT name FROM merchants WHERE id = $1", [m.merchantId]))[0].name, "Walker Lamp Works");
  const deed = await h.deed(m);
  assert.deepEqual([deed.merchant.name, deed.nameLocked], ["Walker Lamp Works", true]);
  const held = await h.hold(m, "slot-15");
  assert.equal(held.body.house.slug, "walker-lamp-works", JSON.stringify(held.body));
  assert.equal((await h.release(m, "slot-15")).status, 200);
});

h.it("B4 the admin queue shows the business name it approves", async () => {
  const m = await newcomer("queued");
  assert.equal((await h.call("POST", passportPath(m, "name"), m.key, { businessName: "Queued Goods" })).status, 200);
  const { listingId } = await draftCatalogue(m);
  await completeWith(m, listingId);
  assert.equal((await h.queued(m)).merchantName, "Queued Goods");
});

h.it("B4 after approval the name is locked, and the refusal names the verified business name", async () => {
  const m = await newcomer("locked");
  assert.equal((await h.call("POST", passportPath(m, "name"), m.key, { businessName: "Locked Lamps" })).status, 200);
  await approved(m);
  const message = "Your shop name is locked to your verified business name: Locked Lamps. Contact support to change it.";
  const renamed = await h.call("POST", passportPath(m, "name"), m.key, { businessName: "Other Name" });
  assert.deepEqual([renamed.status, renamed.body.error, renamed.body.message, renamed.body.lockedName], [409, "name_locked", message, "Locked Lamps"]);
  const held = await h.hold(m, "slot-16");
  const propertyId = held.body.house.propertyId;
  const draft = await h.call("PATCH", `/houses/${propertyId}/draft`, m.key, { name: "Walker Lamp Works" });
  assert.deepEqual([draft.status, draft.body.error, draft.body.message, draft.body.lockedName], [409, "name_locked", message, "Locked Lamps"]);
  // Re-sending the locked name and address unchanged (a wizard saving every step) is not a change.
  const same = await h.call("PATCH", `/houses/${propertyId}/draft`, m.key, { name: "Locked Lamps", slug: held.body.house.slug, welcome: "Hello" });
  assert.equal(same.status, 200, JSON.stringify(same.body));
  const slug = await h.call("PATCH", `/houses/${propertyId}/draft`, m.key, { slug: "another-address" });
  assert.deepEqual(errorOf(slug), [409, "name_locked"]);
  assert.equal((await h.sql("SELECT name FROM merchants WHERE id = $1", [m.merchantId]))[0].name, "Locked Lamps");
  assert.equal((await h.release(m, "slot-16")).status, 200);
});

h.it("B4 the business name is plain text of 2 to 60 characters, and only the owner may set it", async () => {
  const m = await newcomer("badname");
  for (const businessName of ["x", "<b>Shop</b>", "a".repeat(61), 42]) {
    assert.deepEqual(errorOf(await h.call("POST", passportPath(m, "name"), m.key, { businessName })), [400, "invalid_business_name"], String(businessName));
  }
  assert.deepEqual(errorOf(await h.call("POST", passportPath(m, "name"), "stranger", { businessName: "Mine Now" })), [403, "cross_owner"]);
  assert.equal((await h.sql("SELECT name FROM merchants WHERE id = $1", [m.merchantId]))[0].name, "Mara Walker");
});

// ---- Review: the name lock cannot be raced or slipped past the admin

h.it("B4 a rename after the admin read the queue makes that review stale: approval never locks a name the admin did not see", async () => {
  const m = await newcomer("stalename");
  assert.equal((await h.call("POST", passportPath(m, "name"), m.key, { businessName: "Seen Lamps" })).status, 200);
  const { listingId } = await draftCatalogue(m);
  await completeWith(m, listingId);
  const reviewed = await h.queued(m);
  assert.equal(reviewed.merchantName, "Seen Lamps");
  assert.equal((await h.call("POST", passportPath(m, "name"), m.key, { businessName: "Unseen Lamps" })).status, 200);
  const stale = await h.call("POST", `/admin/passports/${m.merchantId}/approve`, "admin", { version: reviewed.version });
  assert.deepEqual(errorOf(stale), [409, "review_stale"], JSON.stringify(stale.body));
  assert.equal(await h.merchantVerified(m), false, "a stale review verifies nothing");
  const fresh = await h.approve(m);
  assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
  assert.equal((await h.sql("SELECT name FROM merchants WHERE id = $1", [m.merchantId]))[0].name, "Unseen Lamps");
});

h.it("B4 the store itself refuses a verified merchant's rename or readdress (no check-then-write gap after approval)", async () => {
  const m = await newcomer("storelock");
  assert.equal((await h.call("POST", passportPath(m, "name"), m.key, { businessName: "Store Lamps" })).status, 200);
  const held = await h.hold(m, "slot-17");
  assert.equal(held.status, 200, JSON.stringify(held.body));
  await approved(m);
  const { saveDeedDraft } = await import("../src/store/deed.mjs");
  const propertyId = held.body.house.propertyId;
  for (const change of [{ name: "Raced Name" }, { slug: "raced-address" }]) {
    await assert.rejects(saveDeedDraft(h.ctx.db.store, { propertyId, merchantId: m.merchantId, userId: m.owner, ...change }),
      (e) => e.code === "name_locked" && e.detail?.lockedName === "Store Lamps", JSON.stringify(change));
  }
  const same = await saveDeedDraft(h.ctx.db.store, { propertyId, merchantId: m.merchantId, userId: m.owner, name: "Store Lamps", slug: held.body.house.slug });
  assert.equal(same.slug, held.body.house.slug);
  assert.deepEqual(await h.sql("SELECT m.name, p.slug FROM merchants m JOIN properties p ON p.merchant_id = m.id WHERE m.id = $1", [m.merchantId]),
    [{ name: "Store Lamps", slug: held.body.house.slug }]);
  assert.equal((await h.release(m, "slot-17")).status, 200);
});
