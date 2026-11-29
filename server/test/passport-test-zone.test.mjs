/**
 * The test-only DNS zone for the Business Passport website check (E2E). The
 * browser E2E runs the real server process, so it cannot inject a resolver in
 * code: with NODE_ENV=test and NERVIX_PASSPORT_TEST_ZONE naming a JSON file,
 * the TXT lookup reads that file and the homepage fetch never leaves the
 * process. Anywhere else (not test, the public demo) the variable is ignored
 * and the real, SSRF-guarded network deps are used.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { testZoneWebsiteDeps } from "../src/passport-test-zone.mjs";
import { createContext } from "../src/routes/context.mjs";
import { verifyWebsite } from "../src/passport-fetch.mjs";

const dir = mkdtempSync(join(tmpdir(), "nervix-zone-"));
const zone = join(dir, "zone.json");
test.after(() => rmSync(dir, { recursive: true, force: true }));

const TOKEN = "a".repeat(32);
const ORIGIN = "https://shop.example.com";

test("ignored unless NODE_ENV=test and the variable is set; never on the public demo", () => {
  assert.equal(testZoneWebsiteDeps({ NERVIX_PASSPORT_TEST_ZONE: zone }), null);
  assert.equal(testZoneWebsiteDeps({ NODE_ENV: "production", NERVIX_PASSPORT_TEST_ZONE: zone }), null);
  assert.equal(testZoneWebsiteDeps({ NODE_ENV: "test" }), null);
  assert.equal(testZoneWebsiteDeps({ NODE_ENV: "test", NERVIX_PASSPORT_TEST_ZONE: "  " }), null);
  assert.equal(testZoneWebsiteDeps({ NODE_ENV: "test", NERVIX_PASSPORT_TEST_ZONE: zone, NERVIX_WORLD_PUBLIC_DEMO: "1" }), null);
  assert.ok(testZoneWebsiteDeps({ NODE_ENV: "test", NERVIX_PASSPORT_TEST_ZONE: zone }));
});

test("createContext wires the zone into ctx.passport only in a test run", () => {
  assert.equal(createContext({ env: { NERVIX_PASSPORT_TEST_ZONE: zone } }).passport, undefined);
  const ctx = createContext({ env: { NODE_ENV: "test", NERVIX_PASSPORT_TEST_ZONE: zone } });
  assert.equal(typeof ctx.passport.website.resolveTxt, "function");
});

test("TXT records come from the zone file, read on every lookup; a missing name is ENODATA", async () => {
  const deps = testZoneWebsiteDeps({ NODE_ENV: "test", NERVIX_PASSPORT_TEST_ZONE: zone });
  writeFileSync(zone, JSON.stringify({ txt: {} }));
  const missing = await verifyWebsite({ origin: ORIGIN, token: TOKEN }, deps);
  assert.equal(missing.ok, false);
  assert.equal(missing.detail.dnsTxt, "dns_txt_not_found");
  writeFileSync(zone, JSON.stringify({ txt: { "_nervix.shop.example.com": [[`nervix-verify=${TOKEN}`]] } }));
  const found = await verifyWebsite({ origin: ORIGIN, token: TOKEN }, deps);
  assert.deepEqual([found.ok, found.method], [true, "dns_txt"]);
});

test("the homepage is never fetched: the zone has no addresses, so the meta-tag probe fails closed", async () => {
  const deps = testZoneWebsiteDeps({ NODE_ENV: "test", NERVIX_PASSPORT_TEST_ZONE: zone });
  writeFileSync(zone, JSON.stringify({ txt: {} }));
  await assert.rejects(deps.lookup("shop.example.com"), (e) => e.code === "ENOTFOUND");
  await assert.rejects(deps.transport({}), /never/);
  const r = await verifyWebsite({ origin: ORIGIN, token: TOKEN }, deps);
  assert.equal(r.detail.metaTag, "dns_failed");
});

test("a missing or malformed zone file fails the check, never verifies it", async () => {
  const deps = testZoneWebsiteDeps({ NODE_ENV: "test", NERVIX_PASSPORT_TEST_ZONE: join(dir, "nope.json") });
  assert.equal((await verifyWebsite({ origin: ORIGIN, token: TOKEN }, deps)).ok, false);
  const bad = join(dir, "bad.json");
  writeFileSync(bad, JSON.stringify({ txt: { "_nervix.shop.example.com": "nervix-verify=x" } }));
  const deps2 = testZoneWebsiteDeps({ NODE_ENV: "test", NERVIX_PASSPORT_TEST_ZONE: bad });
  const r = await verifyWebsite({ origin: ORIGIN, token: TOKEN }, deps2);
  assert.deepEqual([r.ok, r.detail.dnsTxt], [false, "dns_failed"]);
});
