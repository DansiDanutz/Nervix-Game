/**
 * M14-lite Business Passport over HTTP on a throwaway Postgres database.
 *
 * The API runs in-process (the real route table and dispatcher) so the
 * website check can be given a fake resolver and transport: no test touches
 * real DNS, the internet or NervixPay (the demo account adapter is used, since
 * live payments are off). Covers plan 7A's acceptance list: each part checked
 * by the server, forged fields ignored, DNS TXT and meta tag each verify and a
 * wrong token fails, SSRF targets refused, another merchant's or a free
 * listing is no offer, a NervixPay id cannot be reused, only an admin moves
 * ready -> approved (and that verifies the merchant), a failed re-check or a
 * suspension revokes, and authorizePublish (requirePublish) needs an approved
 * passport plus an active merchant membership plus a verified merchant.
 */
import assert from "node:assert/strict";

import { passportDepsOf } from "../src/routes/passport-context.mjs";
import { recheckDuePassports } from "../src/passport-checks.mjs";
import { HOUR_MS, PUBLIC, metaPage, passportHarness, passportPath, userOf } from "./helpers/passport-harness.mjs";

const h = passportHarness();
const { it, sql, call, newMerchant, completePassport, publishAs, publishDenied, merchantVerified, sites, fetched } = h;

it("full passport: three server-checked parts make it ready; only the admin approves, which verifies the merchant and lets the owner publish", async () => {
  const m = await newMerchant("alpha");
  await publishDenied(m, "unverified_merchant");
  const { token, checked } = await completePassport(m);
  assert.equal(checked.body.passport.status, "ready");
  assert.deepEqual(checked.body.passport.parts, { nervixpay: true, website: true, offer: true });
  assert.equal(checked.body.passport.websiteMethod, "meta_tag");
  assert.match(token, /^[0-9a-f]{32}$/);
  assert.ok(fetched.some((f) => f.host === m.host && f.address === PUBLIC));
  assert.equal(await merchantVerified(m), false);

  const queue = await call("GET", "/admin/passports?status=ready", "admin");
  assert.equal(queue.status, 200);
  const queued = queue.body.passports.find((p) => p.merchantId === m.merchantId);
  assert.ok(queued);
  assert.equal(queued.websiteToken, undefined, "the admin queue never carries the token");

  const approved = await h.approve(m);
  assert.deepEqual([approved.status, approved.body.passport.status, approved.body.passport.decidedBy], [200, "approved", userOf("admin")]);
  assert.equal(await merchantVerified(m), true);
  const ctxOut = await publishAs(m);
  assert.equal(ctxOut.passport.status, "approved");
  const audits = await sql("SELECT action FROM audit_events WHERE subject = $1 ORDER BY id", [m.merchantId]);
  assert.ok(audits.some((a) => a.action === "passport.approve"));
});

it("a shop is NervixPay confirmed only by a check NervixPay itself answered", async () => {
  const m = await newMerchant("confirmed");
  const confirmed = () => h.ctx.db.store.nervixpayConfirmed(m.merchantId);
  await completePassport(m);
  assert.equal(await confirmed(), false, "not approved yet");
  assert.equal((await h.approve(m)).status, 200);
  assert.equal(await merchantVerified(m), true);
  assert.equal(await confirmed(), false, "the demo adapter contacts nobody");
  const check = (result, adapter) => h.pool.query(
    "INSERT INTO passport_checks (merchant_id, kind, result, detail) VALUES ($1, 'nervixpay', $2, $3)", [m.merchantId, result, JSON.stringify({ adapter })]);
  await check("pass", "live");
  assert.equal(await confirmed(), true);
  assert.equal((await call("GET", `/houses/${m.propertyId}`, m.key)).body.house.nervixpayConfirmed, true, "the house says so");
  await h.pool.query("UPDATE merchants SET suspended = true WHERE id = $1", [m.merchantId]);
  assert.equal(await confirmed(), false, "suspended");
  await h.pool.query("UPDATE merchants SET suspended = false WHERE id = $1", [m.merchantId]);
  await check("fail", "live");
  assert.equal(await confirmed(), false, "the latest check failed");
});

it("publish needs an active merchant membership on top of the approved passport and verified merchant", async () => {
  const m = await newMerchant("lapsing");
  await completePassport(m);
  assert.equal((await h.approve(m)).status, 200);
  await publishAs(m);
  await h.pool.query("UPDATE entitlements SET ends_at = now() - interval '1 hour', starts_at = now() - interval '31 days' WHERE user_id = $1", [m.owner]);
  await publishDenied(m, "insufficient_level");
  // A lapse keeps the passport: renewing reopens publishing with no new approval.
  assert.equal((await h.passportRow(m)).status, "approved");
  assert.equal(await merchantVerified(m), true);
  await h.pool.query(`INSERT INTO entitlements (user_id, kind, starts_at, ends_at, source, is_test)
    VALUES ($1, 'merchant_membership', now(), now() + interval '30 days', 'admin_grant', true)`, [m.owner]);
  const renewed = await publishAs(m);
  assert.equal(renewed.passport.status, "approved");
});

it("publish 403 without an approved passport, even for a verified merchant", async () => {
  const m = await newMerchant("noapprove");
  await h.pool.query("UPDATE merchants SET verified_at = now() WHERE id = $1", [m.merchantId]);
  await publishDenied(m, "passport_required");
  await completePassport(m);
  await publishDenied(m, "passport_required");
});

it("a forged status, verdict or decider in any body is ignored", async () => {
  const m = await newMerchant("forger");
  const forged = { status: "approved", decidedBy: userOf("forger"), websiteVerifiedAt: new Date().toISOString(), parts: { nervixpay: true, website: true, offer: true } };
  await call("POST", passportPath(m, "nervixpay"), m.key, { nervixpayMerchantId: "demo_forger", ...forged });
  await call("POST", passportPath(m, "website"), m.key, { origin: `https://${m.host}`, ...forged });
  const checked = await call("POST", passportPath(m, "check"), m.key, forged);
  assert.equal(checked.body.passport.status, "incomplete");
  assert.deepEqual(checked.body.passport.parts, { nervixpay: true, website: false, offer: false });
  const row = (await sql("SELECT status, decided_by, website_verified_at FROM business_passports WHERE merchant_id = $1", [m.merchantId]))[0];
  assert.deepEqual(row, { status: "incomplete", decided_by: null, website_verified_at: null });
});

it("DNS TXT verifies; a TXT record or meta tag with another token fails", async () => {
  const m = await newMerchant("dnsco");
  await call("POST", passportPath(m, "nervixpay"), m.key, { nervixpayMerchantId: "demo_dnsco" });
  const site = await call("POST", passportPath(m, "website"), m.key, { origin: `https://${m.host}` });
  assert.deepEqual(site.body.instructions.dnsTxt, { name: `_nervix.${m.host}`, value: `nervix-verify=${site.body.token}` });
  await call("POST", passportPath(m, "offer"), m.key, { listingId: "off_dnsco_1" });

  sites.set(m.host, { txt: [["nervix-verify=", "f".repeat(32)]], html: metaPage("e".repeat(32)) });
  const wrong = await call("POST", passportPath(m, "check"), m.key);
  assert.equal(wrong.body.passport.parts.website, false);
  const fail = wrong.body.checks.find((c) => c.kind === "website");
  assert.deepEqual([fail.result, fail.detail.dnsTxt, fail.detail.metaTag], ["fail", "token_mismatch", "token_mismatch"]);

  sites.set(m.host, { txt: [[`nervix-verify=${site.body.token}`]] });
  const right = await call("POST", passportPath(m, "check"), m.key);
  assert.deepEqual([right.body.passport.status, right.body.passport.websiteMethod], ["ready", "dns_txt"]);
});

it("a new website origin gets a new random token and drops the old proof", async () => {
  const m = await newMerchant("mover");
  const { token } = await completePassport(m);
  const again = await call("POST", passportPath(m, "website"), m.key, { origin: `https://${m.host}` });
  assert.equal(again.body.token, token, "the same origin keeps its token");
  const moved = await call("POST", passportPath(m, "website"), m.key, { origin: "https://moved.example.com" });
  assert.notEqual(moved.body.token, token);
  assert.deepEqual([moved.body.passport.status, moved.body.passport.parts.website], ["incomplete", false]);
});

it("SSRF through the route: IP and local origins are refused; a name resolving to a private address is never fetched", async () => {
  const m = await newMerchant("ssrf");
  for (const origin of ["https://127.0.0.1", "https://[::1]", "http://ssrf.example.com", "https://169.254.169.254", "file:///etc/passwd", "https://metadata.internal"]) {
    const r = await call("POST", passportPath(m, "website"), m.key, { origin });
    assert.deepEqual([r.status, r.body.error], [400, "invalid_origin"], origin);
  }
  sites.set("intranet.example.com", { address: "10.0.0.5", html: "<html></html>" });
  await call("POST", passportPath(m, "website"), m.key, { origin: "https://intranet.example.com" });
  const before = fetched.length;
  const r = await call("POST", passportPath(m, "check"), m.key);
  const check = r.body.checks.find((c) => c.kind === "website");
  assert.deepEqual([check.result, check.detail.metaTag], ["fail", "private_address"]);
  assert.equal(fetched.length, before, "no connection was made");
});

it("the offer must be this merchant's own active, priced, described listing", async () => {
  const other = await newMerchant("othershop");
  const m = await newMerchant("offers", [
    { id: "off_offers_1", price: 900, description: "Good" },
    { id: "off_offers_free", price: 0, description: "Free" },
    { id: "off_offers_off", price: 900, description: "Hidden", active: false },
    { id: "off_offers_bare", price: 900, description: "  " },
  ]);
  const expect = async (listingId, reason) => {
    const r = await call("POST", passportPath(m, "offer"), m.key, { listingId });
    assert.deepEqual([r.status, r.body.error, r.body.reason], [422, "offer_not_eligible", reason], listingId);
  };
  await expect(`off_${other.key}_1`, "not_found");
  await expect("off_offers_free", "no_price");
  await expect("off_offers_off", "inactive");
  await expect("off_offers_bare", "no_description");
  await expect("off_nope", "not_found");
  assert.equal((await call("POST", passportPath(m, "offer"), m.key, { listingId: "off_offers_1" })).status, 200);
  // A listing that later goes free fails the next check.
  await h.pool.query("UPDATE builder_offerings SET price_minor = 0 WHERE id = 'off_offers_1'");
  const r = await call("POST", passportPath(m, "check"), m.key);
  assert.deepEqual(r.body.checks.find((c) => c.kind === "offer").detail, { reason: "no_price" });
});

it("NervixPay: an unknown account is refused; a malformed id is 400", async () => {
  const a = await newMerchant("npa");
  const unknown = await call("POST", passportPath(a, "nervixpay"), a.key, { nervixpayMerchantId: "npm_real_unknown" });
  assert.deepEqual([unknown.status, unknown.body.error], [422, "nervixpay_not_found"]);
  const bad = await call("POST", passportPath(a, "nervixpay"), a.key, { nervixpayMerchantId: "../../admin" });
  assert.deepEqual([bad.status, bad.body.error], [400, "invalid_nervixpay_id"]);
});

it("NervixPay: an unapproved claim never locks the real owner out; only one approved passport holds an account", async () => {
  const squatter = await newMerchant("npsquat");
  const victim = await newMerchant("npvictim");
  const late = await newMerchant("nplate");
  await completePassport(squatter, { nervixpay: "demo_victimco" });
  await completePassport(victim, { nervixpay: "demo_victimco" });
  assert.equal((await h.queued(victim)).nervixpayClaims, 1, "the admin sees that another passport names the same account");
  assert.equal((await h.approve(victim)).status, 200);
  const second = await h.approve(squatter);
  assert.deepEqual([second.status, second.body.error], [409, "nervixpay_in_use"]);
  assert.equal((await h.passportRow(squatter)).status, "ready");
  const linked = await call("POST", passportPath(late, "nervixpay"), late.key, { nervixpayMerchantId: "demo_victimco" });
  assert.deepEqual([linked.status, linked.body.error], [409, "nervixpay_in_use"], "an account held by an approved passport cannot be linked");
  // A revoked passport releases the account.
  await call("POST", `/admin/merchants/${victim.merchantId}/suspend`, "admin");
  assert.equal((await h.approve(squatter)).status, 200);
});

it("a non-owner gets 403 on every owner route; signed out gets 401; an unknown merchant 404", async () => {
  const m = await newMerchant("guarded");
  const routes = [["GET", ""], ["POST", "nervixpay"], ["POST", "website"], ["POST", "offer"], ["POST", "check"]];
  for (const [method, part] of routes) {
    const body = method === "POST" ? { nervixpayMerchantId: "demo_x", origin: "https://x.example.com", listingId: "off_guarded_1" } : undefined;
    const stranger = await call(method, passportPath(m, part), "stranger", body);
    assert.deepEqual([stranger.status, stranger.body.error], [403, "cross_owner"], `${method} ${part}`);
    assert.equal((await call(method, passportPath(m, part), null, body)).status, 401, `${method} ${part} anon`);
  }
  assert.equal((await call("GET", "/merchants/mer_nope/passport", "stranger")).status, 404);
  assert.deepEqual(await sql("SELECT merchant_id FROM business_passports WHERE merchant_id = $1", [m.merchantId]), []);
});

it("only an admin decides: owners and strangers cannot list, approve or reject; approve needs ready", async () => {
  const m = await newMerchant("decide");
  await call("POST", passportPath(m, "nervixpay"), m.key, { nervixpayMerchantId: "demo_decide" });
  const early = await call("POST", `/admin/passports/${m.merchantId}/approve`, "admin");
  assert.deepEqual([early.status, early.body.error], [409, "not_ready"]);
  await completePassport(m, { nervixpay: "demo_decide" });
  for (const who of [m.key, "stranger", null]) {
    assert.equal((await call("GET", "/admin/passports", who)).status, who ? 403 : 403);
    assert.equal((await call("POST", `/admin/passports/${m.merchantId}/approve`, who)).status, 403);
    assert.equal((await call("POST", `/admin/passports/${m.merchantId}/reject`, who, { reason: "x" })).status, 403);
  }
  assert.equal((await sql("SELECT status FROM business_passports WHERE merchant_id = $1", [m.merchantId]))[0].status, "ready");
  assert.equal((await call("GET", "/admin/passports?status=bogus", "admin")).status, 400);
  assert.equal((await call("POST", "/admin/passports/mer_nope/approve", "admin")).status, 404);
});

it("reject needs a reason; an unchanged resubmit is refused while the rejection holds", async () => {
  const m = await newMerchant("rejected");
  await completePassport(m);
  const noReason = await h.reject(m, undefined);
  assert.deepEqual([noReason.status, noReason.body.error], [400, "invalid_reason"]);
  const rejected = await h.reject(m, "Parked domain");
  assert.deepEqual([rejected.body.passport.status, rejected.body.passport.rejectReason], ["rejected", "Parked domain"]);
  assert.equal((await call("GET", passportPath(m), m.key)).body.passport.rejectReason, "Parked domain");
  const fetchedBefore = fetched.length;
  const unchanged = await call("POST", passportPath(m, "check"), m.key);
  assert.deepEqual([unchanged.status, unchanged.body.error], [409, "unchanged_since_rejection"]);
  assert.equal(fetched.length, fetchedBefore, "a refused resubmit spends no network check");
  const row = await h.passportRow(m);
  assert.deepEqual([row.status, row.reject_reason], ["rejected", "Parked domain"]);
});

it("a rejected owner who fixes a part (a new website) goes back to the queue with the old decision cleared", async () => {
  const m = await newMerchant("rejfix");
  await completePassport(m);
  await h.reject(m, "Parked domain");
  const moved = await call("POST", passportPath(m, "website"), m.key, { origin: "https://rejfix-real.example.com" });
  assert.equal(moved.body.passport.status, "rejected", "an edit alone does not resubmit");
  sites.set("rejfix-real.example.com", { html: metaPage(moved.body.token) });
  const resubmitted = await call("POST", passportPath(m, "check"), m.key);
  assert.deepEqual([resubmitted.status, resubmitted.body.passport.status, resubmitted.body.passport.rejectReason], [200, "ready", null]);
});

it("after the resubmit cooldown the same inputs may go back to the queue", async () => {
  const m = await newMerchant("rejwait");
  await completePassport(m);
  await h.reject(m, "Site was down");
  h.clock.now += 25 * HOUR_MS;
  const resubmitted = await call("POST", passportPath(m, "check"), m.key);
  assert.deepEqual([resubmitted.status, resubmitted.body.passport.status], [200, "ready"]);
});

it("the re-check job revokes an approved passport whose website proof is gone, and publish stops", async () => {
  const m = await newMerchant("recheck");
  await completePassport(m);
  await h.approve(m);
  await publishAs(m);
  const deps = passportDepsOf(h.ctx);
  assert.deepEqual((await recheckDuePassports(deps)).find((o) => o.merchantId === m.merchantId), undefined, "checked recently: not due");
  h.clock.now += 25 * HOUR_MS;
  sites.set(m.host, { html: "<html>the token was removed</html>" });
  const outcomes = await recheckDuePassports(deps);
  assert.deepEqual(outcomes.find((o) => o.merchantId === m.merchantId), { merchantId: m.merchantId, status: "revoked" });
  await publishDenied(m, "unverified_merchant"); // the verification approval gave is gone too
  const failed = await sql("SELECT result FROM passport_checks WHERE merchant_id = $1 AND kind = 'website' ORDER BY id DESC LIMIT 1", [m.merchantId]);
  assert.equal(failed[0].result, "fail");
  assert.ok((await sql("SELECT 1 FROM audit_events WHERE subject = $1 AND action = 'passport.revoke'", [m.merchantId])).length === 1);
  // Fixing the site puts it back in the queue, never straight back to approved.
  sites.set(m.host, { html: metaPage((await call("GET", passportPath(m), m.key)).body.passport.websiteToken) });
  assert.equal((await call("POST", passportPath(m, "check"), m.key)).body.passport.status, "ready");
});

it("suspending the merchant revokes its approved passport", async () => {
  const m = await newMerchant("suspend");
  await completePassport(m);
  await h.approve(m);
  const r = await call("POST", `/admin/merchants/${m.merchantId}/suspend`, "admin");
  assert.deepEqual([r.status, r.body.passportStatus], [200, "revoked"]);
  await call("POST", `/admin/merchants/${m.merchantId}/reinstate`, "admin");
  await publishDenied(m, "unverified_merchant");
});

it("owner checks that reach the network are rate limited per merchant", async () => {
  const m = await newMerchant("limited");
  await call("POST", passportPath(m, "website"), m.key, { origin: `https://${m.host}` });
  const statuses = [];
  for (let i = 0; i < 5; i += 1) statuses.push((await call("POST", passportPath(m, "check"), m.key)).status);
  assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
});

it("GET /me/passport finds the caller's own merchant and lists its listings with the server's offer verdict", async () => {
  const m = await newMerchant("mine", [
    { id: "off_mine_1", price: 900, description: "Good" },
    { id: "off_mine_free", price: 0, description: "Free" },
    { id: "off_mine_off", price: 900, description: "Hidden", active: false },
  ]);
  const other = await newMerchant("notmine");
  const mine = await call("GET", "/me/passport", m.key);
  assert.equal(mine.status, 200);
  assert.equal(mine.body.merchantId, m.merchantId);
  assert.equal(mine.body.passport.status, "incomplete");
  assert.deepEqual(mine.body.offers.map((o) => [o.id, o.eligible, o.reason]), [["off_mine_1", true, null], ["off_mine_free", false, "no_price"]],
    "only this merchant's active listings, never another merchant's");
  assert.deepEqual(Object.keys(mine.body.offers[0]).sort(), ["currency", "eligible", "id", "name", "priceMinor", "reason"]);
  assert.ok(!mine.body.offers.some((o) => o.id.startsWith(`off_${other.key}`)));
  // Write routes carry the same listings, so the panel never reads another route for them.
  const saved = await call("POST", passportPath(m, "nervixpay"), m.key, { nervixpayMerchantId: "demo_mine" });
  assert.deepEqual(saved.body.offers.map((o) => o.id), ["off_mine_1", "off_mine_free"]);
  assert.equal(saved.body.merchantId, m.merchantId);
});

it("GET /me/passport: 404 not_merchant without a merchant record, 401 signed out", async () => {
  const none = await call("GET", "/me/passport", "stranger");
  assert.deepEqual([none.status, none.body.error], [404, "not_merchant"]);
  assert.equal((await call("GET", "/me/passport", null)).status, 401);
});
