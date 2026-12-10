/** Public demo mode (NERVIX_WORLD_PUBLIC_DEMO=1): boot guard, account rule, fixture sessions, limits, route policy. */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import {
  publicDemoEnabled, publicDemoRefusals, assertPublicDemoEnv, databaseName, isPublicAccount, isFixtureSessionId, FORBIDDEN_ENV,
} from "../src/public-demo.mjs";
import { clientAddress } from "../src/client-limiter.mjs";
import { createSessionRoutes, AUTH_RATES } from "../src/routes/session.mjs";
import { resolveUser } from "../src/routes/guards.mjs";
import { presenceSessionResolver } from "../src/routes/presence.mjs";
import { createRoutes } from "../src/routes/index.mjs";
import { PUBLIC_DEMO_DISABLED } from "../src/routes/public-demo-policy.mjs";
import { createContext } from "../src/routes/context.mjs";
import { AccessError } from "../src/entitlement.mjs";
import { hashCode } from "../src/auth.mjs";
import { SERVER_ENTRY } from "./helpers/server.mjs";
import { PUBLIC_DEMO_USERS } from "../seed/public-demo.mjs";
import { USERS } from "../seed/fixtures/users.mjs";
import { WALKERS } from "../seed/fixtures/walkers.mjs";
import { DIRECTORY_HOUSES } from "../seed/fixtures/directory.mjs";

const DEMO_URL = "postgres:///nervix_world_demo?host=%2Ftmp";
const SAFE_ENV = Object.freeze({ NERVIX_WORLD_PUBLIC_DEMO: "1", NODE_ENV: "production", DATABASE_URL: DEMO_URL });

/** An in-memory stand-in for the PostgresStore methods the auth routes use. */
function fakeStore(rows = []) {
  const users = new Map(rows.map((u) => [u.id, { role: "player", verified: false, ...u }]));
  const codes = [];
  const sessions = new Map();
  return {
    users, codes, sessions,
    async findUserByEmail(email) {
      const u = [...users.values()].find((x) => x.email === email);
      return u ? { id: u.id, displayName: u.displayName, verified: u.verified, role: u.role } : null;
    },
    async createUser({ id, email, displayName, verified }) {
      if ([...users.values()].some((x) => x.email === email && x.id !== id)) throw Object.assign(new Error("dup"), { code: "23505" });
      if (!users.has(id)) users.set(id, { id, email, displayName, verified, role: "player" });
    },
    async ensureUser(id) { users.set(id, { id, email: `${id}@demo.nervix.invalid`, role: "player" }); },
    async createCode(record) { codes.push({ id: codes.length + 1, ...record, consumedAt: null }); },
    async latestCode(email) { return [...codes].reverse().find((c) => c.email === email) ?? null; },
    async consumeCode(id, { codeHash, maxAttempts }) {
      const code = codes[id - 1];
      if (code.consumedAt || (code.failedAttempts ?? 0) >= maxAttempts || code.codeHash !== codeHash) return false;
      code.consumedAt = new Date().toISOString();
      return true;
    },
    async recordFailedCode(id, maxAttempts) {
      const code = codes[id - 1];
      code.failedAttempts = (code.failedAttempts ?? 0) + 1;
      if (code.failedAttempts >= maxAttempts) code.consumedAt ??= new Date().toISOString();
      return code.failedAttempts;
    },
    async markVerified(id) { users.get(id).verified = true; },
    async createSession(userId) { const sid = `sess_${sessions.size + 1}`; sessions.set(sid, userId); return sid; },
    async getSession(id) { const userId = sessions.get(id); return userId ? { id: userId, displayName: users.get(userId)?.displayName } : null; },
  };
}

const NO_EMAIL = Object.freeze({ available: false, send: async () => false });

function demoRoutes(store, { publicDemo = true, now = () => 0, testMode = false } = {}) {
  return createSessionRoutes({ db: { store, email: NO_EMAIL }, publicDemo, testMode, clock: { now } });
}

function params(ip = "203.0.113.1") {
  const headers = {};
  return { req: { socket: { remoteAddress: ip }, headers }, res: { setHeader: (k, v) => { headers[`out-${k}`] = v; } }, headers };
}

const SEEDED = Object.freeze([
  { id: "usr_openplayers", email: "usr_openplayers@fixture.nervix.invalid", role: "player", verified: true },
  { id: "usr_admin_fixture", email: "usr_admin_fixture@fixture.nervix.invalid", role: "admin", verified: true },
  { id: "usr_merchant", email: "owner@example.com", role: "merchant_owner", verified: true },
  { id: "usr_0123456789ab", email: "old@example.com", role: "player", verified: true },
]);

// ---------- boot guard (1a) ----------

test("publicDemoEnabled reads NERVIX_WORLD_PUBLIC_DEMO", () => {
  assert.equal(publicDemoEnabled({ NERVIX_WORLD_PUBLIC_DEMO: "1" }), true);
  assert.equal(publicDemoEnabled({ NERVIX_WORLD_PUBLIC_DEMO: "true" }), true);
  assert.equal(publicDemoEnabled({ NERVIX_WORLD_PUBLIC_DEMO: "0" }), false);
  assert.equal(publicDemoEnabled({}), false);
});

test("a safe public demo environment has no refusals", () => {
  assert.deepEqual(publicDemoRefusals(SAFE_ENV), []);
  assert.deepEqual(publicDemoRefusals({ ...SAFE_ENV, NERVIXPAY_AGENT_TOKEN: "", AGENT_MODEL_KEY: "  " }), [], "empty values count as unset");
  assert.equal(assertPublicDemoEnv(SAFE_ENV), true);
  assert.equal(assertPublicDemoEnv({ NODE_ENV: "test" }), false, "the guard does nothing when the mode is off");
});

test("the guard refuses NODE_ENV=test, live payments, every paid key and the test subscriber override", () => {
  assert.match(publicDemoRefusals({ ...SAFE_ENV, NODE_ENV: "test" }).join(), /NODE_ENV=test/);
  const live = { ...SAFE_ENV, NERVIXPAY_MODE: "live", NERVIX_WORLD_SLICE: "0", NERVIXPAY_BASE_URL: "https://pay.example" };
  assert.match(publicDemoRefusals(live).join(), /payments would be live/);
  assert.match(publicDemoRefusals({ ...SAFE_ENV, NERVIXPAY_MODE: "LIVE" }).join(), /payments would be live/);
  for (const name of FORBIDDEN_ENV) {
    const reasons = publicDemoRefusals({ ...SAFE_ENV, [name]: "x-secret-value" });
    assert.ok(reasons.some((r) => r.startsWith(name)), name);
    assert.ok(!reasons.join().includes("x-secret-value"), "values are never echoed");
  }
  assert.deepEqual([...FORBIDDEN_ENV].sort(), ["AGENT_MODEL_KEY", "NERVIXPAY_AGENT_TOKEN", "NERVIXPAY_BASE_URL", "NERVIXPAY_WEBHOOK_SECRET", "NERVIX_WORLD_FOUNDING_MERCHANTS", "NERVIX_WORLD_TEST_SUBSCRIBER", "RESEND_API_KEY", "SPEECH_KEY"]);
});

test("the guard requires DATABASE_URL naming a database that contains 'demo'", () => {
  assert.match(publicDemoRefusals({ ...SAFE_ENV, DATABASE_URL: "" }).join(), /DATABASE_URL is required/);
  assert.match(publicDemoRefusals({ ...SAFE_ENV, DATABASE_URL: "postgres:///nervix_world?host=%2Ftmp" }).join(), /containing "demo"/);
  assert.match(publicDemoRefusals({ ...SAFE_ENV, DATABASE_URL: "postgres://h/" }).join(), /containing "demo"/);
  assert.match(publicDemoRefusals({ ...SAFE_ENV, DATABASE_URL: "postgres://h/prod?x=demo" }).join(), /containing "demo"/, "the query string does not count");
  assert.equal(databaseName(DEMO_URL), "nervix_world_demo");
  assert.equal(databaseName("postgres://u:p@db.example:5432/my_demo_db"), "my_demo_db");
  assert.equal(databaseName("not a url"), null);
});

function bootWith(env) {
  return spawnSync(process.execPath, [SERVER_ENTRY], { env: { PATH: process.env.PATH, PORT: "1", ...env }, encoding: "utf8", timeout: 20000 });
}

test("src/index.mjs exits non-zero with a clear message on an unsafe public demo environment", () => {
  const cases = [
    [{ ...SAFE_ENV, NODE_ENV: "test" }, /NODE_ENV=test/],
    [{ ...SAFE_ENV, RESEND_API_KEY: "re_xxx" }, /RESEND_API_KEY must not be set/],
    [{ ...SAFE_ENV, NERVIX_WORLD_TEST_SUBSCRIBER: "usr_openplayers" }, /NERVIX_WORLD_TEST_SUBSCRIBER/],
    [{ ...SAFE_ENV, DATABASE_URL: "postgres:///nervix_world?host=%2Ftmp" }, /containing "demo"/],
    [{ NERVIX_WORLD_PUBLIC_DEMO: "1", NODE_ENV: "production" }, /DATABASE_URL is required/],
  ];
  for (const [env, message] of cases) {
    const run = bootWith(env);
    assert.equal(run.status, 1, `${message}: ${run.stderr}`);
    assert.match(run.stderr, /public demo refused to start/);
    assert.match(run.stderr, message);
    assert.doesNotMatch(run.stderr, /re_xxx/);
  }
});

test("in public demo mode the context never builds a paid provider, emailer or payment adapter", () => {
  const ctx = createContext({ env: { ...SAFE_ENV, DATABASE_URL: "", AGENT_MODEL_BASE_URL: "https://m.example", AGENT_MODEL_KEY: "k", SPEECH_BASE_URL: "https://s.example", SPEECH_KEY: "k", RESEND_API_KEY: "k" } });
  assert.equal(ctx.publicDemo, true);
  assert.equal(ctx.db.provider.name, "local");
  assert.equal(ctx.db.speech.available, false);
  assert.equal(ctx.db.email.available, false);
  assert.equal(ctx.db.payments, null);
  assert.equal(createContext({ env: {} }).publicDemo, false);
});

// ---------- client key (1f) ----------

test("clientAddress uses the right-most X-Forwarded-For only for loopback sockets", () => {
  const req = (remoteAddress, xff) => ({ socket: { remoteAddress }, headers: xff ? { "x-forwarded-for": xff } : {} });
  assert.equal(clientAddress(req("127.0.0.1", "6.6.6.6, 203.0.113.9")), "203.0.113.9");
  assert.equal(clientAddress(req("::ffff:127.0.0.1", "2001:db8::1")), "2001:db8::1");
  assert.equal(clientAddress(req("127.0.0.1", "garbage")), "127.0.0.1");
  assert.equal(clientAddress(req("198.51.100.4", "203.0.113.9")), "198.51.100.4", "a remote client cannot pick its key");
  assert.equal(clientAddress(undefined), "unknown");
});

// ---------- fixture sessions (1b) ----------

test("in public demo mode sess_fixture* ids never resolve, for HTTP and presence", async () => {
  const store = { getSession: async (id) => ({ id: `user_of_${id}` }) };
  const req = (sid) => ({ headers: { cookie: `nervix_session=${sid}` } });
  assert.equal(isFixtureSessionId("sess_fixture_admin"), true);
  assert.equal(await resolveUser({ db: { store }, publicDemo: true }, { req: req("sess_fixture_admin") }), null);
  assert.equal(await resolveUser({ db: { store }, publicDemo: true }, { req: { headers: { authorization: "Bearer sess_fixture_walker_ada" } } }), null);
  assert.equal(await presenceSessionResolver({ db: { store }, publicDemo: true })(req("sess_fixture_openplayers")), null);
  assert.deepEqual(await resolveUser({ db: { store }, publicDemo: true }, { req: req("sess_abc") }), { id: "user_of_sess_abc" });
  assert.deepEqual(await resolveUser({ db: { store } }, { req: req("sess_fixture_admin") }), { id: "user_of_sess_fixture_admin" }, "unchanged outside the demo");
});

test("the public demo seed creates no admin and no public-prefixed account", () => {
  assert.ok(PUBLIC_DEMO_USERS.length > 0);
  assert.ok(USERS.some(([, , role]) => role === "admin"), "the fixtures do contain an admin");
  assert.ok(PUBLIC_DEMO_USERS.every(([, , role]) => role !== "admin"));
  const ids = [...PUBLIC_DEMO_USERS.map(([id]) => id), ...WALKERS.map((w) => w.userId), ...DIRECTORY_HOUSES.map((h) => h.userId)];
  for (const id of ids) assert.equal(isPublicAccount({ id, role: "player" }), false, id);
});

// ---------- account rule (1c) ----------

test("public signup creates a fresh usr_pub_ explorer with a devCode, and can verify into a session", async () => {
  const store = fakeStore(SEEDED);
  const routes = demoRoutes(store);
  const p = params();
  const out = await routes["POST /auth/signup"]({ email: "New@Example.com", displayName: "Newbie" }, p);
  assert.match(out.userId, /^usr_pub_[0-9a-f]{16}$/);
  assert.match(out.devCode, /^\d{6}$/);
  assert.equal(store.users.get(out.userId).role, "player");
  const verified = await routes["POST /auth/verify"]({ email: "new@example.com", code: out.devCode }, p);
  assert.equal(verified.verified, true);
  assert.equal(verified.role, "player");
  assert.match(p.headers["out-set-cookie"], /^nervix_session=sess_1; .*HttpOnly; SameSite=Lax; .*Secure$/);
});

test("signup never claims an existing, seeded or reserved email", async () => {
  const store = fakeStore(SEEDED);
  const routes = demoRoutes(store);
  for (const { email } of SEEDED) {
    assert.deepEqual(await routes["POST /auth/signup"]({ email }, params()), { error: email.endsWith(".invalid") ? "invalid_email" : "email_taken" }, email);
  }
  assert.deepEqual(await routes["POST /auth/signup"]({ email: "ghost@whatever.invalid" }, params("203.0.113.2")), { error: "invalid_email" });
  const first = await routes["POST /auth/signup"]({ email: "once@example.com" }, params("203.0.113.3"));
  assert.ok(first.devCode);
  assert.deepEqual(await routes["POST /auth/signup"]({ email: "once@example.com" }, params("203.0.113.3")), { error: "email_taken" });
  assert.equal(store.codes.filter((c) => SEEDED.some((u) => u.email === c.email)).length, 0, "no code was ever stored for a seeded account");
});

test("login issues no code for seeded, fixture, merchant or admin accounts, only for public accounts", async () => {
  const store = fakeStore(SEEDED);
  const routes = demoRoutes(store);
  for (const [i, { email }] of SEEDED.entries()) {
    assert.deepEqual(await routes["POST /auth/login"]({ email }, params(`198.51.100.${i}`)), { error: "no_such_user" }, email);
  }
  assert.equal(store.codes.length, 0);
  await routes["POST /auth/signup"]({ email: "me@example.com" }, params());
  const login = await routes["POST /auth/login"]({ email: "me@example.com" }, params());
  assert.match(login.devCode, /^\d{6}$/);
});

test("verify never creates a session for a non-public account, even with a valid stored code", async () => {
  const store = fakeStore(SEEDED);
  const routes = demoRoutes(store);
  // A code row left over from before the demo (e.g. a dev database) for the fixture admin.
  await store.createCode({ email: SEEDED[1].email, codeHash: hashCode("123456"), expiresAt: new Date(Date.now() + 60000).toISOString() });
  assert.deepEqual(await routes["POST /auth/verify"]({ email: SEEDED[1].email, code: "123456" }, params()), { error: "no_such_user" });
  assert.equal(store.sessions.size, 0);
});

test("no admin can be created publicly: every signup row is role player", async () => {
  const store = fakeStore();
  const routes = demoRoutes(store);
  const out = await routes["POST /auth/signup"]({ email: "boss@example.com", role: "admin", userId: "usr_admin_fixture" }, params());
  assert.equal(store.users.get(out.userId).role, "player");
  assert.equal(store.users.has("usr_admin_fixture"), false);
});

// ---------- POST /session (1d) ----------

test("POST /session in public demo mode ignores the body's userId and writes nothing", async () => {
  const store = fakeStore();
  const routes = demoRoutes(store);
  const out = await routes["POST /session"]({ userId: "usr_admin_fixture", displayName: "Root" }, params());
  assert.match(out.userId, /^guest_[0-9a-f]{12}$/);
  assert.equal(out.role, "player");
  assert.equal(store.users.size, 0);
  assert.equal(store.sessions.size, 0);
  const signedIn = { ...params(), req: { socket: { remoteAddress: "203.0.113.1" }, headers: { cookie: "nervix_session=sess_9" } } };
  store.users.set("usr_pub_aaaa", { id: "usr_pub_aaaa", displayName: "Me" });
  store.sessions.set("sess_9", "usr_pub_aaaa");
  assert.equal((await routes["POST /session"]({ userId: "usr_openplayers" }, signedIn)).userId, "usr_pub_aaaa", "a signed-in caller gets their own id, from the cookie");
  const legacy = await demoRoutes(store, { publicDemo: false, testMode: true })["POST /session"]({ userId: "demo_x" }, params());
  assert.equal(legacy.userId, "demo_x", "a test run outside the demo may still name its user");
});

// ---------- rate limits (1e) ----------

async function rejectsCap(promise) {
  await assert.rejects(promise, (e) => e instanceof AccessError && e.code === "cap_reached");
}

test("signup and login are rate limited per client key; other clients are unaffected", async () => {
  let t = 0;
  const routes = demoRoutes(fakeStore(), { now: () => t });
  for (let i = 0; i < AUTH_RATES.signup.burst; i += 1) await routes["POST /auth/signup"]({ email: `s${i}@example.com` }, params("203.0.113.10"));
  await rejectsCap(routes["POST /auth/signup"]({ email: "late@example.com" }, params("203.0.113.10")));
  assert.ok((await routes["POST /auth/signup"]({ email: "other@example.com" }, params("203.0.113.11"))).devCode);
  for (let i = 0; i < AUTH_RATES.login.burst; i += 1) await routes["POST /auth/login"]({ email: "nobody@example.com" }, params("203.0.113.12"));
  await rejectsCap(routes["POST /auth/login"]({ email: "nobody@example.com" }, params("203.0.113.12")));
  t += 60_000;
  assert.deepEqual(await routes["POST /auth/login"]({ email: "nobody@example.com" }, params("203.0.113.12")), { error: "no_such_user" }, "refills over time");
});

test("verify is bounded per email across many clients, so a code cannot be brute-forced", async () => {
  const store = fakeStore();
  const routes = demoRoutes(store);
  const { devCode } = await routes["POST /auth/signup"]({ email: "target@example.com" }, params());
  const wrong = devCode === "000000" ? "111111" : "000000";
  for (let i = 0; i < AUTH_RATES.verifyPerEmail.burst; i += 1) {
    assert.deepEqual(await routes["POST /auth/verify"]({ email: "target@example.com", code: wrong }, params(`192.0.2.${i}`)), { error: "mismatch" });
  }
  await rejectsCap(routes["POST /auth/verify"]({ email: "target@example.com", code: devCode }, params("192.0.2.200")));
  assert.equal(store.sessions.size, 0);
});

test("verify is also rate limited per client key across emails", async () => {
  const routes = demoRoutes(fakeStore());
  for (let i = 0; i < AUTH_RATES.verify.burst; i += 1) await routes["POST /auth/verify"]({ email: `v${i}@example.com`, code: "1" }, params("192.0.2.50"));
  await rejectsCap(routes["POST /auth/verify"]({ email: "another@example.com", code: "1" }, params("192.0.2.50")));
});

test("behind the proxy, clients are keyed by the proxy's X-Forwarded-For, which a client cannot spoof past", async () => {
  const routes = demoRoutes(fakeStore());
  const viaProxy = (xff) => ({ req: { socket: { remoteAddress: "127.0.0.1" }, headers: { "x-forwarded-for": xff } }, res: { setHeader() {} } });
  for (let i = 0; i < AUTH_RATES.login.burst; i += 1) await routes["POST /auth/login"]({ email: "x@example.com" }, viaProxy(`10.9.9.${i}, 203.0.113.77`));
  await rejectsCap(routes["POST /auth/login"]({ email: "x@example.com" }, viaProxy("1.2.3.4, 203.0.113.77")));
  assert.deepEqual(await routes["POST /auth/login"]({ email: "x@example.com" }, viaProxy("203.0.113.78")), { error: "no_such_user" });
});

// ---------- route policy (payments impossible) ----------

test("in public demo mode every order, payment and campaign write route answers 403 demo_disabled", async () => {
  const ctx = createContext({ env: { ...SAFE_ENV, DATABASE_URL: "" } });
  const routes = createRoutes(ctx);
  for (const key of PUBLIC_DEMO_DISABLED) {
    await assert.rejects(routes[key]({}, params()), (e) => e instanceof AccessError && e.code === "demo_disabled", key);
  }
  assert.ok(PUBLIC_DEMO_DISABLED.includes("POST /orders/:id/events"), "the simulated payment event is disabled");
  assert.ok(PUBLIC_DEMO_DISABLED.includes("POST /campaigns/:id/pay"));
  const normal = createRoutes(createContext({ env: {} }));
  assert.notEqual(normal["POST /orders"], routes["POST /orders"]);
});
