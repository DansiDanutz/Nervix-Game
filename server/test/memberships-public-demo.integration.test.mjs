/**
 * M3 public demo memberships (T9, T24) on a throwaway *_demo_* database and
 * the real API in NERVIX_WORLD_PUBLIC_DEMO=1 mode (NODE_ENV=production):
 *
 * - every money route (checkout, trial, cancel, the demo adapter, the
 *   webhook) is 403 demo_disabled;
 * - POST /memberships/demo is off unless NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1;
 * - with the flag, a signed-up, verified, profile-completed public account
 *   gets one demo membership (source 'demo', is_test, no order, no link),
 *   once, and the route is rate limited per client.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import pg from "pg";

import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";
import { pickTestPort } from "./helpers/ports.mjs";
import { SERVER_ENTRY } from "./helpers/server.mjs";

const ON_SLOT = 26;
const OFF_SLOT = 27;
const START_ATTEMPTS = 80;
const START_DELAY_MS = 100;
const available = pgAvailable();
const BASE_ENV = Object.freeze({ PATH: process.env.PATH, USER: process.env.USER, HOME: process.env.HOME });

let db;
let pool;
let on;
let off;
const children = [];

async function startDemoApi(port, extra) {
  const env = { ...BASE_ENV, NODE_ENV: "production", NERVIX_WORLD_PUBLIC_DEMO: "1", DATABASE_URL: db.url, PORT: String(port), ...extra };
  const child = spawn(process.execPath, [SERVER_ENTRY], { env, stdio: "ignore" });
  children.push(child);
  for (let i = 0; i < START_ATTEMPTS; i += 1) {
    if (child.exitCode !== null) throw new Error(`demo API exited with ${child.exitCode}`);
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return `http://127.0.0.1:${port}`;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, START_DELAY_MS));
  }
  throw new Error("demo API did not start");
}

/** As the deploy proxy does: the request is attributed to `client` through X-Forwarded-For. */
async function call(base, method, path, { body, cookie, client = "203.0.113.70" } = {}) {
  const headers = { "content-type": "application/json", "x-forwarded-for": client };
  if (cookie) headers.cookie = `nervix_session=${cookie}`;
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json(), setCookie: res.headers.get("set-cookie") };
}

/** A fresh public account through the real sign-up flow, profile completed. Returns its session cookie. */
async function publicPlayer(base, name, client) {
  const email = `${name}@example.com`;
  const signup = await call(base, "POST", "/auth/signup", { body: { email, displayName: name }, client });
  assert.ok(signup.body.devCode, JSON.stringify(signup.body));
  const verify = await call(base, "POST", "/auth/verify", { body: { email, code: signup.body.devCode }, client });
  const cookie = /nervix_session=([^;]+)/.exec(verify.setCookie)[1];
  assert.equal((await call(base, "POST", "/me/profile", { body: {}, cookie, client })).status, 200);
  return { cookie, userId: signup.body.userId };
}

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_demo_m3" });
  pool = new pg.Pool({ connectionString: db.url });
  on = await startDemoApi(await pickTestPort(ON_SLOT), { NERVIX_PUBLIC_DEMO_MEMBERSHIPS: "1" });
  off = await startDemoApi(await pickTestPort(OFF_SLOT), {});
});

test.after(async () => {
  for (const child of children) if (child.exitCode === null) child.kill();
  await pool?.end();
  db?.drop();
});

const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);

it("every money route stays disabled on the public demo, with or without the flag", async () => {
  const player = await publicPlayer(on, "money", "203.0.113.71");
  for (const base of [on, off]) {
    for (const path of ["/memberships/checkout", "/memberships/trial", "/memberships/cancel", "/memberships/demo/pay"]) {
      const r = await call(base, "POST", path, { body: { plan: "merchant", orderId: "mo_x" }, cookie: player.cookie, client: "203.0.113.71" });
      assert.deepEqual([r.status, r.body.error], [403, "demo_disabled"], `${base} ${path}`);
    }
    const hook = await fetch(`${base}/webhooks/nervixpay`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(hook.status, 403);
  }
  assert.equal((await call(on, "GET", "/memberships/plans")).status, 200, "the plans stay readable");
});

it("without NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1 the demo membership is refused and writes nothing", async () => {
  const player = await publicPlayer(off, "flagoff", "203.0.113.72");
  const r = await call(off, "POST", "/memberships/demo", { body: { plan: "merchant" }, cookie: player.cookie, client: "203.0.113.72" });
  assert.deepEqual([r.status, r.body.error], [403, "demo_memberships_disabled"]);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM entitlements WHERE user_id = $1", [player.userId])).rows[0].n, 0);
});

it("with the flag a new player takes one demo membership: no order, no link, is_test, once", async () => {
  const player = await publicPlayer(on, "taker", "203.0.113.73");
  assert.equal((await call(on, "GET", "/me", { cookie: player.cookie, client: "203.0.113.73" })).body.level, "browse");
  const r = await call(on, "POST", "/memberships/demo", { body: { plan: "both", priceMinor: 0 }, cookie: player.cookie, client: "203.0.113.73" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.demo, true);
  assert.equal(r.body.membership.plan, "both");
  assert.equal((await call(on, "GET", "/me", { cookie: player.cookie, client: "203.0.113.73" })).body.level, "build");
  const { rows } = await pool.query("SELECT kind, source, is_test, membership_order_id, ends_at - starts_at AS span FROM entitlements WHERE user_id = $1 ORDER BY kind", [player.userId]);
  assert.deepEqual(rows.map((w) => [w.kind, w.source, w.is_test, w.membership_order_id, w.span.days]), [
    ["creator_membership", "demo", true, null, 7],
    ["merchant_membership", "demo", true, null, 7],
  ]);
  assert.deepEqual((await pool.query("SELECT id FROM membership_orders WHERE buyer_id = $1", [player.userId])).rows, []);
  assert.deepEqual((await pool.query("SELECT payment_link_id FROM world_payment_links")).rows, []);

  const again = await call(on, "POST", "/memberships/demo", { body: { plan: "creator" }, cookie: player.cookie, client: "203.0.113.73" });
  assert.deepEqual([again.status, again.body.error], [409, "demo_membership_used"]);
});

it("concurrent demo grants for one player still yield exactly one", async () => {
  const player = await publicPlayer(on, "racer", "203.0.113.74");
  const results = await Promise.all(["creator", "merchant"].map((plan, i) =>
    call(on, "POST", "/memberships/demo", { body: { plan }, cookie: player.cookie, client: `203.0.113.${80 + i}` })));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM entitlements WHERE user_id = $1", [player.userId])).rows[0].n, 1);
});

it("signed-out and profile-less players get nothing, and the route is rate limited per client", async () => {
  assert.equal((await call(on, "POST", "/memberships/demo", { body: { plan: "merchant" }, client: "203.0.113.90" })).status, 401);
  const client = "203.0.113.91";
  const statuses = [];
  for (let i = 0; i < 4; i += 1) statuses.push((await call(on, "POST", "/memberships/demo", { body: { plan: "merchant" }, client })).status);
  assert.deepEqual(statuses, [401, 401, 401, 429]);
});
