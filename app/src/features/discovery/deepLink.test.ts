import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEEP_LINK_NOTICES, deepLinkOutcome, slugFromPath } from "./deepLink.ts";

test("slugFromPath reads /h/<slug> and nothing else", () => {
  assert.equal(slugFromPath("/h/shop-a"), "shop-a");
  assert.equal(slugFromPath("/h/shop-a/"), "shop-a");
  for (const p of ["/", "/h/", "/h/A-shop", "/h/-bad", "/h/a", "/h/shop/extra", "/x/shop-a", "/h/shop%20a"]) assert.equal(slugFromPath(p), null, p);
});

test("an open shop leads to its plaza door; a construction site and an unknown address show a notice", () => {
  const doors = [{ propertyId: "prop_a", id: "slot-14" }];
  assert.deepEqual(deepLinkOutcome({ propertyId: "prop_a", stage: "open" }, doors), { kind: "enter", door: doors[0] });
  assert.deepEqual(deepLinkOutcome({ propertyId: "prop_a", stage: "construction" }, doors), { kind: "soon" });
  assert.deepEqual(deepLinkOutcome({ propertyId: "prop_x", stage: "open" }, doors), { kind: "missing" });
  assert.deepEqual(deepLinkOutcome(null, doors), { kind: "missing" });
  assert.match(DEEP_LINK_NOTICES.soon, /Coming soon/);
});

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
test("App follows the deep link once, through go(), and shows its notice", () => {
  const app = readFileSync(join(SRC, "App.tsx"), "utf8");
  assert.match(app, /useDeepLink\(/);
  const hook = readFileSync(join(SRC, "features", "discovery", "useDeepLink.ts"), "utf8");
  assert.match(hook, /slugFromPath\(window\.location\.pathname\)/);
  assert.match(hook, /worldHouseBySlug/);
  assert.match(hook, /kind: "house", door: outcome\.door, from: "plaza"/);
  assert.match(hook, /done\.current/, "the link is followed once per page load");
});
