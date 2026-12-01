/**
 * Public demo end to end on a throwaway *_demo_* database: the public demo seed
 * (idempotent, no sessions, no admin), the real API in NERVIX_WORLD_PUBLIC_DEMO=1
 * mode (NODE_ENV=production), and scripts/deploy/serve.mjs in front of it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import WebSocket from "ws";

import { applySliceFixtures, SESSIONS } from "../seed/fixtures/index.mjs";
import { applyWalkers, WALKERS } from "../seed/fixtures/walkers.mjs";
import { pgAvailable, createThrowawayDb, databaseUrl } from "./helpers/db.mjs";
import { pickTestPort } from "./helpers/ports.mjs";
import { SERVER_ENTRY } from "./helpers/server.mjs";
import { createServeServer } from "../../scripts/deploy/serve.mjs";

const SEED = fileURLToPath(new URL("../seed/public-demo.mjs", import.meta.url));
const API_SLOT = 20;
const START_ATTEMPTS = 80;
const START_DELAY_MS = 100;
const available = pgAvailable();
const FIXTURE_SESSION_IDS = [...Object.values(SESSIONS), ...WALKERS.map((w) => w.sessionId)];

let db;
let pool;
let api;
let web;
let base;
/** A minimal environment, like launchd's: PATH plus the user name libpq needs, nothing secret. */
const BASE_ENV = Object.freeze({ PATH: process.env.PATH, USER: process.env.USER, HOME: process.env.HOME });
const sql = async (text, values) => (await pool.query(text, values)).rows;

const runSeed = (url) => spawnSync(process.execPath, [SEED], { env: { ...BASE_ENV, DATABASE_URL: url }, encoding: "utf8", timeout: 30000 });

async function startDemoApi(port) {
  const env = { ...BASE_ENV, NODE_ENV: "production", NERVIX_WORLD_PUBLIC_DEMO: "1", DATABASE_URL: db.url, PORT: String(port) };
  const child = spawn(process.execPath, [SERVER_ENTRY], { env, stdio: "ignore" });
  for (let i = 0; i < START_ATTEMPTS; i += 1) {
    if (child.exitCode !== null) throw new Error(`demo API exited with ${child.exitCode}`);
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return child;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, START_DELAY_MS));
  }
  child.kill();
  throw new Error("demo API did not start");
}

async function call(method, path, { body, cookie } = {}) {
  // As tailscaled does: the proxy attributes the request to this client address.
  const headers = { "content-type": "application/json", "x-forwarded-for": "203.0.113.50" };
  if (cookie) headers.cookie = `nervix_session=${cookie}`;
  const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json(), setCookie: res.headers.get("set-cookie") };
}

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_demo_t" });
  pool = new pg.Pool({ connectionString: db.url });
  // A database that once had the dev fixtures, sessions and walkers applied.
  await applySliceFixtures(pool);
  await applyWalkers((text, values) => pool.query(text, values));
});

test.after(async () => {
  if (web) await new Promise((done) => { web.closeAllConnections?.(); web.close(() => done()); });
  if (api && api.exitCode === null) api.kill();
  await pool?.end();
  db?.drop();
});

test("the public demo seed refuses a database whose name lacks 'demo'", { skip: !available && "no local Postgres" }, () => {
  const run = runSeed(databaseUrl("nervix_world"));
  assert.equal(run.status, 1);
  assert.match(run.stderr, /containing "demo"/);
});

test("the public demo seed is idempotent and leaves no fixture session, no admin and no stray codes", { skip: !available && "no local Postgres" }, async () => {
  assert.ok((await sql("SELECT count(*)::int AS n FROM sessions WHERE id LIKE 'sess_fixture%'"))[0].n > 0, "precondition: fixture sessions exist");
  await sql("INSERT INTO verification_codes (email, code_hash, expires_at) VALUES ('usr_openplayers@fixture.nervix.invalid', 'x', now() + interval '1 hour')");
  for (let i = 0; i < 2; i += 1) {
    const run = runSeed(db.url);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /no sessions, no admin/);
  }
  assert.deepEqual(await sql("SELECT id FROM sessions WHERE id LIKE 'sess_fixture%'"), []);
  assert.deepEqual(await sql("SELECT id FROM users WHERE role = 'admin'"), []);
  assert.deepEqual(await sql("SELECT id FROM verification_codes WHERE email LIKE '%.invalid' AND consumed_at IS NULL"), []);
  const [{ merchants }] = await sql("SELECT count(*)::int AS merchants FROM merchants WHERE verified_at IS NOT NULL");
  const [{ walkers }] = await sql("SELECT count(*)::int AS walkers FROM users u JOIN avatars a ON a.user_id = u.id WHERE u.id LIKE 'usr_walker_%'");
  const [{ offerings }] = await sql("SELECT count(*)::int AS offerings FROM builder_offerings");
  assert.ok(merchants >= 6, `merchants ${merchants}`);
  assert.equal(walkers, WALKERS.length);
  assert.ok(offerings >= 3);
});

test("the demo API behind serve.mjs: populated city, fixture sessions dead, seeded accounts untakeable, payments disabled", { skip: !available && "no local Postgres" }, async (t) => {
  const apiPort = await pickTestPort(API_SLOT);
  api = await startDemoApi(apiPort);
  web = await createServeServer({ distDir: fileURLToPath(new URL("./snapshots", import.meta.url)), apiUrl: `http://127.0.0.1:${apiPort}` });
  await new Promise((done) => web.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${web.address().port}`;

  await t.test("the city is populated", async () => {
    const houses = await call("GET", "/world/houses");
    assert.equal(houses.status, 200);
    assert.ok(houses.body.houses.length >= 6, `houses ${houses.body.houses.length}`);
  });

  await t.test("every published fixture session id is signed out, even if its row is put back", async () => {
    await sql("INSERT INTO sessions (id, user_id, expires_at) VALUES ('sess_fixture_openplayers', 'usr_openplayers', now() + interval '1 day') ON CONFLICT DO NOTHING");
    for (const sid of FIXTURE_SESSION_IDS) {
      const me = await call("GET", "/me", { cookie: sid });
      assert.equal(me.body.level, "signed_out", sid);
    }
    assert.equal((await call("GET", "/admin/merchants", { cookie: "sess_fixture_admin" })).status, 403);
  });

  await t.test("presence through the proxy admits a fixture cookie only as a guest", async () => {
    const ws = new WebSocket(base.replace("http", "ws") + "/presence", { headers: { cookie: "nervix_session=sess_fixture_openplayers", origin: base } });
    const welcome = await new Promise((done, fail) => {
      ws.on("open", () => ws.send(JSON.stringify({ type: "join", district: "central-plaza" })));
      ws.on("message", (m) => { const msg = JSON.parse(String(m)); if (msg.type === "welcome") done(msg); });
      ws.on("error", fail);
    });
    ws.close();
    assert.ok(welcome.players.length >= 1);
    assert.ok(welcome.players.every((p) => p.name !== "OpenPlayers"), JSON.stringify(welcome.players));
  });

  await t.test("seeded and fixture accounts get no code from login or signup", async () => {
    assert.deepEqual((await call("POST", "/auth/login", { body: { email: "usr_openplayers@fixture.nervix.invalid" } })).body, { error: "no_such_user" });
    assert.deepEqual((await call("POST", "/auth/login", { body: { email: "usr_admin_fixture@fixture.nervix.invalid" } })).body, { error: "no_such_user" });
    assert.deepEqual((await call("POST", "/auth/signup", { body: { email: "usr_openplayers@fixture.nervix.invalid" } })).body, { error: "invalid_email" });
    assert.deepEqual(await sql("SELECT id FROM verification_codes WHERE email LIKE '%.invalid' AND consumed_at IS NULL"), []);
  });

  await t.test("POST /session writes nothing and ignores the body's userId", async () => {
    const [{ n: before }] = await sql("SELECT count(*)::int AS n FROM users");
    const out = await call("POST", "/session", { body: { userId: "usr_openplayers", displayName: "Hijack" } });
    assert.match(out.body.userId, /^guest_/);
    assert.equal(out.setCookie, null);
    const [{ n: after }] = await sql("SELECT count(*)::int AS n FROM users");
    assert.equal(after, before);
  });

  await t.test("a fresh public explorer signs up, talks to a merchant without paid keys, and cannot pay", async () => {
    const signup = await call("POST", "/auth/signup", { body: { email: "visitor@example.com", displayName: "Visitor" } });
    assert.match(signup.body.userId, /^usr_pub_/);
    assert.match(signup.body.devCode, /^\d{6}$/);
    assert.deepEqual((await call("POST", "/auth/signup", { body: { email: "visitor@example.com" } })).body, { error: "email_taken" });
    const verify = await call("POST", "/auth/verify", { body: { email: "visitor@example.com", code: signup.body.devCode } });
    assert.equal(verify.status, 200);
    assert.match(verify.setCookie, /Secure/);
    const sid = /nervix_session=([^;]+)/.exec(verify.setCookie)[1];
    assert.equal((await call("GET", "/me", { cookie: sid })).body.level, "explore");
    assert.equal((await call("POST", "/me/profile", { cookie: sid, body: { displayName: "Visitor" } })).body.level, "browse", "free account: never build");

    const reply = await call("POST", "/agent/prop_openplayers/message", { cookie: sid, body: { message: "what do you sell?" } });
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.equal(typeof reply.body.text, "string");
    const speak = await call("POST", "/agent/prop_openplayers/speak", { cookie: sid, body: { text: "hi" } });
    assert.deepEqual(speak.body, { available: false, audioUrl: null, captionsOnly: true }, "captions only: no paid or system speech");

    const order = await call("POST", "/orders", { cookie: sid, body: { merchantId: "mer_openplayers", items: [{ sku: "seat", quantity: 1 }] } });
    assert.equal(order.status, 403);
    assert.equal(order.body.error, "demo_disabled");
    assert.equal((await call("POST", "/webhooks/nervixpay", { body: { event: "payment.paid" } })).status, 403);
    assert.equal((await call("POST", "/campaigns", { body: {} })).status, 403);
    assert.equal((await call("POST", "/agent/prop_openplayers/confirm", { cookie: sid, body: { proposalId: "x" } })).status, 403);
  });
});
