import test from "node:test";
import assert from "node:assert/strict";

import { createSiteFraming, framingOf, FRAMING_CACHE_MS } from "../src/site-framing.mjs";
import { createHouseRoutes } from "../src/routes/houses.mjs";

const PUBLIC = "93.184.216.34";
const URL_ = "https://shop.example.com/play";

function site({ headers = {}, status = 200, address = PUBLIC } = {}) {
  const calls = [];
  return {
    calls,
    deps: {
      lookup: async () => [{ address, family: 4 }],
      transport: async ({ url }) => {
        calls.push(url.href);
        return { status, headers, body: (async function* () {})(), remoteAddress: address };
      },
    },
  };
}

test("a site without framing headers may be shown", () => {
  assert.deepEqual(framingOf({}), { known: true, frameAncestors: [], sameOriginOnly: false });
});

test("every policy's frame-ancestors is reported, and it replaces X-Frame-Options", () => {
  const headers = { "content-security-policy": "default-src 'self'; frame-ancestors 'none', frame-ancestors https://a.example *.b.example", "x-frame-options": "DENY" };
  assert.deepEqual(framingOf(headers), { known: true, frameAncestors: [["'none'"], ["https://a.example", "*.b.example"]], sameOriginOnly: false });
});

test("X-Frame-Options alone refuses other pages", () => {
  for (const value of ["DENY", "SAMEORIGIN", "sameorigin"]) assert.equal(framingOf({ "x-frame-options": value }).sameOriginOnly, true);
});

test("an oversized policy is unknown, not shortened", () => {
  const many = Array.from({ length: 40 }, (_, i) => `https://s${i}.example`).join(" ");
  assert.equal(framingOf({ "content-security-policy": `frame-ancestors ${many}` }).known, false);
});

test("a private address, an error page or another site's redirect is unknown", async () => {
  const priv = site({ address: "10.0.0.1" });
  assert.equal((await createSiteFraming({ deps: priv.deps })(URL_)).known, false);
  assert.deepEqual(priv.calls, [], "refused before any connection");
  assert.equal((await createSiteFraming({ deps: site({ status: 500 }).deps })(URL_)).known, false);
  assert.equal((await createSiteFraming({ deps: site({ status: 302, headers: { location: "https://other.example/" } }).deps })(URL_)).known, false);
});

test("concurrent visitors share one request, and it is repeated after the cache time", async () => {
  const s = site();
  let time = 0;
  const check = createSiteFraming({ deps: s.deps, now: () => time });
  await Promise.all([check(URL_), check(URL_), check(URL_)]);
  assert.deepEqual(s.calls, [URL_]);
  time = FRAMING_CACHE_MS;
  await check(URL_);
  assert.equal(s.calls.length, 2);
});

function routesFor({ published = true, showApp = true } = {}) {
  const s = site({ headers: { "x-frame-options": "DENY" } });
  const user = { id: "usr_v", role: "player", emailVerified: true, profileCompleted: true };
  const store = {
    getSession: async () => user,
    listMerchantsByOwner: async () => [],
    getHouse: async () => ({ propertyId: "prop_a", ownerId: "usr_a", merchantId: "mer_a", published, appUrl: URL_, listings: [] }),
    getHouseProfile: async () => ({ display: { showApp }, websiteUrl: null }),
  };
  const routes = createHouseRoutes({ db: { store }, passport: { website: s.deps } });
  const params = { propertyId: "prop_a", req: { headers: { cookie: "nervix_session=s" }, socket: { remoteAddress: PUBLIC } } };
  return { s, get: (kind) => routes["GET /houses/:propertyId/site"]({}, { ...params, kind }) };
}

test("the route checks the stored address only, for a visitor of a published house", async () => {
  const { get, s } = routesFor();
  assert.deepEqual(await get("app"), { url: URL_, framing: { known: true, frameAncestors: [], sameOriginOnly: true } });
  assert.deepEqual(s.calls, [URL_]);
  assert.deepEqual(await get("website"), { error: "unknown_site" }, "no website stored");
  assert.deepEqual(await get("https://evil.example/"), { error: "unknown_site" });
});

test("an unpublished house or a hidden app is never fetched", async () => {
  const hiddenHouse = routesFor({ published: false });
  assert.deepEqual(await hiddenHouse.get("app"), { error: "unknown_house" });
  const hiddenApp = routesFor({ showApp: false });
  assert.deepEqual(await hiddenApp.get("app"), { error: "unknown_site" });
  assert.deepEqual([hiddenHouse.s.calls, hiddenApp.s.calls], [[], []]);
});
