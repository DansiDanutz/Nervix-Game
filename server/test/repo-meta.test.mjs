/** GET /meta/repo: the open-source badge's repo facts, fetched server-side, cached, and never client-derived. */
import test from "node:test";
import assert from "node:assert/strict";
import { createRepoMeta, DEFAULT_REPO_URL, REPO_CACHE_MS, REPO_FETCH_TIMEOUT_MS, repoConfig } from "../src/repo-meta.mjs";
import { createMetaRoutes, META_REPO_RATE } from "../src/routes/meta.mjs";
import { createRoutes } from "../src/routes/index.mjs";
import { createContext } from "../src/routes/context.mjs";
import { AccessError } from "../src/entitlement.mjs";

const okFetch = (stars = 7, license = "AGPL-3.0") => async () => ({ ok: true, status: 200, json: async () => ({ stargazers_count: stars, license: { spdx_id: license }, owner: { login: "someone-private" } }) });
const clock = () => { const c = { t: 1_000_000, now: () => c.t }; return c; };

test("the repo URL is a constant with an env override that must be an https github.com repo", () => {
  assert.equal(DEFAULT_REPO_URL, "https://github.com/DansiDanutz/Nervix-Game");
  assert.deepEqual(repoConfig({}), { url: DEFAULT_REPO_URL, owner: "DansiDanutz", repo: "Nervix-Game" });
  assert.equal(repoConfig({ NERVIX_REPO_URL: "https://github.com/acme/fork/" }).url, "https://github.com/acme/fork");
  for (const bad of ["http://github.com/a/b", "https://evil.example/a/b", "https://github.com/a", "javascript:alert(1)", "https://github.com/a/b/c"]) {
    assert.throws(() => repoConfig({ NERVIX_REPO_URL: bad }), /NERVIX_REPO_URL/);
  }
});

test("get returns exactly { url, stars, license } and sends only a generic request", async () => {
  const seen = [];
  const meta = createRepoMeta({ fetchImpl: async (url, init) => { seen.push([url, init]); return okFetch(12)(); } });
  assert.deepEqual(await meta.get(), { url: DEFAULT_REPO_URL, stars: 12, license: "AGPL-3.0" });
  const [[url, init]] = seen;
  assert.equal(url, "https://api.github.com/repos/DansiDanutz/Nervix-Game");
  assert.deepEqual(Object.keys(init.headers).map((k) => k.toLowerCase()).sort(), ["accept", "user-agent"]);
  assert.equal(init.headers["User-Agent"], "nervix-world-server");
  assert.ok(init.signal instanceof AbortSignal);
});

test("the result is cached for 15 minutes, then refetched", async () => {
  const c = clock();
  let calls = 0;
  const meta = createRepoMeta({ now: c.now, fetchImpl: async () => { calls += 1; return okFetch(calls)(); } });
  assert.equal(REPO_CACHE_MS, 15 * 60_000);
  assert.equal((await meta.get()).stars, 1);
  c.t += REPO_CACHE_MS - 1;
  assert.equal((await meta.get()).stars, 1);
  c.t += 1;
  assert.equal((await meta.get()).stars, 2);
  assert.equal(calls, 2);
});

test("concurrent reads share one upstream request", async () => {
  let calls = 0;
  const meta = createRepoMeta({ fetchImpl: async () => { calls += 1; return okFetch(3)(); } });
  const [a, b] = await Promise.all([meta.get(), meta.get()]);
  assert.deepEqual(a, b);
  assert.equal(calls, 1);
});

test("the timeout is at most 3 seconds and a hung upstream falls back to null stars", async () => {
  assert.ok(REPO_FETCH_TIMEOUT_MS <= 3000);
  const meta = createRepoMeta({ timeoutMs: 20, fetchImpl: (_url, { signal }) => new Promise((_res, rej) => signal.addEventListener("abort", () => rej(signal.reason))) });
  assert.deepEqual(await meta.get(), { url: DEFAULT_REPO_URL, stars: null, license: null });
});

test("on failure the last good value is served; before any good value stars are null", async () => {
  const c = clock();
  let mode = "ok";
  const meta = createRepoMeta({ now: c.now, fetchImpl: async () => { if (mode === "throw") throw new Error("down"); if (mode === "500") return { ok: false, status: 500, json: async () => ({}) }; return okFetch(9)(); } });
  mode = "throw";
  assert.equal((await meta.get()).stars, null);
  c.t += 60_000;
  mode = "ok";
  assert.equal((await meta.get()).stars, 9);
  for (const bad of ["throw", "500"]) {
    c.t += REPO_CACHE_MS;
    mode = bad;
    assert.deepEqual(await meta.get(), { url: DEFAULT_REPO_URL, stars: 9, license: "AGPL-3.0" });
  }
});

test("a failed refresh is not retried on every request (short backoff)", async () => {
  const c = clock();
  let calls = 0;
  const meta = createRepoMeta({ now: c.now, fetchImpl: async () => { calls += 1; throw new Error("down"); } });
  await meta.get(); await meta.get(); await meta.get();
  assert.equal(calls, 1);
});

test("malformed upstream bodies are rejected: negative, fractional or non-numeric stars, odd licenses", async () => {
  for (const body of [{ stargazers_count: -1 }, { stargazers_count: 1.5 }, { stargazers_count: "9" }, {}, null]) {
    const meta = createRepoMeta({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => body }) });
    assert.equal((await meta.get()).stars, null);
  }
  const meta = createRepoMeta({ fetchImpl: okFetch(2, "<script>x</script>") });
  assert.equal((await meta.get()).license, null);
});

test("the route returns the shape, is public read-only, rate limited per client and never forwards the client address", async () => {
  const seen = [];
  const c = clock();
  const routes = createMetaRoutes({}, { now: c.now, fetchImpl: async (url, init) => { seen.push(init); return okFetch(5)(); } });
  const call = (ip) => routes["GET /meta/repo"]({}, { req: { socket: { remoteAddress: ip }, headers: { "x-forwarded-for": "203.0.113.9", cookie: "s=1" } } });
  assert.deepEqual(await call("10.0.0.1"), { url: DEFAULT_REPO_URL, stars: 5, license: "AGPL-3.0" });
  assert.equal(JSON.stringify(seen).includes("10.0.0.1") || JSON.stringify(seen).includes("203.0.113.9") || JSON.stringify(seen).includes("cookie"), false);
  for (let i = 1; i < META_REPO_RATE.burst; i += 1) await call("10.0.0.1");
  await assert.rejects(call("10.0.0.1"), (e) => e instanceof AccessError && e.code === "cap_reached");
  assert.equal((await call("10.0.0.2")).stars, 5);
  assert.deepEqual(Object.keys(routes), ["GET /meta/repo"]);
});

test("the public demo serves it unchanged (read-only, no policy entry needed)", async () => {
  const env = { NERVIX_WORLD_PUBLIC_DEMO: "1", DATABASE_URL: "postgres:///nervix_demo?host=/tmp" };
  const routes = createRoutes(createContext({ env }));
  assert.equal(typeof routes["GET /meta/repo"], "function");
});

test("test runs never reach the network: the route answers with null stars", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("network used"); };
  try {
    const routes = createMetaRoutes({ testMode: true });
    assert.deepEqual(await routes["GET /meta/repo"]({}, {}), { url: DEFAULT_REPO_URL, stars: null, license: null });
  } finally {
    globalThis.fetch = realFetch;
  }
});
