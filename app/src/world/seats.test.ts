import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SEAT_SOURCE,
  SEAT_SPEC,
  casinoExit,
  nearestFreeSeat,
  occupiedSeats,
  parseSeatSpec,
  seatYawFacing,
} from "./seats.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const CONTRACT = JSON.parse(read("../../../shared/contracts/venues/openpoker_seats.json"));
const MANIFEST = JSON.parse(read("../../public/slice/manifest.json")).runtime_layout;

type Box = { minX: number; maxX: number; minZ: number; maxZ: number };
const inside = (b: Box, x: number, z: number, pad = 0) =>
  x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad;
const pyNum = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const forward = (yaw: number) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });

test("the TypeScript seat source matches the shared contract", () => {
  assert.deepEqual(SEAT_SOURCE, CONTRACT);
});

test("table centres, angles and chair radius match the Blender reception script", () => {
  const py = read("../../../blender/scripts/openpoker_reception.py");
  assert.match(py, new RegExp(`CHAIR_R = ${SEAT_SOURCE.chair_radius}\\b`));
  for (const t of SEAT_SOURCE.tables) {
    const [cx, cz] = t.center;
    const blender = `(${pyNum(cx)}, ${pyNum(-cz)}, (${t.seat_angles_deg.join(", ")}))`;
    assert.ok(py.includes(blender), `HALL_TABLES has ${blender}`);
  }
});

test("there are eleven frozen seats with unique ids", () => {
  assert.equal(SEAT_SPEC.seats.length, 11);
  assert.equal(new Set(SEAT_SPEC.seats.map((s) => s.id)).size, 11);
  assert.ok(Object.isFrozen(SEAT_SPEC) && Object.isFrozen(SEAT_SPEC.seats) && Object.isFrozen(SEAT_SPEC.seats[0]));
  assert.equal(SEAT_SPEC.reach, 1.3);
});

test("seat t2_s270 sits in front of table 2 facing -z", () => {
  const s = SEAT_SPEC.seats.find((x) => x.id === "t2_s270");
  assert.ok(s);
  assert.equal(s.tableId, "hall_table_2");
  assert.ok(Math.abs(s.x - -4) < 1e-9 && Math.abs(s.z - 1.95) < 1e-9);
  assert.ok(Math.abs(s.yaw) < 1e-9);
});

test("every seat faces its table centre", () => {
  for (const s of SEAT_SPEC.seats) {
    const t = SEAT_SOURCE.tables.find((x) => x.id === s.tableId)!;
    const dx = t.center[0] - s.x;
    const dz = t.center[1] - s.z;
    const len = Math.hypot(dx, dz);
    const f = forward(s.yaw);
    assert.ok(Math.abs(f.x - dx / len) < 1e-9 && Math.abs(f.z - dz / len) < 1e-9, s.id);
  }
});

test("seatYawFacing turns a seat at angle a toward the table", () => {
  assert.ok(Math.abs(seatYawFacing(270)) < 1e-9);
  const f = forward(seatYawFacing(90));
  assert.ok(Math.abs(f.x) < 1e-9 && Math.abs(f.z - 1) < 1e-9);
});

test("every seat sits on a chair collision box from the salon export", () => {
  for (const s of SEAT_SPEC.seats) {
    assert.ok(MANIFEST.salon.obstacles.some((b: Box) => inside(b, s.x, s.z)), s.id);
  }
});

test("the casino exit is a clear plaza street point outside the facade door reach", () => {
  const exit = casinoExit();
  assert.deepEqual(exit, { x: 0, z: -6.6, yaw: 3.141593 });
  assert.ok(Object.isFrozen(exit));
  const door = MANIFEST.facade_door;
  assert.ok(Math.hypot(exit.x - door.x, exit.z - door.z) > 3.0);
  const b = MANIFEST.plaza.bounds;
  assert.ok(inside(b, exit.x, exit.z, -0.5));
  assert.ok(!MANIFEST.plaza.obstacles.some((o: Box) => inside(o, exit.x, exit.z, 0.35)));
  const f = forward(exit.yaw);
  assert.ok(f.z > 0.99, "faces away from the door, onto the street");
});

test("nearestFreeSeat picks the closest seat within reach", () => {
  const s = nearestFreeSeat(SEAT_SPEC, -4.8, 2.5, new Set());
  assert.equal(s?.id, "t2_s270");
});

test("nearestFreeSeat skips occupied seats and returns null out of reach", () => {
  const next = nearestFreeSeat(SEAT_SPEC, -4.8, 2.5, new Set(["t2_s270"]));
  assert.equal(next?.id, "t1_s150");
  assert.equal(nearestFreeSeat(SEAT_SPEC, 0, 6, new Set()), null);
});

test("occupiedSeats marks seats with another player within 0.4 m", () => {
  const occupied = occupiedSeats(SEAT_SPEC, [{ x: -4.1, z: 2.0 }, { x: 0, z: 0 }]);
  assert.deepEqual([...occupied], ["t2_s270"]);
  assert.equal(occupiedSeats(SEAT_SPEC, []).size, 0);
});

test("parseSeatSpec rejects malformed contracts", () => {
  assert.throws(() => parseSeatSpec(null));
  assert.throws(() => parseSeatSpec({ ...CONTRACT, version: 2 }));
  assert.throws(() => parseSeatSpec({ ...CONTRACT, tables: [] }));
  assert.throws(() => parseSeatSpec({ ...CONTRACT, seat_reach: -1 }));
  assert.throws(() => parseSeatSpec({ ...CONTRACT, tables: [{ id: "x", center: [0], seat_angles_deg: [0] }] }));
  assert.throws(() => parseSeatSpec({ ...CONTRACT, casino_exit: { runtime: { x: "a", z: 0 } } }));
});
