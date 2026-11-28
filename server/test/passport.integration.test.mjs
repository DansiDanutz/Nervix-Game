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
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import pg from "pg";

import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";
import { createContext } from "../src/routes/context.mjs";
import { createRoutes } from "../src/routes/index.mjs";
import { createRequestHandler } from "../src/routes/dispatch.mjs";
import { requirePublish } from "../src/routes/guards.mjs";
import { passportDepsOf } from "../src/routes/passport-context.mjs";
import { recheckDuePassports } from "../src/passport-checks.mjs";
import { loadPassportConfig } from "../src/passport-config.mjs";

const available = pgAvailable();
const HOUR_MS = 3_600_000;
const FAST = Object.freeze({ fetchTimeoutMs: 500, dnsTimeoutMs: 300, bodyCapBytes: 4096, maxRedirects: 2 });
const PUBLIC = "93.184.216.34";

let db;
let pool;
let server;
let base;
let ctx;
let clock = Date.now();

/** The fake internet: host -> { address, txt, html, status }. */
const sites = new Map();
const fetched = [];
const website = Object.freeze({
  limits: FAST,
  lookup: async (host) => [{ address: sites.get(host)?.address ?? PUBLIC, family: 4 }],
  resolveTxt: async (name) => {
    const txt = sites.get(name.replace(/^_nervix\./, ""))?.txt;
    if (!txt) throw Object.assign(new Error("queryTxt ENODATA"), { code: "ENODATA" });
    return txt;
  },
  transport: async ({ url, address }) => {
    fetched.push({ host: url.hostname, address });
    const site = sites.get(url.hostname) ?? {};
    async function* body() {
      yield Buffer.from(site.html ?? "<html></html>");
    }
    return { status: site.status ?? 200, headers: {}, body: body(), remoteAddress: address };
  },
});
const metaPage = (token) => `<html><head><meta name="nervix-verify" content="${token}"></head></html>`;

const sql = async (text, values) => (await pool.query(text, values)).rows;
const sessionOf = (key) => `sess_m14_${key}`;
const userOf = (key) => `usr_m14_${key}`;

async function newUser(key, { role = "player", member = true } = {}) {
  const id = userOf(key);
  await pool.query(`INSERT INTO users (id, email, display_name, role, email_verified, profile_completed) VALUES ($1, $2, $1, $3, true, true)`,
    [id, `${id}@fixture.nervix.invalid`, role]);
  await pool.query("INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '1 day')", [sessionOf(key), id]);
  if (member) {
    await pool.query(`INSERT INTO entitlements (user_id, kind, starts_at, ends_at, source, is_test)
      VALUES ($1, 'merchant_membership', now() - interval '1 day', now() + interval '30 days', 'trial', true)`, [id]);
  }
  return id;
}

let plotIndex = 0;
/** A member with an unverified merchant, a house on a free plot, a catalogue and listings. */
async function newMerchant(key, listings = [{ id: `off_${key}_1`, price: 500, description: "A real thing" }]) {
  const owner = await newUser(key);
  const merchantId = `mer_m14_${key}`;
  await pool.query("INSERT INTO merchants (id, owner_id, business_type, name) VALUES ($1, $2, 'merchant', $1)", [merchantId, owner]);
  plotIndex += 1;
  const plot = `m14-plot-${plotIndex}`;
  await pool.query("INSERT INTO plots (id, district, template, sort_order) VALUES ($1, 'merchant-quarter', 'merchant_house', $2)", [plot, 5000 + plotIndex]);
  await pool.query(`INSERT INTO properties (id, owner_id, merchant_id, plot_id, slot_id, district, template, address, published)
    VALUES ($1, $2, $3, $4, $4, 'merchant-quarter', 'merchant_house', $5, false)`, [`prop_m14_${key}`, owner, merchantId, plot, `merchant-quarter/${plot}`]);
  await pool.query("INSERT INTO builders (id, owner_id, name, merchant_id) VALUES ($1, $2, $1, $3)", [`bld_m14_${key}`, owner, merchantId]);
  for (const l of listings) {
    await pool.query(`INSERT INTO builder_offerings (id, builder_id, name, description, price_minor, currency, active) VALUES ($1, $2, $1, $3, $4, 'USDC', $5)`,
      [l.id, `bld_m14_${key}`, l.description ?? null, l.price, l.active ?? true]);
  }
  return { key, owner, merchantId, propertyId: `prop_m14_${key}`, host: `${key}.shop.example.com` };
}

async function call(method, path, who, body) {
  const headers = { "content-type": "application/json" };
  if (who) headers.authorization = `Bearer ${sessionOf(who)}`;
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

const passportPath = (m, part = "") => `/merchants/${m.merchantId}/passport${part ? `/${part}` : ""}`;

/** Sets all three parts and runs the owner's check; the site proves itself with the meta tag. */
async function completePassport(m, { nervixpay = `demo_${m.key}` } = {}) {
  assert.equal((await call("POST", passportPath(m, "nervixpay"), m.key, { nervixpayMerchantId: nervixpay })).status, 200);
  const site = await call("POST", passportPath(m, "website"), m.key, { origin: `https://${m.host}` });
  assert.equal(site.status, 200, JSON.stringify(site.body));
  sites.set(m.host, { html: metaPage(site.body.token) });
  assert.equal((await call("POST", passportPath(m, "offer"), m.key, { listingId: `off_${m.key}_1` })).status, 200);
  const checked = await call("POST", passportPath(m, "check"), m.key);
  assert.equal(checked.status, 200, JSON.stringify(checked.body));
  return { token: site.body.token, checked };
}

const publishAs = (m, propertyId = m.propertyId) => requirePublish(ctx, { req: { headers: { authorization: `Bearer ${sessionOf(m.key)}` } } }, propertyId);
const publishDenied = (m, code) => assert.rejects(publishAs(m), (e) => e.code === code, code);
const merchantVerified = async (m) => (await sql("SELECT verified_at FROM merchants WHERE id = $1", [m.merchantId]))[0].verified_at !== null;

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_m14" });
  pool = new pg.Pool({ connectionString: db.url });
  const env = { DATABASE_URL: db.url, NODE_ENV: "test" };
  ctx = { ...createContext({ env }), env, passport: { website, now: () => clock, config: loadPassportConfig({}) } };
  server = http.createServer(createRequestHandler(createRoutes(ctx)));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  await newUser("admin", { role: "admin", member: false });
  await newUser("stranger");
});

test.after(async () => {
  server?.close();
  await ctx?.db.store?.close();
  await pool?.end();
  db?.drop();
});

const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);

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

  const approved = await call("POST", `/admin/passports/${m.merchantId}/approve`, "admin");
  assert.deepEqual([approved.status, approved.body.passport.status, approved.body.passport.decidedBy], [200, "approved", userOf("admin")]);
  assert.equal(await merchantVerified(m), true);
  const ctxOut = await publishAs(m);
  assert.equal(ctxOut.passport.status, "approved");
  const audits = await sql("SELECT action FROM audit_events WHERE subject = $1 ORDER BY id", [m.merchantId]);
  assert.ok(audits.some((a) => a.action === "passport.approve"));
});

it("publish needs an active merchant membership on top of the approved passport and verified merchant", async () => {
  const m = await newMerchant("lapsing");
  await completePassport(m);
  assert.equal((await call("POST", `/admin/passports/${m.merchantId}/approve`, "admin")).status, 200);
  await publishAs(m);
  await pool.query("UPDATE entitlements SET ends_at = now() - interval '1 hour', starts_at = now() - interval '31 days' WHERE user_id = $1", [m.owner]);
  await publishDenied(m, "insufficient_level");
});

it("publish 403 without an approved passport, even for a verified merchant", async () => {
  const m = await newMerchant("noapprove");
  await pool.query("UPDATE merchants SET verified_at = now() WHERE id = $1", [m.merchantId]);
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
  await pool.query("UPDATE builder_offerings SET price_minor = 0 WHERE id = 'off_offers_1'");
  const r = await call("POST", passportPath(m, "check"), m.key);
  assert.deepEqual(r.body.checks.find((c) => c.kind === "offer").detail, { reason: "no_price" });
});

it("NervixPay: an unknown account is refused and a second merchant cannot reuse an account", async () => {
  const a = await newMerchant("npa");
  const b = await newMerchant("npb");
  const unknown = await call("POST", passportPath(a, "nervixpay"), a.key, { nervixpayMerchantId: "npm_real_unknown" });
  assert.deepEqual([unknown.status, unknown.body.error], [422, "nervixpay_not_found"]);
  assert.equal((await call("POST", passportPath(a, "nervixpay"), a.key, { nervixpayMerchantId: "demo_shared" })).status, 200);
  const reuse = await call("POST", passportPath(b, "nervixpay"), b.key, { nervixpayMerchantId: "demo_shared" });
  assert.deepEqual([reuse.status, reuse.body.error], [409, "nervixpay_in_use"]);
  const bad = await call("POST", passportPath(b, "nervixpay"), b.key, { nervixpayMerchantId: "../../admin" });
  assert.deepEqual([bad.status, bad.body.error], [400, "invalid_nervixpay_id"]);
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

it("reject needs a reason; the owner's own check resubmits a fixed passport to the queue", async () => {
  const m = await newMerchant("rejected");
  await completePassport(m);
  const noReason = await call("POST", `/admin/passports/${m.merchantId}/reject`, "admin", {});
  assert.deepEqual([noReason.status, noReason.body.error], [400, "invalid_reason"]);
  const rejected = await call("POST", `/admin/passports/${m.merchantId}/reject`, "admin", { reason: "Parked domain" });
  assert.deepEqual([rejected.body.passport.status, rejected.body.passport.rejectReason], ["rejected", "Parked domain"]);
  assert.equal((await call("GET", passportPath(m), m.key)).body.passport.rejectReason, "Parked domain");
  const resubmitted = await call("POST", passportPath(m, "check"), m.key);
  assert.deepEqual([resubmitted.body.passport.status, resubmitted.body.passport.rejectReason], ["ready", null]);
});

it("the re-check job revokes an approved passport whose website proof is gone, and publish stops", async () => {
  const m = await newMerchant("recheck");
  await completePassport(m);
  await call("POST", `/admin/passports/${m.merchantId}/approve`, "admin");
  await publishAs(m);
  const deps = passportDepsOf(ctx);
  assert.deepEqual((await recheckDuePassports(deps)).find((o) => o.merchantId === m.merchantId), undefined, "checked recently: not due");
  clock += 25 * HOUR_MS;
  sites.set(m.host, { html: "<html>the token was removed</html>" });
  const outcomes = await recheckDuePassports(deps);
  assert.deepEqual(outcomes.find((o) => o.merchantId === m.merchantId), { merchantId: m.merchantId, status: "revoked" });
  await publishDenied(m, "passport_required");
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
  await call("POST", `/admin/passports/${m.merchantId}/approve`, "admin");
  const r = await call("POST", `/admin/merchants/${m.merchantId}/suspend`, "admin");
  assert.deepEqual([r.status, r.body.passportStatus], [200, "revoked"]);
  await call("POST", `/admin/merchants/${m.merchantId}/reinstate`, "admin");
  await publishDenied(m, "passport_required");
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
