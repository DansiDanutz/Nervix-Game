// Run: node --test app/src/world/bakedRooms.test.ts (Node type stripping; no browser)
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { atHouseExit, BAKED_ROOMS, bakedRoomFor } from "./bakedRooms.ts";

const DIR = new URL("../../public/kits/rooms/", import.meta.url);
const RADIUS = 0.35;
const SPAWN = { x: 0, z: 3.2 };
const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number, grow = 0) =>
  x > b.minX - grow && x < b.maxX + grow && z > b.minZ - grow && z < b.maxZ + grow;

test("only our own houses get their own room; every other merchant keeps the shared one", () => {
  assert.equal(bakedRoomFor("prop_fakereal")?.id, "library");
  for (const id of ["prop_openplayers", "prop_test", "constructor", "", null, undefined]) assert.equal(bakedRoomFor(id), null);
});

for (const room of BAKED_ROOMS) {
  test(`${room.id}: its files are shipped and stay light enough for a phone`, () => {
    const files = [room.glb, room.light, room.reflection].map((f) => new URL(f, DIR));
    files.forEach((f) => assert.ok(existsSync(f), String(f)));
    const total = files.reduce((sum, f) => sum + statSync(f).size, 0);
    assert.ok(total <= 3 * 1024 * 1024, `${total} bytes`);
  });

  test(`${room.id}: every lit surface carries the light picture's coordinates`, () => {
    const glb = readFileSync(new URL(room.glb, DIR));
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8"));
    const own = new Set(["room_brass", "room_glow", "room_lens", "room_view"]);
    const lit = json.meshes.flatMap((m: { primitives: { material: number; attributes: object }[] }) => m.primitives)
      .filter((p: { material: number }) => !own.has(json.materials[p.material].name));
    assert.ok(lit.length > 10);
    for (const p of lit) assert.ok("TEXCOORD_1" in p.attributes, json.materials[p.material].name);
  });

  test(`${room.id}: people arrive clear of the furniture, and the assistant and products stand where they should`, () => {
    assert.ok(inside(room.bounds, SPAWN.x, SPAWN.z));
    for (const o of room.obstacles) assert.ok(!inside(o, SPAWN.x, SPAWN.z, RADIUS));
    const [x, , z] = room.template.npcStation.position;
    for (const o of room.obstacles) assert.ok(!inside(o, x, z), "the assistant stands free");
    for (const s of room.template.displaySlots) assert.ok(room.obstacles.some((o) => inside(o, s.position[0], s.position[2], 0.01)), `${s.node} is on furniture`);
  });
}

test("the library is left by its front door only; the shared room keeps both exits", () => {
  assert.equal(atHouseExit("prop_fakereal", 0, 3.4), true);
  assert.equal(atHouseExit("prop_fakereal", 0, -3.6), false);
  assert.equal(atHouseExit("prop_test", 0, 3.4), true);
  assert.equal(atHouseExit("prop_test", 0, -3.6), true);
});
