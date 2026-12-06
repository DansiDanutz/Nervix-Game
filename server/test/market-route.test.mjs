/**
 * GET /market: public (no session, no level), read-only, rate limited per
 * client, cacheable for a few minutes, and never a network call in test runs.
 * Upstreams are an injected fetch; the only sockets are loopback to this API.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";

import { createMarketRoutes, MARKET_RATE } from "../src/routes/market.mjs";
import { META_REPO_RATE } from "../src/routes/meta.mjs";
import { createMarketFeed, loadMarketFeedConfig, MARKET_DISCLAIMER, MARKET_MAX_AGE_SECONDS, MARKET_SOURCES } from "../src/market-feed.mjs";
import { createRoutes } from "../src/routes/index.mjs";
import { createContext } from "../src/routes/context.mjs";
import { createRequestHandler } from "../src/routes/dispatch.mjs";
import { statusAndBody } from "../src/routes/http.mjs";
import { AccessError } from "../src/entitlement.mjs";
import { PUBLIC_DEMO_ALLOWED, PUBLIC_DEMO_DISABLED, PUBLIC_DEMO_DISABLED_READS, PUBLIC_DEMO_LIMITED } from "../src/routes/public-demo-policy.mjs";
import { createFakeClock } from "./helpers/fakeClock.mjs";

const TIPS = JSON.parse(readFileSync(new URL("./fixtures/market-tips-history.json", import.meta.url), "utf8"));
const BODIES = Object.freeze({
  tips: TIPS,
  fearGreed: { data: [{ value: "8", value_classification: "Extreme Fear" }] },
  global: { data: { total_market_cap: { usd: 1.6e12 }, market_cap_change_percentage_24h_usd: -3.5, market_cap_percentage: { btc: 52.9 } } },
  coins: { bitcoin: { usd: 43587, usd_24h_change: -1.1 } },
});
const PART_OF_URL = new Map(Object.entries(MARKET_SOURCES).map(([part, source]) => [source.url, part]));
const T0 = Date.parse("2026-12-03T21:00:00.000Z");
const LATEST_EXPIRES = Date.parse("2026-12-04T08:50:29.899Z");
const SAFE_DEMO_ENV = Object.freeze({ NERVIX_WORLD_PUBLIC_DEMO: "1", DATABASE_URL: "postgres:///nervix_world_demo?host=%2Ftmp" });
const TOP_KEYS = ["disclaimer", "market", "nextRefreshAt", "refreshedAt", "stale", "tips"];

/** A feed on a fake clock whose upstreams answer BODIES; every upstream call is recorded. */
function feedFixture() {
  const clock = createFakeClock(T0);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(BODIES[PART_OF_URL.get(url)]));
  };
  const feed = createMarketFeed({ config: loadMarketFeedConfig({}), fetchImpl, clock, log: () => {} });
  return { feed, clock, calls };
}

const params = (ip = "10.0.0.1", extra = {}) => ({ req: { socket: { remoteAddress: ip }, headers: {} }, ...extra });
const call = async (routes, body = {}, p = params()) => statusAndBody(await routes["GET /market"](body, p));

/** Replaces globalThis.fetch with one that fails the test if anything reaches the network. */
async function withoutNetwork(run) {
  const realFetch = globalThis.fetch;
  let used = 0;
  globalThis.fetch = async () => {
    used += 1;
    throw new Error("network used");
  };
  try {
    await run();
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(used, 0, "a test run reached the network");
}

/** The dispatcher on a loopback port; requests name their client in X-Forwarded-For, as the deploy proxy does. */
async function listen(routes) {
  const server = http.createServer(createRequestHandler(routes));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (path, client = "198.51.100.7", init = {}) => fetch(`${base}${path}`, { ...init, headers: { "x-forwarded-for": client, ...init.headers } });
  return { get, close: () => new Promise((resolve) => server.close(resolve)) };
}

test("GET /market is public: no session or cookie, and the answer is the spec's shape with the disclaimer", async () => {
  const { feed, clock } = feedFixture();
  await feed.refresh();
  const routes = createMarketRoutes({}, { feed, now: clock.now });
  assert.deepEqual(Object.keys(routes), ["GET /market"]);
  const [status, body, cacheControl] = await call(routes);
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), TOP_KEYS);
  assert.equal(body.disclaimer, MARKET_DISCLAIMER);
  assert.equal(body.stale, false);
  assert.equal(body.tips.latest.headline, TIPS.briefs[0].headline);
  assert.equal(body.tips.latest.expired, false);
  assert.deepEqual(body.market.coins, [{ symbol: "BTC", priceUsd: 43587, change24hPct: -1.1 }]);
  assert.equal(cacheControl, `public, max-age=${MARKET_MAX_AGE_SECONDS}`);
  assert.ok(!JSON.stringify(body).includes("SAMANTHA"));
});

test("a forged body, query or cookie changes nothing, and nothing from the request reaches an upstream", async () => {
  const { feed, clock, calls } = feedFixture();
  const routes = createMarketRoutes({}, { feed, now: clock.now });
  const forged = params("10.0.0.9", { url: "https://evil.example/x", part: "tips" });
  forged.req.headers = { cookie: "nervix_session=sess_x", "x-forwarded-for": "203.0.113.9", authorization: "Bearer zz" };
  await call(routes, { stale: false, tips: { headline: "forged" } }, forged);
  await feed.idle();
  const [, clean] = await call(routes);
  const [, again] = await call(routes, { tips: "x" }, forged);
  assert.deepEqual(again, clean);
  assert.deepEqual(calls.map((c) => c.url).sort(), Object.values(MARKET_SOURCES).map((s) => s.url).sort());
  for (const { init } of calls) assert.deepEqual(Object.keys(init.headers).sort(), ["accept", "user-agent"]);
  const sent = JSON.stringify(calls.map((c) => [c.url, c.init.headers]));
  for (const leak of ["10.0.0.9", "203.0.113.9", "sess_x", "Bearer", "evil.example"]) assert.ok(!sent.includes(leak), leak);
});

test("it is rate limited per client like the other public reads", async () => {
  assert.deepEqual(MARKET_RATE, META_REPO_RATE);
  const { feed, clock } = feedFixture();
  await feed.refresh();
  const routes = createMarketRoutes({}, { feed, now: clock.now });
  for (let i = 0; i < MARKET_RATE.burst; i += 1) await call(routes, {}, params("10.0.0.1"));
  await assert.rejects(call(routes, {}, params("10.0.0.1")), (e) => e instanceof AccessError && e.code === "cap_reached");
  assert.equal((await call(routes, {}, params("10.0.0.2")))[0], 200);
  clock.advance(1_000);
  assert.equal((await call(routes, {}, params("10.0.0.1")))[0], 200, "the budget refills");
});

test("over HTTP: 200 with a short public max-age cut at the tips' expiry; 429 and other methods stay private, no-store", async () => {
  const { feed, clock } = feedFixture();
  await feed.refresh();
  const api = await listen(createMarketRoutes({}, { feed, now: clock.now }));
  try {
    const ok = await api.get("/market");
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("cache-control"), `public, max-age=${MARKET_MAX_AGE_SECONDS}`);
    assert.equal(ok.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(Object.keys(await ok.json()).sort(), TOP_KEYS);

    clock.advance(LATEST_EXPIRES - T0 - 42_000);
    await feed.idle();
    assert.equal((await api.get("/market", "198.51.100.8")).headers.get("cache-control"), "public, max-age=42");

    for (let i = 0; i < MARKET_RATE.burst; i += 1) await (await api.get("/market", "198.51.100.9")).arrayBuffer();
    const limited = await api.get("/market", "198.51.100.9");
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get("cache-control"), "private, no-store");
    assert.equal((await limited.json()).error, "cap_reached");

    const post = await api.get("/market", "198.51.100.10", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
    assert.equal(post.status, 404);
    assert.equal(post.headers.get("cache-control"), "private, no-store");
  } finally {
    await feed.idle();
    await api.close();
  }
});

test("test runs never reach the network: the context's feed is offline when NODE_ENV=test", async () => {
  await withoutNetwork(async () => {
    const ctx = createContext({ env: { NODE_ENV: "test" } });
    const routes = createRoutes(ctx);
    const stop = ctx.market.start();
    const [status, body] = await call(routes);
    await ctx.market.idle();
    stop();
    assert.equal(status, 200);
    assert.equal(body.market, null);
    assert.equal(body.tips, null);
    assert.equal(body.disclaimer, MARKET_DISCLAIMER);
  });
});

test("MARKET_FEED_ENABLED=0 in the context: the empty shape and no fetch at all", async () => {
  await withoutNetwork(async () => {
    const ctx = createContext({ env: { MARKET_FEED_ENABLED: "0" } });
    ctx.market.start()();
    const [, body] = await call(createRoutes(ctx));
    assert.deepEqual(body, { refreshedAt: null, nextRefreshAt: null, stale: false, market: null, tips: null, disclaimer: MARKET_DISCLAIMER });
  });
});

test("an invalid market variable stops the context, naming the variable and not its value", () => {
  assert.throws(() => createContext({ env: { MARKET_TIPS_URL: "https://evil.example/tips.json" } }), (e) => /MARKET_TIPS_URL/.test(e.message) && !e.message.includes("evil.example"));
  assert.throws(() => createContext({ env: { MARKET_FEED_ENABLED: "maybe" } }), /MARKET_FEED_ENABLED/);
});

test("the public demo serves it unchanged: a GET needs no policy entry, and its feed is on by default", () => {
  const ctx = createContext({ env: SAFE_DEMO_ENV });
  const routes = createRoutes(ctx);
  assert.equal(typeof routes["GET /market"], "function");
  const classified = [...PUBLIC_DEMO_DISABLED, ...PUBLIC_DEMO_DISABLED_READS, ...Object.keys(PUBLIC_DEMO_LIMITED), ...PUBLIC_DEMO_ALLOWED];
  assert.ok(!classified.some((key) => key.includes("/market")));
  assert.equal(typeof ctx.market.start, "function");
});

test("a context without a feed serves the empty shape and fetches nothing", async () => {
  await withoutNetwork(async () => {
    const [, body] = await call(createMarketRoutes({}));
    assert.equal(body.tips, null);
    assert.equal(body.refreshedAt, null);
  });
});
