import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CLOSED_OPENINGS, SALON_INNER_DOOR } from "./closedOpenings.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const manifest = JSON.parse(readFileSync(join(root, "app/public/slice/manifest.json"), "utf8"));
const plots = manifest.runtime_layout.plots as { id: string; door: number[] }[];
const facade = manifest.runtime_layout.facade_door as { x: number; z: number };

const REAL = [
  ...plots.map((p) => ({ id: p.id, x: p.door[0], z: p.door[2] })),
  { id: "casino-main", x: facade.x, z: facade.z },
  { id: "casino-east", x: 9.568, z: -8.368 },
];

test("decorative openings are shut, and no real door is among them", () => {
  assert.ok(CLOSED_OPENINGS.length >= 8);
  assert.ok(CLOSED_OPENINGS.some((o) => o.id.startsWith("cafe_arch_")));
  assert.ok(CLOSED_OPENINGS.some((o) => o.id.startsWith("arcade_bay_")));
  for (const opening of CLOSED_OPENINGS) {
    for (const door of REAL) {
      const d = Math.hypot(opening.x - door.x, opening.z - door.z);
      assert.ok(d > 1.2, `${opening.id} sits on ${door.id} (${d.toFixed(2)} m)`);
    }
  }
});

test("the salon inner doorway is a known closed opening, not a plot door", () => {
  assert.ok(Math.abs(SALON_INNER_DOOR.x - 4.4) < 0.01);
  for (const door of REAL) {
    assert.ok(Math.hypot(SALON_INNER_DOOR.x - door.x, SALON_INNER_DOOR.z - door.z) > 2);
  }
});
