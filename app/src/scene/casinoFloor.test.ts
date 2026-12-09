import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CASINO_FLOOR, parseCasinoFloor, reelSpeed } from "./casinoFloor.ts";
import { SEAT_SPEC } from "../world/seats.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const contract = JSON.parse(readFileSync(join(root, "shared/contracts/venues/casino_floor.json"), "utf8"));
const salon = JSON.parse(readFileSync(join(root, "app/public/slice/manifest.json"), "utf8")).runtime_layout.salon;

test("the client floor matches the contract", () => {
  const parsed = parseCasinoFloor(contract);
  assert.deepEqual(parsed.slots, CASINO_FLOOR.slots);
  assert.deepEqual(parsed.organiser, CASINO_FLOOR.organiser);
  assert.deepEqual(parsed.obstacles, CASINO_FLOOR.obstacles);
  assert.equal(parsed.slots.length, 5);
});

test("floor obstacles sit inside the salon and off the poker seats and the aisle", () => {
  const { minX, maxX, minZ, maxZ } = salon.bounds;
  for (const box of CASINO_FLOOR.obstacles) {
    assert.ok(box.minX >= minX && box.maxX <= maxX && box.minZ >= minZ && box.maxZ <= maxZ);
  }
  const blocked = (x: number, z: number) => CASINO_FLOOR.obstacles.some((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ);
  for (const seat of SEAT_SPEC.seats) assert.equal(blocked(seat.x, seat.z), false, seat.id);
  for (const spot of [salon.spawn, salon.exit, { x: -2.25, z: 1.75 }, CASINO_FLOOR.dealer, CASINO_FLOOR.host]) {
    assert.equal(blocked(spot.x, spot.z), false, `${spot.x},${spot.z}`);
  }
});

test("reel speeds differ across a cabinet", () => {
  assert.notEqual(reelSpeed(0), reelSpeed(1));
  assert.ok(reelSpeed(2) > 0);
});
