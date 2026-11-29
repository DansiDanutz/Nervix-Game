/**
 * Every Business Passport route, reads included, is PUBLIC_DEMO_DISABLED
 * (plan 7A; AGENTS.md "Adding a route"): the public demo refuses each one
 * before its handler runs, so no merchant is verified and no outbound
 * website check starts from the internet.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { createRoutes } from "../src/routes/index.mjs";
import { createContext } from "../src/routes/context.mjs";
import { PUBLIC_DEMO_ALLOWED, PUBLIC_DEMO_DISABLED, PUBLIC_DEMO_DISABLED_READS, PUBLIC_DEMO_LIMITED } from "../src/routes/public-demo-policy.mjs";

const SAFE_DEMO_ENV = Object.freeze({ NERVIX_WORLD_PUBLIC_DEMO: "1", DATABASE_URL: "postgres:///nervix_world_demo?host=%2Ftmp" });
const passportKeys = (routes) => Object.keys(routes).filter((k) => k.includes("/passport"));

test("the ten passport routes exist (nine M14-lite, plus the B4 business name); writes are in PUBLIC_DEMO_DISABLED, reads in PUBLIC_DEMO_DISABLED_READS, none allowed or limited", () => {
  const keys = passportKeys(createRoutes(createContext({ env: {} })));
  assert.deepEqual(keys.sort(), [
    "GET /admin/passports",
    "GET /me/passport",
    "GET /merchants/:merchantId/passport",
    "POST /admin/passports/:merchantId/approve",
    "POST /admin/passports/:merchantId/reject",
    "POST /merchants/:merchantId/passport/check",
    "POST /merchants/:merchantId/passport/name",
    "POST /merchants/:merchantId/passport/nervixpay",
    "POST /merchants/:merchantId/passport/offer",
    "POST /merchants/:merchantId/passport/website",
  ]);
  for (const key of keys) {
    assert.ok(key.startsWith("GET ") ? PUBLIC_DEMO_DISABLED_READS.includes(key) : PUBLIC_DEMO_DISABLED.includes(key), key);
    assert.ok(!PUBLIC_DEMO_ALLOWED.includes(key) && !Object.hasOwn(PUBLIC_DEMO_LIMITED, key), key);
  }
});

test("the public demo refuses every passport route with demo_disabled, whatever the body claims", async () => {
  const demo = createRoutes(createContext({ env: SAFE_DEMO_ENV }));
  const forged = { nervixpayMerchantId: "demo_x", origin: "https://x.example.com", listingId: "off_1", reason: "x", status: "approved" };
  for (const key of passportKeys(demo)) {
    await assert.rejects(demo[key](forged, { merchantId: "mer_x", req: { headers: {} } }), (e) => e.code === "demo_disabled", key);
  }
});
