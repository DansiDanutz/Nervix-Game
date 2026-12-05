// Run from app/: node --test src/scene/salonDressing.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CEILING,
  COFFERS,
  HALL,
  TABLE_LAMP,
  VISTA,
  VISTA_OPENINGS,
  cofferRibs,
  skyline,
  tableLamps,
  vistaWindow,
} from "./salonDressing.ts";
import { SEAT_SOURCE } from "../world/seats.ts";

const manifest = JSON.parse(readFileSync(new URL("../../public/slice/manifest.json", import.meta.url), "utf8"));
const chandeliers: { x: number; z: number }[] = manifest.runtime_layout.salon.chandeliers;
const tables = SEAT_SOURCE.tables.map((t) => ({ id: t.id, x: t.center[0], z: t.center[1] }));

test("coffer ribs frame the hall and run between walls", () => {
  const ribs = cofferRibs();
  const xs = ribs.filter((r) => r.axis === "z").map((r) => r.at);
  const zs = ribs.filter((r) => r.axis === "x").map((r) => r.at);
  assert.ok(xs.includes(HALL.minX) && xs.includes(HALL.maxX), "border ribs on the side walls");
  assert.ok(zs.includes(HALL.minZ) && zs.includes(HALL.maxZ), "border ribs on the back and front walls");
  for (const x of xs) assert.ok(x >= HALL.minX && x <= HALL.maxX);
  for (const z of zs) assert.ok(z >= HALL.minZ && z <= HALL.maxZ);
  assert.ok(ribs.length >= 12, `expected a real grid, got ${ribs.length} ribs`);
});

test("every chandelier hangs in the middle of a coffer, never on a rib", () => {
  const ribs = cofferRibs();
  const clearance = COFFERS.roseRadius + COFFERS.ribWidth / 2;
  for (const c of chandeliers) {
    for (const r of ribs) {
      const gap = Math.abs((r.axis === "z" ? c.x : c.z) - r.at);
      assert.ok(gap >= clearance, `chandelier (${c.x}, ${c.z}) is ${gap.toFixed(2)} m from rib ${r.axis}=${r.at}`);
    }
  }
});

test("one lamp hangs over each poker table, clear of standing heads, its light kept on the felt", () => {
  const lamps = tableLamps(tables);
  assert.equal(lamps.length, tables.length);
  for (const [i, lamp] of lamps.entries()) {
    assert.equal(lamp.x, tables[i].x);
    assert.equal(lamp.z, tables[i].z);
    assert.ok(lamp.shadeBottomY >= TABLE_LAMP.headClearance, "shade bottom above a standing player");
    assert.ok(lamp.shadeBottomY + TABLE_LAMP.shadeHeight < CEILING.y, "shade below the ceiling");
  }
  // A pool wider than the felt would float in the air past the table edge.
  assert.ok(TABLE_LAMP.feltPoolRadius <= TABLE_LAMP.feltRadius);
  assert.ok(TABLE_LAMP.feltPoolY > TABLE_LAMP.feltTopY);
});

test("the painted view covers each opening and each opening shows a different stretch of it", () => {
  assert.equal(VISTA_OPENINGS.filter((o) => o.facing === "east").length, 3, "three west windows");
  assert.equal(VISTA_OPENINGS.filter((o) => o.facing === "south").length, 3, "three gallery arches");
  assert.equal(VISTA_OPENINGS.filter((o) => o.facing === "north").length, 3, "three loggias over the entrance");
  const offsets = new Set<string>();
  for (const o of VISTA_OPENINGS) {
    const w = vistaWindow(o);
    assert.ok(w.repeatU > 0 && w.repeatU < 1 && w.repeatV > 0 && w.repeatV < 1);
    assert.ok(w.offsetV >= 0 && w.offsetV + w.repeatV <= 1, `${o.id} stays inside the painted height`);
    offsets.add(w.offsetU.toFixed(3));
  }
  assert.equal(offsets.size, VISTA_OPENINGS.length);
});

test("the horizon sits at one world height in every window, so the skyline lines up across them", () => {
  for (const o of VISTA_OPENINGS.filter((v) => v.facing === "east")) {
    const w = vistaWindow(o);
    const horizonInWindow = (VISTA.horizonY / VISTA.tallMetres - w.offsetV) / w.repeatV;
    const expected = (VISTA.horizonY - (o.y - o.height / 2)) / o.height;
    assert.ok(Math.abs(horizonInWindow - expected) < 1e-9);
    assert.ok(horizonInWindow > 0 && horizonInWindow < 0.5, "the horizon is low in the window: mostly sky");
  }
});

test("no two openings show the same stretch of the city", () => {
  const spans = VISTA_OPENINGS.map((o) => {
    const w = vistaWindow(o);
    return { id: o.id, from: w.offsetU * VISTA.wideMetres, to: (w.offsetU + w.repeatU) * VISTA.wideMetres };
  });
  for (const a of spans) {
    for (const b of spans) {
      if (a === b) continue;
      const overlap = Math.min(a.to, b.to) - Math.max(a.from, b.from);
      assert.ok(overlap <= 0, `${a.id} and ${b.id} share ${overlap.toFixed(2)} m of the view`);
    }
  }
});

test("the panorama fits a common GPU texture limit", () => {
  assert.ok(VISTA.wideMetres * VISTA.pixelsPerMetre <= 4096);
  assert.ok(VISTA.tallMetres * VISTA.pixelsPerMetre <= 4096);
});

test("the upstairs openings look out from the gallery: their horizon sits low in the opening, not below it", () => {
  for (const o of VISTA_OPENINGS.filter((v) => v.facing !== "east")) {
    const w = vistaWindow(o);
    const horizonInArch = (VISTA.horizonY / VISTA.tallMetres - w.offsetV) / w.repeatV;
    assert.ok(horizonInArch > 0.1 && horizonInArch < 0.4, `${o.id}: horizon at ${horizonInArch.toFixed(2)} of the arch`);
  }
});

test("the skyline is fixed (same every visit), spans the view and stays a distant band", () => {
  const a = skyline();
  assert.deepEqual(a, skyline());
  assert.ok(a.length > 20);
  for (const s of a) {
    assert.ok(s.x >= 0 && s.x + s.width <= VISTA.wideMetres, `${s.kind} at ${s.x} inside the panorama`);
    assert.ok(s.height > 0 && s.height <= VISTA.skylineMaxHeight);
  }
  for (const kind of ["roof", "dome", "cypress", "tower"]) assert.ok(a.some((s) => s.kind === kind), `has a ${kind}`);
});
