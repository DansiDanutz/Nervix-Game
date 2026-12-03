/**
 * Shared harness for the Business Passport integration tests: a throwaway
 * Postgres database and the real route table and dispatcher in-process, with a
 * fake resolver and transport for the website check. No test touches real DNS,
 * the internet or NervixPay (the demo account adapter is used, since live
 * payments are off).
 */
import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import pg from "pg";

import { pgAvailable, createThrowawayDb } from "./db.mjs";
import { createContext } from "../../src/routes/context.mjs";
import { createRoutes } from "../../src/routes/index.mjs";
import { createRequestHandler } from "../../src/routes/dispatch.mjs";
import { requirePublish } from "../../src/routes/guards.mjs";
import { loadPassportConfig } from "../../src/passport-config.mjs";

export const HOUR_MS = 3_600_000;
export const PUBLIC = "93.184.216.34";
const FAST = Object.freeze({ fetchTimeoutMs: 500, dnsTimeoutMs: 300, bodyCapBytes: 4096, maxRedirects: 2 });

export const metaPage = (token) => `<html><head><meta name="nervix-verify" content="${token}"></head></html>`;
export const sessionOf = (key) => `sess_m14_${key}`;
export const userOf = (key) => `usr_m14_${key}`;
export const passportPath = (m, part = "") => `/merchants/${m.merchantId}/passport${part ? `/${part}` : ""}`;

/** The fake internet: host -> { address, txt, html, status }; `fetched` records every connection. */
function fakeWebsite(sites, fetched) {
  return Object.freeze({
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
}

/**
 * Registers before/after hooks for one test file and returns its helpers.
 * `env` and `config` extend the test server's environment and passport config.
 */
export function passportHarness({ prefix = "nervix_world_m14", config = {}, env: extraEnv = {}, stagingMerchantFetch } = {}) {
  const available = pgAvailable();
  const sites = new Map();
  const fetched = [];
  const clock = { now: Date.now() };
  const h = { available, sites, fetched, clock, ctx: null, pool: null, base: null };
  let db;
  let server;

  test.before(async () => {
    if (!available) return;
    db = createThrowawayDb({ prefix });
    h.pool = new pg.Pool({ connectionString: db.url });
    const env = { ...extraEnv, DATABASE_URL: db.url, NODE_ENV: "test" };
    const passport = { website: fakeWebsite(sites, fetched), now: () => clock.now, config: { ...loadPassportConfig({}), ...config } };
    h.ctx = { ...createContext({ env, stagingMerchantFetch }), env, passport };
    server = http.createServer(createRequestHandler(createRoutes(h.ctx)));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    h.base = `http://127.0.0.1:${server.address().port}`;
    await h.newUser("admin", { role: "admin", member: false });
    await h.newUser("stranger");
  });

  test.after(async () => {
    server?.close();
    await h.ctx?.db.store?.close();
    await h.pool?.end();
    db?.drop();
  });

  h.it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);
  h.sql = async (text, values) => (await h.pool.query(text, values)).rows;

  h.newUser = async (key, { role = "player", member = true } = {}) => {
    const id = userOf(key);
    await h.pool.query(`INSERT INTO users (id, email, display_name, role, email_verified, profile_completed) VALUES ($1, $2, $1, $3, true, true)`,
      [id, `${id}@fixture.nervix.invalid`, role]);
    await h.pool.query("INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '1 day')", [sessionOf(key), id]);
    if (member) {
      await h.pool.query(`INSERT INTO entitlements (user_id, kind, starts_at, ends_at, source, is_test)
        VALUES ($1, 'merchant_membership', now() - interval '1 day', now() + interval '30 days', 'trial', true)`, [id]);
    }
    return id;
  };

  let plotIndex = 0;
  /** A member with an unverified merchant, a house on a free plot it holds, a catalogue and listings. */
  h.newMerchant = async (key, listings = [{ id: `off_${key}_1`, price: 500, description: "A real thing" }]) => {
    const owner = await h.newUser(key);
    const merchantId = `mer_m14_${key}`;
    await h.pool.query("INSERT INTO merchants (id, owner_id, business_type, name) VALUES ($1, $2, 'merchant', $1)", [merchantId, owner]);
    plotIndex += 1;
    const plot = `${prefix}-plot-${plotIndex}`;
    await h.pool.query("INSERT INTO plots (id, district, template, sort_order) VALUES ($1, 'merchant-quarter', 'merchant_house', $2)", [plot, 5000 + plotIndex]);
    await h.pool.query(`INSERT INTO properties (id, owner_id, merchant_id, plot_id, slot_id, district, template, address, published)
      VALUES ($1, $2, $3, $4, $4, 'merchant-quarter', 'merchant_house', $5, false)`, [`prop_m14_${key}`, owner, merchantId, plot, `merchant-quarter/${plot}`]);
    // Publishing a never-opened house needs its owner's live plot hold (M4).
    await h.pool.query(`INSERT INTO plot_holds (plot_id, user_id, merchant_id, property_id, expires_at)
      VALUES ($1, $2, $3, $4, now() + interval '1 day')`, [plot, owner, merchantId, `prop_m14_${key}`]);
    await h.pool.query("INSERT INTO builders (id, owner_id, name, merchant_id) VALUES ($1, $2, $1, $3)", [`bld_m14_${key}`, owner, merchantId]);
    for (const l of listings) {
      await h.pool.query(`INSERT INTO builder_offerings (id, builder_id, name, description, price_minor, currency, active) VALUES ($1, $2, $1, $3, $4, 'USDC', $5)`,
        [l.id, `bld_m14_${key}`, l.description ?? null, l.price, l.active ?? true]);
    }
    return { key, owner, merchantId, propertyId: `prop_m14_${key}`, builderId: `bld_m14_${key}`, host: `${key}.shop.example.com` };
  };

  h.call = async (method, path, who, body) => {
    const headers = { "content-type": "application/json" };
    if (who) headers.authorization = `Bearer ${sessionOf(who)}`;
    const res = await fetch(`${h.base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };

  /** Sets all three parts and runs the owner's check; the site proves itself with the meta tag. */
  h.completePassport = async (m, { nervixpay = `demo_${m.key}` } = {}) => {
    assert.equal((await h.call("POST", passportPath(m, "nervixpay"), m.key, { nervixpayMerchantId: nervixpay })).status, 200);
    const site = await h.call("POST", passportPath(m, "website"), m.key, { origin: `https://${m.host}` });
    assert.equal(site.status, 200, JSON.stringify(site.body));
    sites.set(m.host, { html: metaPage(site.body.token) });
    assert.equal((await h.call("POST", passportPath(m, "offer"), m.key, { listingId: `off_${m.key}_1` })).status, 200);
    const checked = await h.call("POST", passportPath(m, "check"), m.key);
    assert.equal(checked.status, 200, JSON.stringify(checked.body));
    return { token: site.body.token, checked };
  };

  /** The admin's queue row for `m` (status ready by default). */
  h.queued = async (m, status = "ready") => (await h.call("GET", `/admin/passports?status=${status}`, "admin")).body.passports
    .find((p) => p.merchantId === m.merchantId);

  /** Approves `m` as the admin, sending back the version the queue showed. */
  h.approve = async (m) => {
    const row = await h.queued(m);
    return h.call("POST", `/admin/passports/${m.merchantId}/approve`, "admin", { version: row?.version });
  };

  h.reject = async (m, reason) => {
    const row = await h.queued(m);
    return h.call("POST", `/admin/passports/${m.merchantId}/reject`, "admin", { reason, version: row?.version });
  };

  h.publishAs = (m, propertyId = m.propertyId) => requirePublish(h.ctx, { req: { headers: { authorization: `Bearer ${sessionOf(m.key)}` } } }, propertyId);
  h.publishDenied = (m, code) => assert.rejects(h.publishAs(m), (e) => e.code === code, code);
  h.merchantVerified = async (m) => (await h.sql("SELECT verified_at FROM merchants WHERE id = $1", [m.merchantId]))[0].verified_at !== null;
  h.passportRow = async (m) => (await h.sql("SELECT * FROM business_passports WHERE merchant_id = $1", [m.merchantId]))[0];

  return h;
}
