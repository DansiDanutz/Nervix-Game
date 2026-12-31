import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildShowcaseRows, compassBearing, showcaseCta } from "./districtShowcaseModel.ts";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");

const SAMPLE_DOORS = [
  { id: "slot-14", label: "Sunset Roasters", position: [27.7, 0, -3.1] as const },
  { id: "slot-12", label: "Copper & Loom", position: [15.0, 0, 3.7] as const },
  { id: "slot-15", label: "Arcade Books", position: [-14.8, 0, 10.4] as const },
];

test("compassBearing maps runtime (+x east, -z north) vectors to 8-point bearings", () => {
  assert.equal(compassBearing(0, -10), "N");
  assert.equal(compassBearing(10, 0), "E");
  assert.equal(compassBearing(0, 10), "S");
  assert.equal(compassBearing(-10, 0), "W");
});

test("buildShowcaseRows sorts nearest-first and filters by query", () => {
  const all = buildShowcaseRows(SAMPLE_DOORS, { x: 19, z: 0.6 });
  assert.deepEqual(
    all.map((r) => r.name),
    ["Copper & Loom", "Sunset Roasters", "Arcade Books"],
  );
  assert.equal(all[0].distanceM, 5);
  const filtered = buildShowcaseRows(SAMPLE_DOORS, { x: 19, z: 0.6 }, "roast");
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, "slot-14");
});

test("showcaseCta routes guests to account sign-in and signed-in members to the Deed wizard", () => {
  assert.equal(showcaseCta(false).targetPanel, "account");
  assert.equal(showcaseCta(true).targetPanel, "deed");
});

test("districtShowcasePanel is registered cleanly in sidePanels", () => {
  const side = read("features", "sidePanels.tsx");
  assert.match(side, /import \{ districtShowcasePanel \} from "\.\/districtShowcasePanel";/);
  assert.match(side, /register\([^)]*districtShowcasePanel\)/);
});

test("the call to action promises no payments while they are off", () => {
  for (const signedIn of [true, false]) {
    assert.match(showcaseCta(signedIn).hint, /Payments are not open yet\.$/);
    assert.doesNotMatch(showcaseCta(signedIn).hint, /accept payments|earn/i);
  }
});
