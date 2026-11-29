import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COMING_SOON, SCAFFOLD, constructionSiteName, createSiteStore, scaffoldLayout, sitesOnPlots } from "./constructionSites.ts";

const plot = (id: string) => ({ id, door: { x: 1, z: 2, yaw: 0 }, sizeClass: "small" });

test("each site pairs with its manifest plot; a site with no plot in this layout is skipped", () => {
  const plots = [plot("slot-14"), plot("slot-15")];
  const pairs = sitesOnPlots([{ plotId: "slot-14", propertyId: "prop_a" }, { plotId: "slot-99", propertyId: "prop_b" }], plots);
  assert.deepEqual(pairs.map((p) => [p.site.propertyId, p.plot.id]), [["prop_a", "slot-14"]]);
  assert.ok(Object.isFrozen(pairs) && Object.isFrozen(pairs[0]));
});

test("the scaffold stands in front of the facade, inside the plot width, with the sign further out", () => {
  const l = scaffoldLayout();
  assert.equal(l.poles.length, 6);
  for (const p of l.poles) {
    assert.ok(Math.abs(p.position[0]) <= SCAFFOLD.width / 2 + 1e-9);
    assert.ok(p.position[2] >= SCAFFOLD.offset, "never inside the facade");
    assert.equal(p.size[1], SCAFFOLD.height);
  }
  const frontZ = SCAFFOLD.offset + SCAFFOLD.depth;
  assert.ok(l.sign.board.position[2] > frontZ + 2, "the sign stands in the street, readable from the plaza");
  assert.equal(l.sign.posts.length, 2);
  assert.ok(l.planks.every((p) => p.position[1] > 0 && p.position[1] < SCAFFOLD.height + 1));
  assert.deepEqual(scaffoldLayout(), l, "deterministic");
  assert.ok(Object.isFrozen(l.poles[0].position));
});

test("the sign never shows a merchant's name, and site nodes are named by plot", () => {
  assert.deepEqual(COMING_SOON, { title: "Coming soon", subtitle: "A new shop is being built here" });
  assert.equal(constructionSiteName("slot-14"), "construction_site_slot-14");
});

test("the site store notifies subscribers with a frozen copy and stops after unsubscribe", () => {
  const store = createSiteStore();
  let calls = 0;
  const off = store.subscribe(() => { calls += 1; });
  const next = [{ plotId: "slot-14", propertyId: "prop_a" }];
  store.set(next);
  assert.deepEqual(store.get(), next);
  assert.ok(Object.isFrozen(store.get()));
  off();
  store.set([]);
  assert.equal(calls, 1);
});

// Source-level guards (.tsx cannot run under node --test).
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");

test("the house layer draws construction sites through the new component, and the directory feeds the store", () => {
  const houses = read("world3d", "MerchantHouse.tsx");
  assert.match(houses, /<ConstructionSites plots=\{plots\} \/>/);
  const site = read("world3d", "ConstructionSite.tsx");
  assert.match(site, /useSyncExternalStore\(constructionSiteStore\.subscribe, constructionSiteStore\.get/);
  assert.match(site, /sitesOnPlots\(sites, plots\)/);
  assert.match(site, /__nervixConstruction/);
  assert.match(site, /if \(!import\.meta\.env\.DEV\) return/);
  assert.match(read("world", "useWorldDirectory.ts"), /constructionSiteStore\.set\(/);
});
