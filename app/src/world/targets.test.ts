import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CASINO_EAST_LANDING, CASINO_EAST_PORTAL_DOOR, nearCasinoEntrance } from "../player/groundHeight.ts";

const FACADE_DOOR = { x: 0, z: -9.7 };

test("both the main casino front door and the canted east red-carpet portal trigger venue entry", () => {
  // Standing in the main front doorway reveal and top landing
  assert.equal(nearCasinoEntrance(FACADE_DOOR, 0, -8.8), true);
  assert.equal(nearCasinoEntrance(FACADE_DOOR, 0, -7.2), true);

  // Standing on the east canted portal top landing and halfway up its 5 red-carpet steps
  assert.equal(nearCasinoEntrance(FACADE_DOOR, CASINO_EAST_LANDING.x, CASINO_EAST_LANDING.z), true);
  const midX = CASINO_EAST_PORTAL_DOOR.x + 1.8 * Math.SQRT1_2;
  const midZ = CASINO_EAST_PORTAL_DOOR.z + 1.8 * Math.SQRT1_2;
  assert.equal(nearCasinoEntrance(FACADE_DOOR, midX, midZ), true);
});

test("neither casino entrance triggers from spawn, the fountain edge, or the east street", () => {
  assert.equal(nearCasinoEntrance(FACADE_DOOR, 21.98, -0.7), false);
  assert.equal(nearCasinoEntrance(FACADE_DOOR, 0, -5.5), false);
  assert.equal(nearCasinoEntrance(FACADE_DOOR, 13.5, -4.5), false);
});

test("targets.ts delegates plaza venue proximity to nearCasinoEntrance and OpenPokerScene wires both doors", () => {
  const targetsSrc = readFileSync(new URL("./targets.ts", import.meta.url), "utf8");
  assert.match(targetsSrc, /nearCasinoEntrance\(layout\.facadeDoor,\s*x,\s*z\)/);
  const sceneSrc = readFileSync(new URL("../scene/OpenPokerScene.tsx", import.meta.url), "utf8");
  assert.match(sceneSrc, /userData-door="openpoker"/);
  assert.match(sceneSrc, /userData-door="openpoker-east"/);
  assert.match(sceneSrc, /data-testid="label-openpoker-east"/);
});
