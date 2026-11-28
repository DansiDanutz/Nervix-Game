/**
 * An admin decision is bound to what the admin reviewed (T27): the queue row
 * carries a version (a hash of the part inputs), approve and reject send it
 * back, and the server refuses the decision under the row lock if any input
 * changed since. An owner swapping the NervixPay id or the offer before or
 * during the decision can never get the swapped inputs approved.
 */
import assert from "node:assert/strict";

import { passportHarness, passportPath } from "./helpers/passport-harness.mjs";

const h = passportHarness({ prefix: "nervix_world_m14_review", config: { checkBurst: 500 } });
const { it, call, newMerchant, completePassport, queued } = h;

const twoListings = (key) => [{ id: `off_${key}_1`, price: 500, description: "Real" }, { id: `off_${key}_2`, price: 800, description: "Also real" }];
const decide = (m, action, body) => call("POST", `/admin/passports/${m.merchantId}/${action}`, "admin", body);

it("the queue row carries a version; approve and reject without it are refused", async () => {
  const m = await newMerchant("revver");
  await completePassport(m);
  const row = await queued(m);
  assert.match(row.version, /^[0-9a-f]{64}$/);
  assert.deepEqual([(await decide(m, "approve", {})).status, (await decide(m, "approve", {})).body.error], [400, "version_required"]);
  assert.equal((await decide(m, "reject", { reason: "x" })).body.error, "version_required");
  assert.equal((await h.passportRow(m)).status, "ready");
});

it("an owner swapping the offer or NervixPay id after the admin looked gets the decision refused, not approved", async () => {
  const m = await newMerchant("revswap", twoListings("revswap"));
  await completePassport(m);
  const seen = await queued(m);
  assert.equal((await call("POST", passportPath(m, "offer"), m.key, { listingId: "off_revswap_2" })).status, 200);
  assert.equal((await call("POST", passportPath(m, "nervixpay"), m.key, { nervixpayMerchantId: "demo_revswap_swapped" })).status, 200);
  assert.equal((await h.passportRow(m)).status, "ready");
  for (const [action, body] of [["approve", {}], ["reject", { reason: "Looks fine" }]]) {
    const stale = await decide(m, action, { ...body, version: seen.version });
    assert.deepEqual([stale.status, stale.body.error], [409, "review_stale"], action);
  }
  assert.equal((await h.passportRow(m)).status, "ready");
  const fresh = await queued(m);
  assert.deepEqual([fresh.offerListingId, fresh.nervixpayMerchantId], ["off_revswap_2", "demo_revswap_swapped"]);
  assert.equal((await decide(m, "approve", { version: fresh.version })).status, 200);
});

it("approve racing a NervixPay swap never ends approved on the unreviewed id", async () => {
  for (let i = 0; i < 8; i += 1) {
    const m = await newMerchant(`revrace${i}`);
    await completePassport(m);
    const seen = await queued(m);
    const [approved] = await Promise.all([
      decide(m, "approve", { version: seen.version }),
      call("POST", passportPath(m, "nervixpay"), m.key, { nervixpayMerchantId: `demo_revrace${i}_swapped` }),
    ]);
    const row = await h.passportRow(m);
    assert.ok([200, 409].includes(approved.status), JSON.stringify(approved.body));
    assert.equal(row.nervixpay_merchant_id, `demo_revrace${i}_swapped`);
    assert.notEqual(row.status, "approved", `race ${i}: the swapped id was approved`);
  }
});

it("the queue row tells the admin who the business is and what it sells", async () => {
  const m = await newMerchant("revinfo");
  await completePassport(m);
  const row = await queued(m);
  assert.equal(row.merchantName, m.merchantId);
  assert.deepEqual(row.offer, { id: "off_revinfo_1", name: "off_revinfo_1", priceMinor: 500, currency: "USDC", description: "A real thing", eligible: true });
  assert.equal(row.nervixpayClaims, 0);
  assert.ok(row.lastCheckedAt);
  assert.equal(row.websiteToken, undefined);
});
