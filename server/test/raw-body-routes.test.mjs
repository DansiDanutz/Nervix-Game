/**
 * M5: raw-body routes are marked per route (rawBodyRoute), not by a
 * hard-coded path. They skip the JSON rule (they read bytes), but still get
 * the Origin check for cookie writes, unless the route is an HMAC-verified
 * provider webhook, whose signature is its only authority.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { createRequestHandler } from "../src/routes/dispatch.mjs";
import { rawBodyRoute } from "../src/routes/write-guard.mjs";
import { createRoutes } from "../src/routes/index.mjs";
import { createContext } from "../src/routes/context.mjs";
import { applyPublicDemoPolicy, PUBLIC_DEMO_ALLOWED, PUBLIC_DEMO_DISABLED, PUBLIC_DEMO_DISABLED_READS, PUBLIC_DEMO_LIMITED } from "../src/routes/public-demo-policy.mjs";

const calls = [];
const ROUTES = Object.freeze({
  "POST /uploads": rawBodyRoute(async ({ raw }) => (calls.push(raw.length), { bytes: raw.length })),
  "POST /webhooks/provider": rawBodyRoute(async ({ raw }) => (calls.push(raw.length), { bytes: raw.length }), { hmacVerified: true }),
  "POST /json": async (body) => (calls.push(body), { ok: true }),
});
let server;
let base;

test.before(async () => {
  server = http.createServer(createRequestHandler(ROUTES, { allowedOrigins: [] }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => new Promise((r) => server.close(r)));
test.beforeEach(() => {
  calls.length = 0;
});

const post = (path, headers, body = "bytes") => fetch(`${base}${path}`, { method: "POST", headers, body });
const FOREIGN_COOKIE = Object.freeze({ "content-type": "image/png", cookie: "nervix_session=s1", origin: "https://evil.example" });

test("a raw-body route reads non-JSON bytes", async () => {
  const res = await post("/uploads", { "content-type": "image/png" });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { bytes: 5 });
});

test("a raw-body route still refuses a cross-site cookie write", async () => {
  const res = await post("/uploads", FOREIGN_COOKIE);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, "cross_origin");
  const marked = await post("/uploads", { "content-type": "image/png", cookie: "nervix_session=s1", "sec-fetch-site": "cross-site" });
  assert.equal(marked.status, 403);
  assert.equal(calls.length, 0);
});

test("only an HMAC-verified webhook skips the Origin check", async () => {
  const res = await post("/webhooks/provider", FOREIGN_COOKIE);
  assert.equal(res.status, 200);
  assert.deepEqual(calls, [5]);
});

test("an unmarked route keeps the JSON rule", async () => {
  assert.equal((await post("/json", { "content-type": "image/png" })).status, 415);
});

test("the NervixPay webhook is the only raw-body route, and it is marked HMAC-verified", () => {
  const routes = createRoutes(createContext({ env: { NODE_ENV: "test" } }));
  const raw = Object.entries(routes).filter(([, handler]) => handler.rawBody).map(([key, handler]) => [key, handler.rawBody.hmacVerified]);
  assert.deepEqual(raw, [["POST /webhooks/nervixpay", true]]);
});

// R5: the public demo policy wraps handlers; the wrappers must keep the raw-body marker.
const SAFE_DEMO_ENV = Object.freeze({ NERVIX_WORLD_PUBLIC_DEMO: "1", DATABASE_URL: "postgres:///nervix_world_demo?host=%2Ftmp" });

test("in the public demo the NervixPay webhook keeps its raw-body marker", () => {
  const routes = createRoutes(createContext({ env: SAFE_DEMO_ENV }));
  assert.deepEqual(routes["POST /webhooks/nervixpay"].rawBody, { hmacVerified: true });
});

test("a disabled raw-body route answers demo_disabled, not the JSON rule's 415", async () => {
  const routes = createRoutes(createContext({ env: SAFE_DEMO_ENV }));
  const demo = http.createServer(createRequestHandler(routes, { allowedOrigins: [] }));
  await new Promise((r) => demo.listen(0, "127.0.0.1", r));
  try {
    const res = await fetch(`http://127.0.0.1:${demo.address().port}/webhooks/nervixpay`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: "bytes" });
    assert.equal((await res.json()).error, "demo_disabled");
  } finally {
    await new Promise((r) => demo.close(r));
  }
});

test("a rate-limited raw-body route keeps its marker through the public demo policy", () => {
  const stub = async () => ({ ok: true });
  const keys = [...PUBLIC_DEMO_ALLOWED, ...PUBLIC_DEMO_DISABLED, ...PUBLIC_DEMO_DISABLED_READS, ...Object.keys(PUBLIC_DEMO_LIMITED)];
  const table = Object.fromEntries(keys.map((key) => [key, stub]));
  const [limitedKey] = Object.keys(PUBLIC_DEMO_LIMITED);
  const marked = { ...table, [limitedKey]: rawBodyRoute(stub) };
  assert.deepEqual(applyPublicDemoPolicy(marked)[limitedKey].rawBody, { hmacVerified: false });
  assert.equal(applyPublicDemoPolicy(table)[limitedKey].rawBody, undefined, "an unmarked route stays unmarked");
});

test("M3: a handler's own status passes through the dispatcher, for raw-body and JSON routes", async () => {
  const { httpResponse } = await import("../src/routes/http.mjs");
  const table = Object.freeze({
    "POST /hook": rawBodyRoute(async () => httpResponse(422, { error: "mismatch" }), { hmacVerified: true }),
    "POST /json": async () => httpResponse(409, { error: "conflict" }),
    "POST /plain": async () => ({ ok: true }),
  });
  const s = http.createServer(createRequestHandler(table, { allowedOrigins: [] }));
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const at = (path, type) => fetch(`http://127.0.0.1:${s.address().port}${path}`, { method: "POST", headers: { "content-type": type }, body: "{}" });
  try {
    const hook = await at("/hook", "application/octet-stream");
    assert.deepEqual([hook.status, await hook.json()], [422, { error: "mismatch" }]);
    const json = await at("/json", "application/json");
    assert.deepEqual([json.status, await json.json()], [409, { error: "conflict" }]);
    assert.equal((await at("/plain", "application/json")).status, 200);
  } finally {
    await new Promise((r) => s.close(r));
  }
});
