/**
 * Phase 0 + Phase 1 server hardening unit tests (pure, sandbox-safe: no live
 * Postgres and no .listen() sockets required).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { PassThrough } from "node:stream";

import { SECURITY_HEADERS, httpResponse, send, statusAndBody } from "../src/routes/http.mjs";
import { createRequestHandler } from "../src/routes/dispatch.mjs";
import { createContext } from "../src/routes/context.mjs";
import { createRoutes } from "../src/routes/index.mjs";
import { createSessionRoutes, useSecureCookie, sessionCookieHeader } from "../src/routes/session.mjs";
import { createMerchantRoutes } from "../src/routes/merchants.mjs";
import { createCampaignRoutes } from "../src/routes/campaigns.mjs";
import {
  DEFAULT_JOIN_DEADLINE_MS, DEFAULT_MAX_PER_ADDRESS, presenceAdmissionDefaults, presenceOptions,
} from "../src/presence-config.mjs";
import { presenceSettingsFromEnv } from "../src/presence-transport.mjs";
import {
  DEFAULT_BOOT_RETRY, PG_STARTING_UP, isDatabaseStartingError, retryDelayMs, retryOnDatabaseStarting,
} from "../src/boot-retry.mjs";
import { AccessError } from "../src/entitlement.mjs";
import { hashCode } from "../src/auth.mjs";
import {
  DEFAULT_API_PROXY_TIMEOUT_MS, DEFAULT_TRUST_PROXY, forwardedFor, parseProxyTimeoutMs, parseTrustProxy, proxyApi,
} from "../../scripts/deploy/serve.mjs";
import { createProxyLimits } from "../../scripts/deploy/proxy-limits.mjs";

/** Minimal in-memory ServerResponse double for pure dispatcher/proxy tests. */
function fakeRes() {
  const res = new EventEmitter();
  res.destroyed = false;
  res.headersSent = false;
  res.writableFinished = false;
  res.statusCode = null;
  res.headers = {};
  res.chunks = [];
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.writeHead = (status, headers = {}) => {
    res.statusCode = status;
    res.headersSent = true;
    for (const [k, v] of Object.entries(headers)) res.headers[k.toLowerCase()] = v;
  };
  res.write = (chunk) => { res.chunks.push(Buffer.from(chunk)); return true; };
  res.end = (chunk) => {
    if (chunk !== undefined) res.chunks.push(Buffer.from(chunk));
    res.writableFinished = true;
    res.emit("finish");
    res.emit("close");
  };
  res.destroy = () => {
    res.destroyed = true;
    res.emit("close");
  };
  res.text = () => Buffer.concat(res.chunks).toString("utf8");
  return res;
}

/** Minimal IncomingMessage double for pure dispatcher tests. */
function fakeReq({ method = "GET", url = "/health", headers = {}, remoteAddress = "127.0.0.1", encrypted = false } = {}) {
  const req = new PassThrough();
  req.method = method;
  req.url = url;
  req.headers = headers;
  req.socket = { remoteAddress, encrypted };
  req.complete = true;
  req.end();
  return req;
}

// ---------- 1. Cache-Control: private, no-store on all API responses ----------

test("SECURITY_HEADERS and send() always emit Cache-Control: private, no-store", () => {
  assert.equal(SECURITY_HEADERS["cache-control"], "private, no-store");
  assert.equal(SECURITY_HEADERS["x-content-type-options"], "nosniff");
  assert.equal(SECURITY_HEADERS["referrer-policy"], "strict-origin");
  const res = fakeRes();
  send(res, 200, { ok: true });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["cache-control"], "private, no-store");
  assert.deepEqual(JSON.parse(res.text()), { ok: true });
});

test("dispatcher emits Cache-Control: private, no-store on success, 404, 415 and 421 responses", async () => {
  const routes = createRoutes(createContext({ env: {} }));
  const handler = createRequestHandler(routes, { trustedHosts: ["localhost", "127.0.0.1"] });
  const cases = [
    [{ method: "GET", url: "/health", headers: { host: "localhost" } }, 200],
    [{ method: "GET", url: "/me", headers: { host: "localhost" } }, 200],
    [{ method: "GET", url: "/nope", headers: { host: "localhost" } }, 404],
    [{ method: "POST", url: "/auth/logout", headers: { host: "localhost", "content-type": "text/plain" } }, 415],
    [{ method: "GET", url: "/health", headers: { host: "evil.example" } }, 421],
  ];
  for (const [reqOpts, expectedStatus] of cases) {
    const res = fakeRes();
    await handler(fakeReq(reqOpts), res);
    assert.equal(res.statusCode, expectedStatus, `${reqOpts.method} ${reqOpts.url}`);
    assert.equal(res.headers["cache-control"], "private, no-store", `${reqOpts.method} ${reqOpts.url}`);
  }
});

test("only a handler that opts in through httpResponse replaces Cache-Control, and only for that answer", async () => {
  const routes = {
    "GET /shared": async () => httpResponse(200, { same: "for everyone" }, { cacheControl: "public, max-age=300" }),
    "GET /plain": async () => httpResponse(200, { ok: true }),
    "GET /refused": async () => { throw new AccessError("too many requests, retry shortly", "cap_reached"); },
  };
  const handler = createRequestHandler(routes);
  const answer = async (url) => {
    const res = fakeRes();
    await handler(fakeReq({ url, headers: { host: "localhost" } }), res);
    return res;
  };
  const shared = await answer("/shared");
  assert.equal(shared.statusCode, 200);
  assert.equal(shared.headers["cache-control"], "public, max-age=300");
  assert.equal(shared.headers["x-content-type-options"], "nosniff");
  assert.equal(shared.headers["referrer-policy"], "strict-origin");
  assert.deepEqual(JSON.parse(shared.text()), { same: "for everyone" });
  for (const [url, status] of [["/plain", 200], ["/refused", 429], ["/missing", 404]]) {
    const res = await answer(url);
    assert.equal(res.statusCode, status, url);
    assert.equal(res.headers["cache-control"], "private, no-store", url);
  }
  assert.deepEqual(statusAndBody(httpResponse(201, { a: 1 })), [201, { a: 1 }, null]);
  assert.deepEqual(statusAndBody({ a: 1 }), [200, { a: 1 }]);
});

// ---------- 2. Session & logout cookie Secure flags ----------

test("useSecureCookie enables Secure for publicDemo, production, TLS sockets, and HTTPS proxy headers, but not local HTTP/tests", () => {
  assert.equal(useSecureCookie({ publicDemo: true }, fakeReq()), true);
  assert.equal(useSecureCookie({ secureCookies: true }, fakeReq()), true);
  assert.equal(useSecureCookie({}, fakeReq({ encrypted: true })), true);
  assert.equal(useSecureCookie({}, fakeReq({ headers: { "x-forwarded-proto": "https" } })), true);
  assert.equal(useSecureCookie({}, fakeReq({ headers: { "x-forwarded-proto": "HTTPS, http" } })), true);
  assert.equal(useSecureCookie({}, fakeReq({ headers: { forwarded: "for=203.0.113.1;proto=https" } })), true);

  assert.equal(useSecureCookie({ publicDemo: false, secureCookies: false }, fakeReq()), false);
  assert.equal(useSecureCookie({ publicDemo: false, secureCookies: false }, fakeReq({ headers: { "x-forwarded-proto": "http" } })), false);
  assert.equal(createContext({ env: { NODE_ENV: "production" } }).secureCookies, true);
  assert.equal(createContext({ env: { NODE_ENV: "test" } }).secureCookies, false);
  assert.equal(createContext({ env: {} }).secureCookies, false);
});

test("POST /auth/verify and POST /auth/logout both emit ; Secure on HTTPS/production/publicDemo and omit it on local HTTP", async () => {
  function makeStore() {
    const user = { id: "usr_1", email: "a@example.com", displayName: "Ada", role: "player", verified: false };
    const code = { id: 1, email: user.email, codeHash: hashCode("123456"), expiresAt: new Date(Date.now() + 60_000).toISOString(), consumedAt: null, failedAttempts: 0 };
    return {
      deleted: [],
      async findUserByEmail(email) { return email === user.email ? user : null; },
      async latestCode() { return code; },
      async consumeCode() { return true; },
      async recordFailedCode() { return 1; },
      async markVerified() { user.verified = true; },
      async createSession() { return "sess_tok"; },
      async deleteSession(tok) { this.deleted.push(tok); },
    };
  }
  const email = Object.freeze({ available: true, send: async () => true });

  // Production (secureCookies: true) over plain socket -> Secure on both verify & logout.
  const prodStore = makeStore();
  const prodRoutes = createSessionRoutes({ db: { store: prodStore, email }, publicDemo: false, secureCookies: true, clock: { now: () => 0 } });
  const verifyRes = fakeRes();
  await prodRoutes["POST /auth/verify"]({ email: "a@example.com", code: "123456" }, { req: fakeReq(), res: verifyRes });
  assert.equal(verifyRes.headers["set-cookie"], sessionCookieHeader("sess_tok", { secure: true }));
  assert.match(verifyRes.headers["set-cookie"], /; Secure$/);

  const logoutRes = fakeRes();
  await prodRoutes["POST /auth/logout"]({}, { req: fakeReq({ headers: { cookie: "nervix_session=sess_tok" } }), res: logoutRes });
  assert.deepEqual(prodStore.deleted, ["sess_tok"]);
  assert.equal(logoutRes.headers["set-cookie"], "nervix_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure");

  // Non-production behind HTTPS proxy -> Secure on both verify & logout.
  const httpsRoutes = createSessionRoutes({ db: { store: makeStore(), email }, publicDemo: false, secureCookies: false, clock: { now: () => 0 } });
  const httpsVerifyRes = fakeRes();
  await httpsRoutes["POST /auth/verify"]({ email: "a@example.com", code: "123456" }, { req: fakeReq({ headers: { "x-forwarded-proto": "https" } }), res: httpsVerifyRes });
  assert.match(httpsVerifyRes.headers["set-cookie"], /; Secure$/);
  const httpsLogoutRes = fakeRes();
  await httpsRoutes["POST /auth/logout"]({}, { req: fakeReq({ headers: { "x-forwarded-proto": "https" } }), res: httpsLogoutRes });
  assert.match(httpsLogoutRes.headers["set-cookie"], /; Secure$/);

  // Local HTTP dev/test -> no Secure on either verify or logout.
  const localRoutes = createSessionRoutes({ db: { store: makeStore(), email }, publicDemo: false, secureCookies: false, testMode: true, clock: { now: () => 0 } });
  const localVerifyRes = fakeRes();
  await localRoutes["POST /auth/verify"]({ email: "a@example.com", code: "123456" }, { req: fakeReq(), res: localVerifyRes });
  assert.doesNotMatch(localVerifyRes.headers["set-cookie"], /Secure/);
  const localLogoutRes = fakeRes();
  await localRoutes["POST /auth/logout"]({}, { req: fakeReq(), res: localLogoutRes });
  assert.equal(localLogoutRes.headers["set-cookie"], "nervix_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax");
});

// ---------- 3. Non-demo presence defaults ----------

test("non-demo presence defaults enforce bounded maxPerAddress and joinDeadlineMs, configurable via env or options", () => {
  const defaults = presenceOptions({}, {});
  assert.equal(defaults.maxPerAddress, DEFAULT_MAX_PER_ADDRESS);
  assert.equal(defaults.joinDeadlineMs, DEFAULT_JOIN_DEADLINE_MS);
  assert.ok(Number.isFinite(defaults.maxPerAddress) && defaults.maxPerAddress > 0);
  assert.ok(Number.isFinite(defaults.joinDeadlineMs) && defaults.joinDeadlineMs > 0);

  const fromEnv = presenceOptions({}, { PRESENCE_MAX_PER_ADDRESS: "12", PRESENCE_JOIN_DEADLINE_MS: "7500" });
  assert.equal(fromEnv.maxPerAddress, 12);
  assert.equal(fromEnv.joinDeadlineMs, 7500);
  assert.deepEqual(presenceSettingsFromEnv({ PRESENCE_MAX_PER_ADDRESS: "12", PRESENCE_JOIN_DEADLINE_MS: "7500" }), {
    maxPerAddress: 12,
    joinDeadlineMs: 7500,
  });

  // Invalid env values fall back to safe defaults.
  assert.deepEqual(presenceAdmissionDefaults({ PRESENCE_MAX_PER_ADDRESS: "0", PRESENCE_JOIN_DEADLINE_MS: "bad" }), {
    maxPerAddress: DEFAULT_MAX_PER_ADDRESS,
    joinDeadlineMs: DEFAULT_JOIN_DEADLINE_MS,
  });

  // Explicit options override env.
  const explicit = presenceOptions({ maxPerAddress: 5, joinDeadlineMs: 2500 }, { PRESENCE_MAX_PER_ADDRESS: "12" });
  assert.equal(explicit.maxPerAddress, 5);
  assert.equal(explicit.joinDeadlineMs, 2500);

  // server/src/index.mjs wires presenceAdmissionDefaults for non-demo mode.
  const indexSrc = readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
  assert.match(indexSrc, /presenceAdmissionDefaults\(process\.env\)/);
});

// ---------- 4. Proxy timeout (504) & trusted-proxy client IP attribution ----------

test("parseProxyTimeoutMs and parseTrustProxy validate config with safe defaults", () => {
  assert.equal(parseProxyTimeoutMs(undefined), DEFAULT_API_PROXY_TIMEOUT_MS);
  assert.equal(parseProxyTimeoutMs(""), DEFAULT_API_PROXY_TIMEOUT_MS);
  assert.equal(parseProxyTimeoutMs("15000"), 15_000);
  assert.throws(() => parseProxyTimeoutMs("0"), /API_PROXY_TIMEOUT_MS/);
  assert.throws(() => parseProxyTimeoutMs("not-a-number"), /API_PROXY_TIMEOUT_MS/);

  assert.deepEqual(parseTrustProxy({}), DEFAULT_TRUST_PROXY);
  assert.deepEqual(parseTrustProxy({ TRUST_VERCEL_FORWARDED_FOR: "1" }), { trustVercelForwardedFor: true, trustedProxyHops: 1 });
  assert.deepEqual(parseTrustProxy({ TRUSTED_PROXY_HOPS: "2" }), { trustVercelForwardedFor: false, trustedProxyHops: 2 });
  assert.throws(() => parseTrustProxy({ TRUSTED_PROXY_HOPS: "0" }), /TRUSTED_PROXY_HOPS/);
  assert.throws(() => parseTrustProxy({ TRUSTED_PROXY_HOPS: "99" }), /TRUSTED_PROXY_HOPS/);
});

test("forwardedFor prevents untrusted XFF spoofing by default and attributes real client IP when behind a trusted proxy", () => {
  const req = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });

  // Safe default: ignores x-vercel-forwarded-for and takes right-most XFF from loopback only.
  assert.equal(
    forwardedFor(req("127.0.0.1", { "x-vercel-forwarded-for": "1.2.3.4", "x-forwarded-for": "6.6.6.6, 203.0.113.9" })),
    "203.0.113.9",
  );
  // Non-loopback socket ignores all forwarded headers even with opt-in flags on.
  assert.equal(
    forwardedFor(
      req("198.51.100.7", { "x-vercel-forwarded-for": "1.2.3.4", "x-forwarded-for": "1.2.3.4, 5.6.7.8" }),
      { trustVercelForwardedFor: true, trustedProxyHops: 2 },
    ),
    "198.51.100.7",
  );
  // Explicit Vercel opt-in attributes real client IP instead of collapsing onto Vercel egress IP.
  assert.equal(
    forwardedFor(
      req("127.0.0.1", { "x-vercel-forwarded-for": "203.0.113.42", "x-forwarded-for": "203.0.113.42, 76.76.21.21" }),
      parseTrustProxy({ TRUST_VERCEL_FORWARDED_FOR: "1" }),
    ),
    "203.0.113.42",
  );
  // Invalid x-vercel-forwarded-for falls back cleanly to XFF.
  assert.equal(
    forwardedFor(
      req("127.0.0.1", { "x-vercel-forwarded-for": "bogus", "x-forwarded-for": "203.0.113.9" }),
      parseTrustProxy({ TRUST_VERCEL_FORWARDED_FOR: "1" }),
    ),
    "203.0.113.9",
  );
  // Multi-hop trusted proxy config skips Vercel egress IP while still ignoring left-most spoofed entries.
  assert.equal(
    forwardedFor(
      req("127.0.0.1", { "x-forwarded-for": "6.6.6.6, 203.0.113.55, 76.76.21.21" }),
      parseTrustProxy({ TRUSTED_PROXY_HOPS: "2" }),
    ),
    "203.0.113.55",
  );
  // Graceful fallback when fewer hops arrive than configured.
  assert.equal(
    forwardedFor(req("127.0.0.1", { "x-forwarded-for": "203.0.113.55" }), parseTrustProxy({ TRUSTED_PROXY_HOPS: "2" })),
    "203.0.113.55",
  );
});

test("proxyApi times out hung upstream requests with 504, destroys upstream, and releases proxy capacity", async () => {
  const limits = createProxyLimits({ apiRequests: 2, perClient: 2 });
  const upstream = new PassThrough();
  upstream.setTimeout = () => {};

  let sentHeaders = null;
  const requestImpl = (opts) => {
    sentHeaders = opts.headers;
    return upstream;
  };
  const req = fakeReq({
    method: "GET",
    url: "/api/me",
    headers: { "x-vercel-forwarded-for": "203.0.113.88", "x-forwarded-for": "203.0.113.88, 76.76.21.21" },
  });
  const res = fakeRes();
  const resDone = new Promise((resolve) => res.once("close", resolve));
  const upstreamClosed = new Promise((resolve) => upstream.once("close", resolve));

  proxyApi(req, res, {
    api: new URL("http://127.0.0.1:28810"),
    agent: null,
    headers: { "x-content-type-options": "nosniff" },
    path: "/me",
    limits,
    apiProxyTimeoutMs: 25,
    trustProxy: parseTrustProxy({ TRUST_VERCEL_FORWARDED_FOR: "1" }),
    requestImpl,
  });

  await Promise.all([resDone, upstreamClosed]);
  assert.equal(sentHeaders["x-forwarded-for"], "203.0.113.88");
  assert.equal(res.statusCode, 504);
  assert.equal(res.text(), "api timeout");
  assert.equal(upstream.destroyed, true);
  // Capacity slot was released on upstream close so subsequent takes succeed.
  const next1 = limits.take("apiRequests", "203.0.113.88");
  const next2 = limits.take("apiRequests", "203.0.113.88");
  assert.equal(next1.ok, true);
  assert.equal(next2.ok, true);
  next1.release();
  next2.release();
});

// ---------- 5. Merchant visibility guards on knowledge, apps & GET /campaigns ----------

test("GET /merchants/:id/knowledge and /apps enforce the same visibility guard as /products", async () => {
  const visibility = new Map([
    ["mer_live", { ownerId: "usr_live", verified: true, suspended: false, published: true }],
    ["mer_unverified", { ownerId: "usr_unv", verified: false, suspended: false, published: true }],
    ["mer_suspended", { ownerId: "usr_susp", verified: true, suspended: true, published: true }],
    ["mer_draft", { ownerId: "usr_draft", verified: true, suspended: false, published: false }],
  ]);
  const merchants = new Map([
    ["mer_live", { id: "mer_live", ownerId: "usr_live", verified: true, suspended: false }],
    ["mer_unverified", { id: "mer_unverified", ownerId: "usr_unv", verified: false, suspended: false }],
    ["mer_suspended", { id: "mer_suspended", ownerId: "usr_susp", verified: true, suspended: true }],
    ["mer_draft", { id: "mer_draft", ownerId: "usr_draft", verified: true, suspended: false }],
  ]);
  const activeMerchantMembership = [
    {
      kind: "merchant_membership",
      source: "nervixpay",
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 86_400_000).toISOString(),
      revokedAt: null,
    },
  ];
  const sessions = new Map([
    ["tok_stranger", { id: "usr_stranger", role: "player", profileCompleted: true }],
    ["tok_unv", { id: "usr_unv", role: "player", profileCompleted: true }],
    ["tok_susp", { id: "usr_susp", role: "player", profileCompleted: true }],
    ["tok_draft", { id: "usr_draft", role: "merchant_owner", profileCompleted: true, memberships: activeMerchantMembership }],
    ["tok_live", { id: "usr_live", role: "merchant_owner", profileCompleted: true, memberships: activeMerchantMembership }],
  ]);
  const store = {
    async getMerchantVisibility(id) { return visibility.get(id) ?? null; },
    async getMerchant(id) { return merchants.get(id) ?? null; },
    async getSession(tok) { return sessions.get(tok) ?? null; },
    async listKnowledge(_id, approvedOnly) {
      const items = [{ id: 1, content: "Public", approved: true }, { id: 2, content: "Draft", approved: false }];
      return approvedOnly ? items.filter((i) => i.approved) : items;
    },
    async listMerchantApps() {
      return [{ id: "booking", connected: true, config: { secret: "k" } }];
    },
  };
  const routes = createMerchantRoutes({ db: { store } });
  const callAs = (merchantId, tok = null) => ({
    merchantId,
    req: fakeReq({ headers: tok ? { authorization: `Bearer ${tok}` } : {} }),
  });
  const isNotFound = (err) => err instanceof AccessError && err.code === "unknown_merchant";

  // Hidden/unknown merchants get 404 unknown_merchant for anonymous & strangers on both /knowledge and /apps.
  for (const merchantId of ["mer_nope", "mer_unverified", "mer_suspended", "mer_draft"]) {
    for (const tok of [null, "tok_stranger"]) {
      await assert.rejects(routes["GET /merchants/:merchantId/knowledge"]({}, callAs(merchantId, tok)), isNotFound, `knowledge ${merchantId} ${tok}`);
      await assert.rejects(routes["GET /merchants/:merchantId/apps"]({}, callAs(merchantId, tok)), isNotFound, `apps ${merchantId} ${tok}`);
    }
  }

  // Owners can still read their own hidden merchant's knowledge and apps (with app config intact).
  const unvApps = await routes["GET /merchants/:merchantId/apps"]({}, callAs("mer_unverified", "tok_unv"));
  assert.deepEqual(unvApps.apps[0].config, { secret: "k" });
  const draftKnowledge = await routes["GET /merchants/:merchantId/knowledge"]({}, callAs("mer_draft", "tok_draft"));
  assert.equal(draftKnowledge.items.length, 2, "verified unpublished owner still sees drafts");

  // Publicly listed merchant is readable by strangers with drafts hidden and app config stripped.
  const pubKnowledge = await routes["GET /merchants/:merchantId/knowledge"]({}, callAs("mer_live", null));
  assert.deepEqual(pubKnowledge.items.map((i) => i.id), [1]);
  const pubApps = await routes["GET /merchants/:merchantId/apps"]({}, callAs("mer_live", null));
  assert.equal("config" in pubApps.apps[0], false);
});

test("GET /campaigns filters out unverified, suspended, and unknown merchants for public callers while keeping owner access", async () => {
  const campaigns = [
    { id: "cmp_ok", merchantId: "mer_ok", state: "active" },
    { id: "cmp_unv", merchantId: "mer_unv", state: "active" },
    { id: "cmp_susp", merchantId: "mer_susp", state: "active" },
    { id: "cmp_missing", merchantId: "mer_missing", state: "active" },
  ];
  const visibility = new Map([
    ["mer_ok", { ownerId: "usr_ok", verified: true, suspended: false, published: true }],
    ["mer_unv", { ownerId: "usr_unv", verified: false, suspended: false, published: true }],
    ["mer_susp", { ownerId: "usr_susp", verified: true, suspended: true, published: true }],
  ]);
  const store = {
    async listCampaigns() { return campaigns; },
    async getMerchantVisibility(id) { return visibility.get(id) ?? null; },
    async getSession(tok) { return tok === "tok_susp" ? { id: "usr_susp", role: "player" } : null; },
  };
  const routes = createCampaignRoutes({ db: { store, campaigns: [] } });

  const anon = await routes["GET /campaigns"]({}, { req: fakeReq() });
  assert.deepEqual(anon.campaigns.map((c) => c.id), ["cmp_ok"]);

  const owner = await routes["GET /campaigns"]({}, { req: fakeReq({ headers: { authorization: "Bearer tok_susp" } }) });
  assert.deepEqual(owner.campaigns.map((c) => c.id), ["cmp_ok", "cmp_susp"]);
});

// ---------- 6. Startup DB retry/backoff on Postgres 57P03 ----------

test("retryOnDatabaseStarting retries transient 57P03 with capped exponential backoff and fails fast on other errors", async () => {
  assert.equal(isDatabaseStartingError(Object.assign(new Error("starting"), { code: PG_STARTING_UP })), true);
  assert.equal(isDatabaseStartingError(new Error("wrapped", { cause: { code: PG_STARTING_UP } })), true);
  assert.equal(isDatabaseStartingError(Object.assign(new Error("auth"), { code: "28P01" })), false);
  assert.equal(retryDelayMs(1, { initialDelayMs: 500, maxDelayMs: 5000 }), 500);
  assert.equal(retryDelayMs(2, { initialDelayMs: 500, maxDelayMs: 5000 }), 1000);
  assert.equal(retryDelayMs(5, { initialDelayMs: 500, maxDelayMs: 5000 }), 5000);
  assert.ok(DEFAULT_BOOT_RETRY.maxAttempts >= 5);

  // Recovers after 3 transient 57P03 errors.
  const slept = [];
  let calls = 0;
  const result = await retryOnDatabaseStarting(
    async () => {
      calls += 1;
      if (calls <= 3) throw Object.assign(new Error("the database system is starting up"), { code: "57P03" });
      return ["cmp_1"];
    },
    { maxAttempts: 5, initialDelayMs: 100, maxDelayMs: 250, sleep: async (ms) => slept.push(ms) },
  );
  assert.deepEqual(result, ["cmp_1"]);
  assert.equal(calls, 4);
  assert.deepEqual(slept, [100, 200, 250]);

  // Exhausting maxAttempts rethrows 57P03.
  const slept2 = [];
  await assert.rejects(
    retryOnDatabaseStarting(
      async () => { throw Object.assign(new Error("still starting"), { code: "57P03" }); },
      { maxAttempts: 3, initialDelayMs: 50, maxDelayMs: 500, sleep: async (ms) => slept2.push(ms) },
    ),
    (e) => e.code === "57P03",
  );
  assert.deepEqual(slept2, [50, 100]);

  // Non-57P03 error fails immediately with zero retries.
  const slept3 = [];
  let nonRetryCalls = 0;
  await assert.rejects(
    retryOnDatabaseStarting(
      async () => {
        nonRetryCalls += 1;
        throw Object.assign(new Error("bad password"), { code: "28P01" });
      },
      { maxAttempts: 5, sleep: async (ms) => slept3.push(ms) },
    ),
    (e) => e.code === "28P01",
  );
  assert.equal(nonRetryCalls, 1);
  assert.deepEqual(slept3, []);

  // server/src/index.mjs uses retryOnDatabaseStarting on boot.
  const indexSrc = readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
  assert.match(indexSrc, /retryOnDatabaseStarting/);
});

// ---------- 7. HEAD /health support ----------

test("HEAD /health returns 200 with empty body and security/cache headers; GET /health keeps JSON body; HEAD /unknown returns 404 empty", async () => {
  const routes = createRoutes(createContext({ env: {} }));
  const handler = createRequestHandler(routes, { trustedHosts: ["localhost", "127.0.0.1"] });

  const headRes = fakeRes();
  await handler(fakeReq({ method: "HEAD", url: "/health", headers: { host: "localhost" } }), headRes);
  assert.equal(headRes.statusCode, 200);
  assert.equal(headRes.text(), "");
  assert.equal(headRes.headers["cache-control"], "private, no-store");
  assert.equal(headRes.headers["x-content-type-options"], "nosniff");

  const getRes = fakeRes();
  await handler(fakeReq({ method: "GET", url: "/health", headers: { host: "localhost" } }), getRes);
  assert.equal(getRes.statusCode, 200);
  assert.equal(JSON.parse(getRes.text()).ok, true);

  const missingHead = fakeRes();
  await handler(fakeReq({ method: "HEAD", url: "/nope", headers: { host: "localhost" } }), missingHead);
  assert.equal(missingHead.statusCode, 404);
  assert.equal(missingHead.text(), "");

  const badHostHead = fakeRes();
  await handler(fakeReq({ method: "HEAD", url: "/health", headers: { host: "evil.example" } }), badHostHead);
  assert.equal(badHostHead.statusCode, 421);
  assert.equal(badHostHead.text(), "");
});
