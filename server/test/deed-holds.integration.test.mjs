/**
 * M4 plot holds over HTTP (plan 2.2 and 5, acceptance: concurrent holds yield
 * one winner, an expired hold frees the plot, a pending merchant can hold).
 * Real routes and a throwaway database; expiry uses the database clock.
 */
import assert from "node:assert/strict";

import { deedHarness } from "./helpers/deed-harness.mjs";

const h = deedHarness("nervix_world_m4h");
const CONTRACT = ["slot-12", "slot-13", "slot-14", "slot-15", "slot-16", "slot-17", "slot-18"];
const RACERS = 8;

h.it("anyone sees the free street plots (the contract's), with the hold length", async () => {
  const r = await h.call("GET", "/plots/available");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.plots.map((p) => p.plotId), CONTRACT);
  assert.equal(r.body.holdTtlMinutes, 2880);
  assert.deepEqual(Object.keys(r.body.plots[0]).sort(), ["district", "plotId", "template"]);
});

h.it("concurrent holds on one plot: exactly one member wins, every other gets 409 plot_held", async () => {
  const racers = await Promise.all(Array.from({ length: RACERS }, (_, i) => h.newMember(`race${i}`)));
  const results = await Promise.all(racers.map((m) => h.hold(m, "slot-18")));
  const won = results.filter((r) => r.status === 200);
  assert.equal(won.length, 1, JSON.stringify(results.map((r) => r.body)));
  for (const r of results.filter((x) => x.status !== 200)) assert.deepEqual([r.status, r.body.error], [409, "plot_held"]);
  assert.equal((await h.sql("SELECT count(*)::int AS n FROM plot_holds WHERE plot_id = 'slot-18'"))[0].n, 1);
  assert.equal((await h.sql("SELECT count(*)::int AS n FROM properties WHERE plot_id = 'slot-18'"))[0].n, 1);
  const winner = racers[results.findIndex((r) => r.status === 200)];
  assert.equal((await h.release(winner, "slot-18")).status, 200);
});

h.it("a pending merchant member holds a plot: a construction site, with no name, appears on the street", async () => {
  const m = await h.newMember("site");
  const r = await h.hold(m, "slot-14");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.created, true);
  assert.equal(r.body.hold.plotId, "slot-14");
  const expires = Date.parse(r.body.hold.expiresAt) - Date.now();
  assert.ok(expires > 47.9 * 3_600_000 && expires <= 48 * 3_600_000 + 5_000, String(expires));
  assert.deepEqual([r.body.house.stage, r.body.house.slug, r.body.house.plotId], ["construction", "shop-site", "slot-14"]);
  assert.ok(!(await h.available()).includes("slot-14"));
  const site = (await h.world()).find((x) => x.plotId === "slot-14");
  // No owner-chosen text before approval: neither the name nor the address is published.
  assert.deepEqual(site, { plotId: "slot-14", propertyId: r.body.house.propertyId, slug: null, stage: "construction", merchantName: null, verified: false, theme: "merchant_house", accent: "#e8dcc0" });
  const deed = await h.deed(m);
  assert.deepEqual([deed.member, deed.merchant.status, deed.house.stage, deed.hold.plotId, deed.publishBlocker], [true, "pending", "construction", "slot-14", "unverified_merchant"]);
});

h.it("holding again is idempotent and never extends; a second plot is refused until the first is released", async () => {
  const m = await h.newMember("twice");
  const first = await h.hold(m, "slot-13");
  const again = await h.hold(m, "slot-13");
  assert.deepEqual([again.status, again.body.created, again.body.hold.expiresAt], [200, false, first.body.hold.expiresAt]);
  const other = await h.hold(m, "slot-12");
  assert.deepEqual([other.status, other.body.error], [409, "already_holding"]);
  assert.equal((await h.release(m, "slot-13")).status, 200);
  const moved = await h.hold(m, "slot-12");
  assert.equal(moved.status, 200);
  assert.equal(moved.body.house.propertyId, first.body.house.propertyId, "the same house moves to the new plot");
  assert.ok((await h.available()).includes("slot-13"));
  assert.equal((await h.release(m, "slot-12")).status, 200);
});

h.it("an expired hold frees the plot; the next member takes it; the first house and its draft are kept, unplaced", async () => {
  const a = await h.newMember("early");
  const b = await h.newMember("late");
  const held = await h.hold(a, "slot-16");
  const propertyId = held.body.house.propertyId;
  assert.equal((await h.call("PATCH", `/houses/${propertyId}/draft`, a.key, { welcome: "Soon!" })).status, 200);
  assert.deepEqual((await h.hold(b, "slot-16")).body.error, "plot_held");
  await h.expireHold("slot-16");
  assert.ok((await h.available()).includes("slot-16"));
  assert.ok(!(await h.world()).some((x) => x.plotId === "slot-16"), "an expired construction site leaves the street");
  const taken = await h.hold(b, "slot-16");
  assert.equal(taken.status, 200, JSON.stringify(taken.body));
  const old = (await h.sql("SELECT plot_id, stage FROM properties WHERE id = $1", [propertyId]))[0];
  assert.deepEqual(old, { plot_id: null, stage: "construction" });
  assert.equal((await h.sql("SELECT welcome FROM house_profiles WHERE property_id = $1", [propertyId]))[0].welcome, "Soon!");
  assert.equal((await h.deed(a)).hold, null);
  assert.equal((await h.sql("SELECT count(*)::int AS n FROM audit_events WHERE action = 'plot.release' AND detail->>'cause' = 'expired' AND subject = 'slot-16'"))[0].n, 1);
  // The unplaced house goes back on a street plot with its next hold.
  const back = await h.hold(a, "slot-15");
  assert.deepEqual([back.status, back.body.house.propertyId], [200, propertyId]);
});

h.it("only the holder releases; nobody without build level, a merchant or good standing holds", async () => {
  const holder = await h.newMember("keeper");
  const other = await h.newMember("other");
  assert.equal((await h.hold(holder, "slot-17")).status, 200);
  assert.deepEqual((await h.release(other, "slot-17")).body.error, "no_hold");
  assert.equal((await h.call("DELETE", "/plots/slot-17/hold", null, {})).status, 401);
  assert.equal((await h.hold(null, "slot-12")).status, 401);
  const lapsed = await h.newMember("lapsed", { member: false });
  assert.deepEqual([(await h.hold(lapsed, "slot-12")).status, (await h.hold(lapsed, "slot-12")).body.error], [403, "insufficient_level"]);
  await h.newUser("nomerchant");
  assert.deepEqual((await h.hold({ key: "nomerchant" }, "slot-12")).body.error, "not_merchant");
  const banned = await h.newMember("banned");
  await h.sql("UPDATE merchants SET suspended = true WHERE id = $1", [banned.merchantId]);
  assert.deepEqual((await h.hold(banned, "slot-12")).body.error, "suspended");
  const nowhere = await h.hold(other, "slot-11");
  assert.deepEqual([nowhere.status, nowhere.body.error], [404, "unknown_plot"]);
  const yard = await h.hold(other, "slot-01");
  assert.deepEqual([yard.status, yard.body.error], [404, "unknown_plot"], "a plot outside the street contract cannot be held");
});

h.it("a plot with a house on it is taken; the owner of a placed house cannot hold another", async () => {
  const m = await h.newMember("placed");
  await h.sql(`INSERT INTO properties (id, owner_id, merchant_id, plot_id, slot_id, district, template, address, published)
               VALUES ('prop_m4_placed', $1, $2, 'slot-12', 'slot-12', 'merchant-quarter', 'merchant_house', 'x', false)`, [m.owner, m.merchantId]);
  const other = await h.newMember("chaser");
  assert.deepEqual((await h.hold(other, "slot-12")).body.error, "plot_taken");
  assert.deepEqual((await h.hold(m, "slot-12")).body.error, "already_housed");
  assert.deepEqual((await h.hold(m, "slot-13")).body.error, "already_housed");
});
