/**
 * The approved passport's offer must stay real (plan 7A, part 3). Editing the
 * offer listing so it no longer qualifies (inactive, free, no description)
 * revokes the passport at once, and requirePublish re-validates the offer from
 * the listing row itself, so a listing removed behind the route's back still
 * denies publishing.
 */
import assert from "node:assert/strict";

import { passportHarness } from "./helpers/passport-harness.mjs";

const h = passportHarness({ prefix: "nervix_world_m14_offer" });
const { it, call, newMerchant, completePassport, approve, publishAs, publishDenied } = h;

async function approvedMerchant(key, listings) {
  const m = await newMerchant(key, listings);
  await completePassport(m);
  assert.equal((await approve(m)).status, 200);
  await publishAs(m);
  return m;
}

const patchOffering = (m, id, body) => call("PATCH", `/builders/${m.builderId}/offerings/${id}`, m.key, body);

for (const [name, body] of [["deactivated", { active: false }], ["made free", { priceMinor: 0 }], ["stripped of its description", { description: null }]]) {
  it(`an approved passport's offer listing ${name} revokes the passport at once`, async () => {
    const m = await approvedMerchant(`offer${name.split(" ")[0]}`);
    const r = await patchOffering(m, `off_${m.key}_1`, body);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const row = await h.passportRow(m);
    assert.deepEqual([row.status, row.offer_checked_at, row.revoke_cause], ["revoked", null, "offer_withdrawn"]);
    const checks = await h.sql("SELECT result FROM passport_checks WHERE merchant_id = $1 AND kind = 'offer' ORDER BY id DESC LIMIT 1", [m.merchantId]);
    assert.equal(checks[0].result, "fail");
    await publishDenied(m, "unverified_merchant");
  });
}

it("editing another listing, or the offer in a way that still qualifies, keeps the passport approved", async () => {
  const m = await approvedMerchant("offerkeep", [
    { id: "off_offerkeep_1", price: 500, description: "Real" },
    { id: "off_offerkeep_2", price: 700, description: "Other" },
  ]);
  assert.equal((await patchOffering(m, "off_offerkeep_2", { active: false })).status, 200);
  assert.equal((await patchOffering(m, "off_offerkeep_1", { priceMinor: 900, name: "Renamed" })).status, 200);
  assert.equal((await h.passportRow(m)).status, "approved");
  await publishAs(m);
});

it("requirePublish re-validates the offer live: a listing changed or removed outside the routes denies publishing", async () => {
  const m = await approvedMerchant("offerlive");
  await h.pool.query("UPDATE builder_offerings SET active = false WHERE id = 'off_offerlive_1'");
  await publishDenied(m, "passport_required");
  await h.pool.query("UPDATE builder_offerings SET active = true WHERE id = 'off_offerlive_1'");
  await publishAs(m);
  await h.pool.query("DELETE FROM builder_offerings WHERE id = 'off_offerlive_1'");
  await publishDenied(m, "passport_required");
});
