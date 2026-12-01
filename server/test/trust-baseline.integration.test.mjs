/**
 * M1 platform safety baseline over HTTP, on a throwaway Postgres database with
 * the slice fixtures plus a few M1-only rows:
 *   T1 campaign writes need the verified merchant owner; the price comes from
 *      ad_placements; /pay never trusts a body `verified` flag;
 *   T2 one merchant's agent config never changes another house's assistant;
 *   merchant product lists follow the catalogue visibility rule.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import pg from "pg";

import { applySliceFixtures, SESSIONS, SUBSCRIBERS } from "../seed/slice-fixtures.mjs";
import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";
import { pickTestPort } from "./helpers/ports.mjs";
import { startServer } from "./helpers/server.mjs";

const PORT_SLOT = 17;
const available = pgAvailable();
const PLACEMENT = Object.freeze({ id: "m1-board", priceMinor: 7000, currency: "EUR" });

/** M1-only merchants beyond the shared fixtures: [key, user, merchant, verified, suspended, published]. */
const EXTRA = Object.freeze([
  ["susp", "usr_m1_susp", "mer_m1_susp", true, true, true],
  ["unpub", "usr_m1_unpub", "mer_m1_unpub", true, false, false],
]);
const SUSPENDED_PLACEMENT = "m1-board-susp";
const SUSPENDED_CAMPAIGNS = Object.freeze(["cmp_m1_susp_pause", "cmp_m1_susp_cancel"]);
const SCHEDULED_CAMPAIGN = "cmp_m1_sched";
const sessionOf = (key) => SESSIONS[key] ?? `sess_m1_${key}`;

let db;
let pool;
let server;

async function seedExtras() {
  const q = (text, values) => pool.query(text, values);
  await q(`INSERT INTO ad_placements (id, district, kind, slot_id, price_minor, currency) VALUES ($1, 'merchant-quarter', 'noticeboard', 'slot-m1', $2, $3)`,
    [PLACEMENT.id, PLACEMENT.priceMinor, PLACEMENT.currency]);
  await q(`INSERT INTO ad_placements (id, district, kind, slot_id, price_minor, currency) VALUES ($1, 'merchant-quarter', 'noticeboard', 'slot-m1-susp', $2, $3)`,
    [SUSPENDED_PLACEMENT, PLACEMENT.priceMinor, PLACEMENT.currency]);
  for (const [key, user, merchant, verified, suspended, published] of EXTRA) {
    await q(`INSERT INTO users (id, email, display_name, role, email_verified, profile_completed) VALUES ($1, $2, $1, 'player', true, true)`,
      [user, `${user}@fixture.nervix.invalid`]);
    await q("INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '1 day')", [sessionOf(key), user]);
    await q(`INSERT INTO merchants (id, owner_id, business_type, name, verified_at, suspended) VALUES ($1, $2, 'merchant', $1, CASE WHEN $3 THEN now() END, $4)`,
      [merchant, user, verified, suspended]);
    await q(`INSERT INTO properties (id, owner_id, merchant_id, slot_id, district, template, address, published)
             VALUES ($1, $2, $3, $1, 'merchant-quarter', 'merchant_house', $1, $4)`, [`prop_${merchant}`, user, merchant, published]);
  }
  for (const merchant of ["mer_m1_susp", "mer_m1_unpub", "mer_unverified", "mer_openplayers"]) {
    await q(`INSERT INTO products (merchant_id, sku, name, unit_amount_minor, currency, fulfillment) VALUES ($1, $2, 'M1 item', 100, 'EUR', 'digital')`,
      [merchant, `m1-${merchant}`]);
  }
  // A connected app with merchant config (L1: only the owner may read it).
  await q(`INSERT INTO apps (id, name, category, integration) VALUES ('m1-app', 'M1 App', 'booking', 'link') ON CONFLICT (id) DO NOTHING`);
  await q(`INSERT INTO merchant_app_connections (merchant_id, app_id, config, health) VALUES ('mer_openplayers', 'm1-app', $1, 'demo')`, [JSON.stringify({ calendarUrl: "https://cal.example/private" })]);
  // A paid campaign scheduled far ahead: only the server clock may activate it (M2).
  await q(`INSERT INTO campaigns (id, merchant_id, owner_id, placement_id, creative, state, starts_at, ends_at, paid_at)
           VALUES ($1, 'mer_openplayers', 'usr_openplayers', $2, $3, 'scheduled', '2040-01-01T00:00:00Z', '2040-01-08T00:00:00Z', now())`,
    [SCHEDULED_CAMPAIGN, PLACEMENT.id, JSON.stringify({ priceMinor: PLACEMENT.priceMinor, currency: PLACEMENT.currency })]);
  // Live campaigns of the merchant that gets suspended: its owner must still be able to stop them.
  for (const id of SUSPENDED_CAMPAIGNS) {
    await q(`INSERT INTO campaigns (id, merchant_id, owner_id, placement_id, creative, state, starts_at, ends_at, paid_at)
             VALUES ($1, 'mer_m1_susp', 'usr_m1_susp', $2, $3, 'active', '2020-01-01T00:00:00Z', '2099-01-01T00:00:00Z', now())`,
      [id, SUSPENDED_PLACEMENT, JSON.stringify({ priceMinor: PLACEMENT.priceMinor, currency: PLACEMENT.currency })]);
  }
}

async function call(method, path, who, body) {
  const headers = { "content-type": "application/json" };
  if (who) headers.authorization = `Bearer ${sessionOf(who)}`;
  const res = await fetch(`${server.base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
}

const sql = async (text, values) => (await pool.query(text, values)).rows;
const campaignRow = async (id) => (await sql("SELECT merchant_id, owner_id, state, creative FROM campaigns WHERE id = $1", [id]))[0] ?? null;
const draft = (id, merchantId, extra = {}) => ({
  id, merchantId, placementId: PLACEMENT.id, startsAt: "2031-01-01T00:00:00Z", endsAt: "2031-01-08T00:00:00Z", creative: { text: "M1" }, ...extra,
});

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_m1" });
  pool = new pg.Pool({ connectionString: db.url });
  await applySliceFixtures(pool);
  await seedExtras();
  const subscribers = [...SUBSCRIBERS, ...EXTRA.map(([, user]) => user)];
  server = await startServer({ port: await pickTestPort(PORT_SLOT), env: { DATABASE_URL: db.url, NERVIX_WORLD_TEST_SUBSCRIBER: subscribers.join(",") } });
});

test.after(async () => {
  server?.stop();
  await pool?.end();
  db?.drop();
});

const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);

// ---------- T1: campaigns ----------

it("an anonymous campaign create is 401 and writes nothing", async () => {
  const res = await call("POST", "/campaigns", null, draft("cmp_m1_anon", "mer_openplayers"));
  assert.equal(res.status, 401);
  assert.equal(await campaignRow("cmp_m1_anon"), null);
});

it("a non-owner cannot create a campaign for someone else's merchant", async () => {
  for (const who of ["visitor", "test", "unverified"]) {
    const res = await call("POST", "/campaigns", who, draft(`cmp_m1_${who}`, "mer_openplayers"));
    assert.equal(res.status, 403, who);
    assert.equal(await campaignRow(`cmp_m1_${who}`), null, who);
  }
});

it("the owner creates a campaign priced by the placement, never by the body", async () => {
  const res = await call("POST", "/campaigns", "openplayers", draft("cmp_m1_own", "mer_openplayers", { priceMinor: 1, currency: "USD" }));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.campaign.priceMinor, PLACEMENT.priceMinor);
  assert.equal(res.body.campaign.currency, PLACEMENT.currency);
  const row = await campaignRow("cmp_m1_own");
  assert.equal(row.owner_id, "usr_openplayers");
  assert.equal(row.merchant_id, "mer_openplayers");
  assert.equal(row.creative.priceMinor, PLACEMENT.priceMinor);
});

it("an unknown placement is refused", async () => {
  const res = await call("POST", "/campaigns", "openplayers", draft("cmp_m1_noplace", "mer_openplayers", { placementId: "nowhere" }));
  assert.equal(res.status, 400);
  assert.equal(await campaignRow("cmp_m1_noplace"), null);
});

it("an existing campaign id cannot be taken over by another owner", async () => {
  const res = await call("POST", "/campaigns", "test", draft("cmp_m1_own", "mer_test"));
  assert.equal(res.status, 400);
  const row = await campaignRow("cmp_m1_own");
  assert.equal(row.merchant_id, "mer_openplayers");
  assert.equal(row.state, "draft");
});

it("pause, cancel and the other transitions need the campaign's owner", async () => {
  for (const action of ["pause", "cancel", "resume", "request-payment", "tick"]) {
    assert.equal((await call("POST", `/campaigns/cmp_m1_own/${action}`, null, {})).status, 401, `anon ${action}`);
    assert.equal((await call("POST", `/campaigns/cmp_m1_own/${action}`, "test", {})).status, 403, `non-owner ${action}`);
  }
  assert.equal((await campaignRow("cmp_m1_own")).state, "draft");
});

it("pay with a body verified:true is 403, even for the owner, and the state stays", async () => {
  const requested = await call("POST", "/campaigns/cmp_m1_own/request-payment", "openplayers", {});
  assert.equal(requested.status, 200);
  for (const who of [null, "test", "openplayers"]) {
    const res = await call("POST", "/campaigns/cmp_m1_own/pay", who, { verified: true });
    assert.equal(res.status, 403, String(who));
  }
  const row = await campaignRow("cmp_m1_own");
  assert.equal(row.state, "awaiting_payment");
  assert.equal((await call("GET", "/placements/m1-board/servable")).body.servable, false);
});

it("the owner may cancel their own campaign", async () => {
  const res = await call("POST", "/campaigns/cmp_m1_own/cancel", "openplayers", {});
  assert.equal(res.status, 200);
  assert.equal((await campaignRow("cmp_m1_own")).state, "cancelled");
});

it("a suspended merchant's owner can still pause and cancel, but not resume, their live campaign", async () => {
  const [pauseId, cancelId] = SUSPENDED_CAMPAIGNS;
  assert.equal((await call("POST", `/campaigns/${cancelId}/cancel`, "test", {})).status, 403, "a stranger still may not");
  assert.equal((await call("POST", `/campaigns/${pauseId}/pause`, "test", {})).status, 403, "a stranger still may not");

  const paused = await call("POST", `/campaigns/${pauseId}/pause`, "susp", {});
  assert.equal(paused.status, 200, JSON.stringify(paused.body));
  assert.equal((await campaignRow(pauseId)).state, "paused");
  assert.equal((await call("POST", `/campaigns/${pauseId}/resume`, "susp", {})).status, 403, "resuming would serve the ad again");
  assert.equal((await campaignRow(pauseId)).state, "paused");

  const cancelled = await call("POST", `/campaigns/${cancelId}/cancel`, "susp", {});
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
  assert.equal((await campaignRow(cancelId)).state, "cancelled");
  assert.equal((await call("GET", `/placements/${SUSPENDED_PLACEMENT}/servable`)).body.servable, false, "M1: the paused ad no longer serves");
});

it("M2: tick runs on the server clock; a body `now` cannot activate a campaign before its slot", async () => {
  const res = await call("POST", `/campaigns/${SCHEDULED_CAMPAIGN}/tick`, "openplayers", { now: "2040-01-02T00:00:00Z" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.campaign.state, "scheduled");
  assert.equal((await campaignRow(SCHEDULED_CAMPAIGN)).state, "scheduled");
});

// ---------- T4: devCode is never handed to a rebound Host ----------

it("sign-in through a DNS-rebound Host is refused before any code is issued", async () => {
  const { port } = new URL(server.base);
  const status = await new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: "POST", path: "/auth/login",
      headers: { "content-type": "application/json", host: `rebind.attacker.test:${port}`, origin: `http://rebind.attacker.test:${port}` } },
    (res) => (res.resume(), res.on("end", () => resolve(res.statusCode))));
    req.on("error", reject);
    req.end(JSON.stringify({ email: "usr_m1_susp@fixture.nervix.invalid" }));
  });
  assert.equal(status, 421);
  assert.equal((await sql("SELECT count(*)::int AS n FROM verification_codes WHERE email = 'usr_m1_susp@fixture.nervix.invalid'"))[0]?.n ?? 0, 0);
});

it("H2: a devCode run refuses proxied or public-origin sign-in before any code is issued", async () => {
  const email = "usr_m1_susp@fixture.nervix.invalid";
  for (const extra of [{ "x-forwarded-for": "203.0.113.9" }, { forwarded: "for=203.0.113.9" }, { origin: "https://world.example" }]) {
    const res = await fetch(`${server.base}/auth/login`, { method: "POST", headers: { "content-type": "application/json", ...extra }, body: JSON.stringify({ email }) });
    const body = await res.json();
    assert.equal(res.status, 403, JSON.stringify(extra));
    assert.equal(body.error, "devcode_local_only");
    assert.equal(body.devCode, undefined);
  }
  assert.equal((await sql("SELECT count(*)::int AS n FROM verification_codes WHERE email = $1", [email]))[0].n, 0);
});

// ---------- H1: a sign-in code is burnt after five wrong tries ----------

it("five wrong codes burn the stored code; the right one then signs nobody in", async () => {
  const email = "usr_m1_unpub@fixture.nervix.invalid";
  const login = await call("POST", "/auth/login", null, { email });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const wrong = login.body.devCode === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i += 1) {
    const res = await call("POST", "/auth/verify", null, { email, code: wrong });
    assert.equal(res.body.error, "mismatch", `try ${i + 1}`);
  }
  const [row] = await sql("SELECT failed_attempts, consumed_at FROM verification_codes WHERE email = $1 ORDER BY id DESC LIMIT 1", [email]);
  assert.equal(row.failed_attempts, 5);
  assert.notEqual(row.consumed_at, null, "the code row is burnt");
  const late = await call("POST", "/auth/verify", null, { email, code: login.body.devCode });
  assert.notEqual(late.body.verified, true);
  assert.equal((await sql("SELECT count(*)::int AS n FROM sessions WHERE user_id = 'usr_m1_unpub'"))[0].n, 1, "only the seeded session exists");
});

// ---------- T2: per-merchant agent config ----------

it("merchant A's agent PATCH leaves merchant B's house on the default assistant", async () => {
  const ask = () => call("POST", "/agent/prop_test/message", "visitor", { message: "help", tool: "request_support", args: { message: "help" } });
  const before = await ask();
  assert.equal(before.status, 200);
  assert.equal(before.body.denied, undefined, "the default assistant may request support");

  const patch = await call("PATCH", "/merchants/mer_openplayers/agent", "openplayers", { propertyId: "prop_openplayers", name: "Ava", tone: "formal", languages: ["en"], allowed_actions: ["search_catalog"] });
  assert.equal(patch.status, 200);
  const rows = await sql("SELECT id, agent_config FROM merchants WHERE id IN ('mer_openplayers', 'mer_test') ORDER BY id");
  assert.equal(rows[0].agent_config.name, "Ava");
  assert.deepEqual(rows[0].agent_config.allowed_actions, ["search_catalog"]);
  assert.equal(rows[1].agent_config, null);

  const after = await ask();
  assert.equal(after.status, 200);
  assert.equal(after.body.denied, undefined, "B's assistant kept the default tools");
  const own = await call("POST", "/agent/prop_openplayers/message", "visitor", { message: "help", tool: "request_support", args: { message: "help" } });
  assert.equal(own.body.denied, "request_support", "A's own house runs A's config");
});

// ---------- merchant product visibility ----------

it("strangers get 404 for suspended, unverified and unpublished merchants' products", async () => {
  for (const merchant of ["mer_m1_susp", "mer_m1_unpub", "mer_unverified", "mer_nope"]) {
    for (const who of [null, "visitor", "openplayers"]) {
      const res = await call("GET", `/merchants/${merchant}/products`, who);
      assert.equal(res.status, 404, `${who} ${merchant}`);
      assert.equal(res.body.items, undefined, `${who} ${merchant}`);
    }
  }
});

it("owners see their full list; a published, verified merchant is public", async () => {
  for (const [who, merchant] of [["susp", "mer_m1_susp"], ["unpub", "mer_m1_unpub"], ["unverified", "mer_unverified"]]) {
    const res = await call("GET", `/merchants/${merchant}/products`, who);
    assert.equal(res.status, 200, who);
    assert.deepEqual(res.body.items.map((i) => i.sku), [`m1-${merchant}`], who);
  }
  const open = await call("GET", "/merchants/mer_openplayers/products", null);
  assert.equal(open.status, 200);
  assert.ok(open.body.items.some((i) => i.sku === "m1-mer_openplayers"));
});

it("M3: a published house of a suspended merchant has no public catalogue; a listed one does", async () => {
  for (const who of ["visitor", "openplayers"]) {
    const res = await call("GET", "/businesses/prop_mer_m1_susp/catalog", who);
    assert.equal(res.body.error, "not_found", String(who));
    assert.equal(res.body.items, undefined, String(who));
  }
  const open = await call("GET", "/businesses/prop_openplayers/catalog", "visitor");
  assert.equal(open.status, 200, JSON.stringify(open.body));
  assert.ok(open.body.items.some((i) => i.sku === "m1-mer_openplayers"));
});

it("L1: a merchant's app config is shown only to its owner", async () => {
  const appOf = (res) => res.body.apps.find((a) => a.id === "m1-app");
  for (const who of [null, "visitor", "test"]) {
    const res = await call("GET", "/merchants/mer_openplayers/apps", who);
    assert.equal(res.status, 200, String(who));
    assert.equal(appOf(res).connected, true, String(who));
    assert.equal(appOf(res).config, undefined, String(who));
  }
  const own = await call("GET", "/merchants/mer_openplayers/apps", "openplayers");
  assert.deepEqual(appOf(own).config, { calendarUrl: "https://cal.example/private" });
});
