import test from "node:test";
import assert from "node:assert/strict";
import type { Call } from "./http.ts";
import { DEFAULT_ACCENT, parseConstructionSites, parseWorldHouseLink, parseWorldHouses, worldEndpoints } from "./world.ts";

const entry = { plotId: "plot_a", propertyId: "prop_a", merchantName: "Merchant A", verified: true, theme: "merchant_house", accent: "#112233" };

test("worldHouses calls GET /world/houses with no body and returns the parsed list", async () => {
  const calls: [string, unknown, unknown][] = [];
  const call = (async (path: string, body?: unknown, method?: string) => {
    calls.push([path, body, method]);
    return { houses: [entry] };
  }) as Call;
  const houses = await worldEndpoints(call).worldHouses();
  assert.deepEqual(calls, [["/world/houses", undefined, undefined]]);
  assert.deepEqual(houses, [{ ...entry, nervixpayConfirmed: false }], "an older server says nothing about NervixPay: no check mark");
});

test("parseWorldHouses keeps only the directory fields and freezes the result", () => {
  const [h] = parseWorldHouses({ houses: [{ ...entry, ownerId: "usr_x", extra: 1 }] });
  assert.deepEqual(Object.keys(h).sort(), ["accent", "merchantName", "nervixpayConfirmed", "plotId", "propertyId", "theme", "verified"]);
  assert.equal(parseWorldHouses({ houses: [{ ...entry, nervixpayConfirmed: true }] })[0].nervixpayConfirmed, true);
  assert.equal(parseWorldHouses({ houses: [{ ...entry, nervixpayConfirmed: "yes" }] })[0].nervixpayConfirmed, false);
  assert.ok(Object.isFrozen(h));
  assert.ok(Object.isFrozen(parseWorldHouses({ houses: [] })));
});

test("parseWorldHouses drops malformed or unverified entries and duplicate property or plot ids", () => {
  const houses = parseWorldHouses({
    houses: [
      entry,
      { ...entry, propertyId: "prop_b", verified: false },
      { ...entry, propertyId: "bad id", plotId: "plot_c" },
      { ...entry, propertyId: "prop_d", plotId: "" },
      { ...entry, propertyId: "prop_e", merchantName: 7 },
      { ...entry, plotId: "plot_dup" },
      { ...entry, propertyId: "prop_f" },
      null,
      "x",
    ],
  });
  assert.deepEqual(houses.map((h) => h.propertyId), ["prop_a"]);
});

test("parseWorldHouses replaces a non-hex accent with the default and trims long names", () => {
  const [h] = parseWorldHouses({ houses: [{ ...entry, accent: "red; background:url(x)", merchantName: "x".repeat(200) }] });
  assert.equal(h.accent, DEFAULT_ACCENT);
  assert.equal(h.merchantName.length, 80);
});

test("parseWorldHouses returns an empty list for a body without a houses array", () => {
  for (const body of [null, undefined, {}, { houses: "x" }, []]) assert.deepEqual(parseWorldHouses(body), []);
});

// M4: construction sites and the /h/:slug deep link.
// A construction site's address is not published before approval (M4 review R5): slug null.
const site = { plotId: "slot-14", propertyId: "prop_site", slug: null, stage: "construction", merchantName: null, verified: false, theme: "merchant_house", accent: "#e8dcc0" };
const open = { ...entry, slug: "merchant-a", stage: "open" };

test("a construction site is never an open house, and an open house never a site", () => {
  const body = { houses: [open, site, { ...site, propertyId: "prop_dup", plotId: "slot-14" }, { ...site, plotId: open.plotId, propertyId: "prop_over" }, { ...site, stage: "demolished", propertyId: "prop_x", plotId: "slot-x" }] };
  assert.deepEqual(parseWorldHouses(body).map((h) => h.propertyId), ["prop_a"]);
  assert.deepEqual(parseConstructionSites(body), [{ plotId: "slot-14", propertyId: "prop_site" }]);
  assert.ok(Object.isFrozen(parseConstructionSites(body)[0]));
  assert.deepEqual(parseConstructionSites(null), []);
  // A verified flag cannot turn a site into a door.
  assert.deepEqual(parseWorldHouses({ houses: [{ ...site, verified: true, merchantName: "Sneaky" }] }), []);
});

test("worldDirectory reads /world/houses once and returns houses and sites", async () => {
  const calls: string[] = [];
  const call = (async (path: string) => { calls.push(path); return { houses: [open, site] }; }) as Call;
  const d = await worldEndpoints(call).worldDirectory();
  assert.deepEqual(calls, ["/world/houses"]);
  assert.deepEqual([d.houses.length, d.sites.length], [1, 1]);
});

test("the deep link parses one house, open (verified) or under construction; anything else is null", async () => {
  assert.deepEqual(parseWorldHouseLink({ house: open }), { plotId: "plot_a", propertyId: "prop_a", slug: "merchant-a", stage: "open" });
  // The server no longer resolves construction slugs; an older server's answer is still understood.
  assert.deepEqual(parseWorldHouseLink({ house: { ...site, slug: "corner-shop" } })?.stage, "construction");
  assert.equal(parseWorldHouseLink({ house: site }), null, "a site without an address is no link");
  for (const bad of [null, {}, { house: { ...open, verified: false } }, { house: { ...open, slug: "Bad Slug" } }, { house: { ...open, stage: "closed" } }, { house: { ...open, propertyId: "x y" } }]) {
    assert.equal(parseWorldHouseLink(bad), null);
  }
  const paths: string[] = [];
  const call = (async (path: string) => { paths.push(path); return { house: open }; }) as Call;
  assert.equal((await worldEndpoints(call).worldHouseBySlug("merchant-a"))?.propertyId, "prop_a");
  assert.deepEqual(paths, ["/world/houses/merchant-a"]);
});
