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
