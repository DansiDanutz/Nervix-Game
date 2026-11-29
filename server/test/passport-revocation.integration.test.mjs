/**
 * Revoking a Business Passport undoes what approving it granted (plan 7A):
 * whenever an approved passport is revoked (the owner changes a part, a
 * re-check fails, the merchant is suspended), the verification the approval
 * gave the merchant is removed in the same transaction, so verified-only
 * routes (products, orders, the public listing) stop.
 */
import assert from "node:assert/strict";

import { passportDepsOf } from "../src/routes/passport-context.mjs";
import { recheckDuePassports } from "../src/passport-checks.mjs";
import { HOUR_MS, passportHarness, passportPath } from "./helpers/passport-harness.mjs";

const h = passportHarness({ prefix: "nervix_world_m14_rev", config: { checkBurst: 50 } });
const { it, call, newMerchant, completePassport, approve, merchantVerified, publishDenied, sites } = h;

const product = (sku) => ({ sku, name: "Thing", unitAmountMinor: 100, currency: "EUR" });

async function approvedMerchant(key) {
  const m = await newMerchant(key);
  await completePassport(m);
  assert.equal((await approve(m)).status, 200);
  assert.equal(await merchantVerified(m), true);
  assert.equal((await call("POST", `/merchants/${m.merchantId}/products`, m.key, product(`${key}-ok`))).status, 200);
  return m;
}

async function assertNoLongerVerified(m, cause) {
  const row = await h.passportRow(m);
  assert.deepEqual([row.status, row.revoke_cause], ["revoked", cause]);
  assert.equal((await call("GET", passportPath(m), m.key)).body.passport.revokeCause, cause, "the owner sees why");
  assert.equal(await merchantVerified(m), false, "revocation removes the verification approval gave");
  const denied = await call("POST", `/merchants/${m.merchantId}/products`, m.key, product(`${m.key}-after`));
  assert.deepEqual([denied.status, denied.body.error], [403, "unverified_merchant"]);
  await publishDenied(m, "unverified_merchant");
}

it("the owner changing a part of an approved passport revokes it and unverifies the merchant", async () => {
  const m = await approvedMerchant("revedit");
  const swapped = await call("POST", passportPath(m, "nervixpay"), m.key, { nervixpayMerchantId: "demo_revedit_other" });
  assert.deepEqual([swapped.status, swapped.body.passport.status], [200, "revoked"]);
  await assertNoLongerVerified(m, "owner_edit");
});

it("suspension revokes the passport and unverifies the merchant; reinstating restores neither", async () => {
  const m = await approvedMerchant("revsusp");
  assert.equal((await call("POST", `/admin/merchants/${m.merchantId}/suspend`, "admin")).status, 200);
  assert.equal((await call("POST", `/admin/merchants/${m.merchantId}/reinstate`, "admin")).status, 200);
  await assertNoLongerVerified(m, "suspension");
});

it("a failed nightly re-check revokes the passport and unverifies the merchant", async () => {
  const m = await approvedMerchant("revcheck");
  h.clock.now += 25 * HOUR_MS;
  sites.set(m.host, { html: "<html>gone</html>" });
  const outcome = (await recheckDuePassports(passportDepsOf(h.ctx))).find((o) => o.merchantId === m.merchantId);
  assert.equal(outcome.status, "revoked");
  await assertNoLongerVerified(m, "check_failed");
});

it("re-approval verifies the merchant again", async () => {
  const m = await approvedMerchant("revagain");
  await call("POST", passportPath(m, "nervixpay"), m.key, { nervixpayMerchantId: "demo_revagain_2" });
  assert.equal(await merchantVerified(m), false);
  assert.equal((await call("POST", passportPath(m, "check"), m.key)).body.passport.status, "ready");
  assert.equal((await approve(m)).status, 200);
  assert.equal(await merchantVerified(m), true);
});

it("a merchant an admin verified before its passport keeps that verification when the passport is revoked", async () => {
  const m = await newMerchant("revprior");
  await h.pool.query("UPDATE merchants SET verified_at = now() WHERE id = $1", [m.merchantId]);
  await completePassport(m);
  assert.equal((await approve(m)).status, 200);
  await call("POST", passportPath(m, "nervixpay"), m.key, { nervixpayMerchantId: "demo_revprior_2" });
  assert.equal((await h.passportRow(m)).status, "revoked");
  assert.equal(await merchantVerified(m), true, "only the verification the passport gave is removed");
  await publishDenied(m, "passport_required");
});

it("choosing another eligible offer through the route revokes an approved passport and publishing stops", async () => {
  const m = await newMerchant("revoffer", [
    { id: "off_revoffer_1", price: 500, description: "Real" },
    { id: "off_revoffer_2", price: 900, description: "Also real" },
  ]);
  await completePassport(m);
  assert.equal((await approve(m)).status, 200);
  await h.publishAs(m);
  const swapped = await call("POST", passportPath(m, "offer"), m.key, { listingId: "off_revoffer_2" });
  assert.deepEqual([swapped.status, swapped.body.passport.status, swapped.body.passport.parts.offer], [200, "revoked", true]);
  await assertNoLongerVerified(m, "owner_edit");
});
