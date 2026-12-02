/**
 * M1 (T9): every write route is explicitly classified for the public demo
 * (disabled, rate limited or allowed) in routes/public-demo-policy.mjs, so a
 * new money or creator route can never ship to the internet by default.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { createRoutes } from "../src/routes/index.mjs";
import { createContext } from "../src/routes/context.mjs";
import {
  applyPublicDemoPolicy, unclassifiedWriteRoutes, isWriteRoute,
  PUBLIC_DEMO_ALLOWED, PUBLIC_DEMO_DISABLED, PUBLIC_DEMO_LIMITED,
} from "../src/routes/public-demo-policy.mjs";
import { FORBIDDEN_ENV, publicDemoRefusals } from "../src/public-demo.mjs";
import { SESSIONS } from "../seed/fixtures/index.mjs";

const routes = createRoutes(createContext({ env: {} }));
const writes = Object.keys(routes).filter(isWriteRoute);
const classified = [...PUBLIC_DEMO_DISABLED, ...Object.keys(PUBLIC_DEMO_LIMITED), ...PUBLIC_DEMO_ALLOWED];
const SAFE_DEMO_ENV = Object.freeze({ NERVIX_WORLD_PUBLIC_DEMO: "1", DATABASE_URL: "postgres:///nervix_world_demo?host=%2Ftmp" });

test("the route table has write routes to classify", () => {
  assert.ok(writes.length > 30, String(writes.length));
  assert.ok(writes.includes("POST /campaigns") && writes.includes("PUT /me/avatar") && writes.includes("DELETE /merchants/:merchantId/apps/:appId/connect"));
});

test("every write route is classified exactly once", () => {
  assert.deepEqual(unclassifiedWriteRoutes(routes), []);
  assert.equal(new Set(classified).size, classified.length, "a route is classified twice");
});

test("every classified key is a real write route (no stale entries)", () => {
  for (const key of classified) assert.ok(writes.includes(key), key);
});

test("the policy refuses a route table with an unclassified write route", () => {
  const extended = { ...routes, "POST /zz/unclassified": async () => ({}) };
  assert.deepEqual(unclassifiedWriteRoutes(extended), ["POST /zz/unclassified"]);
  assert.throws(() => applyPublicDemoPolicy(extended), /unclassified write route POST \/zz\/unclassified/);
  assert.doesNotThrow(() => applyPublicDemoPolicy({ ...routes, "GET /zz/read": async () => ({}) }));
});

test("the public demo context builds its routes, and campaign writes stay disabled", async () => {
  const demo = createRoutes(createContext({ env: SAFE_DEMO_ENV }));
  for (const key of PUBLIC_DEMO_DISABLED.filter((k) => k.includes("/campaigns"))) {
    await assert.rejects(demo[key]({}, {}), (e) => e.code === "demo_disabled", key);
  }
});

test("NERVIXPAY_BASE_URL is forbidden in the public demo", () => {
  assert.ok(FORBIDDEN_ENV.includes("NERVIXPAY_BASE_URL"));
  assert.deepEqual(publicDemoRefusals(SAFE_DEMO_ENV), []);
  assert.deepEqual(publicDemoRefusals({ ...SAFE_DEMO_ENV, NERVIXPAY_BASE_URL: "https://pay.example" }), ["NERVIXPAY_BASE_URL must not be set"]);
});

test("M3: membership money routes are disabled on the public demo; only the reviewed demo grant is rate limited", () => {
  for (const key of ["POST /memberships/checkout", "POST /memberships/trial", "POST /memberships/cancel", "POST /memberships/demo/pay", "POST /webhooks/nervixpay"]) {
    assert.ok(PUBLIC_DEMO_DISABLED.includes(key), key);
  }
  assert.ok(Object.hasOwn(PUBLIC_DEMO_LIMITED, "POST /memberships/demo"));
  assert.ok(!PUBLIC_DEMO_ALLOWED.some((key) => key.includes("/memberships")));
});

test("W4: the journal write is allowed on the public demo, where it still needs a real session", async () => {
  assert.ok(PUBLIC_DEMO_ALLOWED.includes("POST /me/journal"));
  assert.ok(!PUBLIC_DEMO_DISABLED.includes("POST /me/journal") && !Object.hasOwn(PUBLIC_DEMO_LIMITED, "POST /me/journal"));
  const demo = createRoutes(createContext({ env: SAFE_DEMO_ENV }));
  const from = (headers) => ({ req: { socket: { remoteAddress: "203.0.113.40" }, headers } });
  const unauthorized = (e) => e.code === "unauthorized";
  await assert.rejects(demo["POST /me/journal"]({ landmark: "fountain" }, from({})), unauthorized);
  // Fixture session ids are published in the repository: the public demo never looks one up.
  const fixture = from({ authorization: `Bearer ${SESSIONS.visitor}` });
  await assert.rejects(demo["POST /me/journal"]({ landmark: "fountain", userId: "usr_visitor" }, fixture), unauthorized);
  assert.deepEqual(await demo["GET /me/journal"]({}, fixture), { journal: { found: [], total: 7 } });
});
