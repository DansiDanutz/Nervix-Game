import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PLAZA_WALKERS, TOWN_GUIDE, clearWalkers } from "../scene/plazaWalkers.ts";
import { parseSliceManifest } from "../scene/slice.ts";
import { landmarkMarkers, LANDMARKS } from "../world/landmarks.ts";
import { CASINO_EAST_PORTAL_DOOR } from "../player/groundHeight.ts";
import { MARKET_ROOM } from "../world/marketRoom.ts";
import { placeWalker, raisedFloor, squareManifest, squareRequested, type SquareFacts } from "./squareFacts.ts";

const readJson = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const facts = readJson("../../../assets/models/nervix_square.json") as SquareFacts;
const live = readJson("../../public/slice/manifest.json");
const before = parseSliceManifest(live, "live");
const layout = parseSliceManifest(squareManifest(live, facts), "square", live.district);
const plaza = layout.plaza!;
const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;

test("only ?view=square asks for it", () => {
  assert.ok(squareRequested("?view=square"));
  assert.ok(!squareRequested("?view=corner"));
  assert.ok(!squareRequested(""));
});

test("the game's own parser accepts the square and the live manifest is not touched", () => {
  const copy = structuredClone(live);
  squareManifest(live, facts);
  assert.deepEqual(live, copy);
  assert.equal(layout.plots?.length, facts.plots.length);
});

test("the casino's doors and rooms stay where they are", () => {
  assert.deepEqual(layout.facadeDoor, before.facadeDoor);
  assert.deepEqual(layout.salon, before.salon);
});

test("the proposed contract lists exactly the square's plots and keeps every id of version 1", () => {
  const v1 = readJson("../../../shared/contracts/house-plots.json");
  const v2 = readJson("../../../shared/contracts/house-plots.v2.json");
  const ids = (c: { plots: { id: string }[] }) => c.plots.map((p) => p.id);
  assert.deepEqual(ids(v2).sort(), facts.plots.map((p) => p.id).sort());
  assert.deepEqual(ids(v1).filter((id) => !ids(v2).includes(id)), []);
  assert.deepEqual(v2.salon_plots, v1.salon_plots);
  assert.equal(v2.reserved["slot-14"], "tests");
  assert.equal(v2.version, v1.version + 1);
});

test("both casino doors stand at the top of round steps", () => {
  const height = (x: number, z: number) => raisedFloor(facts.floors, x, z);
  assert.equal(height(0, -5.2), 0);
  assert.equal(height(0, -6.0), 0.15);
  assert.equal(height(plaza.spawn.x, plaza.spawn.z), 0);
  assert.equal(height(before.facadeDoor.x, before.facadeDoor.z), 0.6);
  assert.equal(height(CASINO_EAST_PORTAL_DOOR.x, CASINO_EAST_PORTAL_DOOR.z), CASINO_EAST_PORTAL_DOOR.y);
});

test("all three seals have a place on the square, clear of walls", () => {
  const perron = { minX: -6.65, maxX: -1.4, minZ: -7.3, maxZ: -4.6 };
  const markers = landmarkMarkers(plaza, { ...facts.seals, casino_perron_W: perron });
  const seals = markers.filter((m) => m.seal);
  assert.equal(seals.length, LANDMARKS.filter((l) => l.seal).length);
  for (const m of seals) assert.ok(inside(plaza.bounds, m.position[0], m.position[2]), m.id);
});

test("every walker and the town guide keeps a clear path", () => {
  const cast = [...PLAZA_WALKERS, TOWN_GUIDE].map(placeWalker);
  const clear = clearWalkers(cast, plaza.obstacles, plaza.bounds).map((w) => w.id);
  assert.deepEqual(clear, cast.map((w) => w.id));
});

test("the Market Corner's seats can still be reached", () => {
  for (const seat of MARKET_ROOM.seats) assert.ok(inside(plaza.bounds, seat.x, seat.z), seat.id);
});

test("the cafe floor is raised and the paving is not", () => {
  const [cafe] = facts.floors;
  assert.equal(raisedFloor(facts.floors, cafe.x, cafe.z), cafe.y);
  assert.equal(raisedFloor(facts.floors, plaza.spawn.x, plaza.spawn.z), 0);
});
