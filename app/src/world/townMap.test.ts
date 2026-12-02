// Run from app/: node --test src/world/townMap.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bearingTo, headingFromYaw } from "./compass.ts";
import { LANDMARKS, landmarkMarkers, type Footprint } from "./landmarks.ts";
import {
  MAP_PAD, MAP_WIDTH, createOpenStore, fitProjection, headingOf, playerMark, project, projectBox, townMapView, type MapDoorInput, type MapPlaza,
} from "./townMap.ts";

/** The committed slice (app/public/slice), rounded: 76 m of street by 26 m, the fountain at the origin. */
const PLAZA: MapPlaza = {
  bounds: { minX: -42, maxX: 34, minZ: -13, maxZ: 13 },
  fountain: { x: 0, z: 0, radius: 4.1 },
  obstacles: [
    { minX: -46, maxX: -10.3, minZ: -24, maxZ: -8 },
    { minX: -9.75, maxX: -8.52, minZ: 2.72, maxZ: 3.95 },
    { minX: 40, maxX: 44, minZ: 0, maxZ: 2 },
  ],
};
const LAYOUT = { spawn: { x: 19, z: 0.6 }, fountain: PLAZA.fountain, testBuilderDoor: { x: 15, z: 3.7 } };
const OBJECTS: Record<string, Footprint> = {
  cafe_terrace: { minX: -8, maxX: 2.8, minZ: 5.7, maxZ: 9.8 },
  casino_perron_W: { minX: -6.7, maxX: -1.4, minZ: -7.3, maxZ: -4.6 },
  arcade_arches: { minX: -41.5, maxX: -8.9, minZ: 8.1, maxZ: 8.9 },
  street_arch: { minX: -45, maxX: -43, minZ: -8.3, maxZ: 8.8 },
};
const MARKERS = landmarkMarkers(LAYOUT, OBJECTS);
const DOORS: readonly MapDoorInput[] = [
  { id: "slot-12", label: "A runtime name", position: [15, 0, 3.7] },
  { id: "slot-13", label: "Another house", position: [-10.594, 0, 10.4] },
];
const view = (over: Partial<Parameters<typeof townMapView>[0]> = {}) =>
  townMapView({ plaza: PLAZA, landmarks: LANDMARKS, markers: MARKERS, doors: DOORS, destination: null, ...over });
const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

test("the projection fits the bounds to the width, keeps the aspect and leaves the padding clear", () => {
  const p = fitProjection(PLAZA.bounds, 320, 10)!;
  close(p.scale, 300 / 76);
  assert.equal(p.width, 320);
  close(p.height, 26 * p.scale + 20);
  assert.deepEqual(project(p, -42, -13), { x: 10, y: 10 });
  const far = project(p, 34, 13);
  close(far.x, 310);
  close(far.y, p.height - 10);
});

test("north is up and east is right, as on the compass strip", () => {
  const p = fitProjection(PLAZA.bounds, 320, 10)!;
  const here = project(p, 0, 0);
  assert.ok(project(p, 0, -5).y < here.y, "north (-z) is drawn above");
  assert.ok(project(p, 0, 5).y > here.y, "south below");
  assert.ok(project(p, 5, 0).x > here.x, "east (+x) to the right");
  assert.ok(project(p, -5, 0).x < here.x, "west to the left");
  // One scale for both axes: a metre is a metre in every direction.
  close(project(p, 1, 0).x - here.x, project(p, 0, 1).y - here.y);
});

test("bounds with no area, or a width the padding eats, give no projection", () => {
  assert.equal(fitProjection({ minX: 0, maxX: 0, minZ: 0, maxZ: 5 }, 320, 10), null);
  assert.equal(fitProjection({ minX: 0, maxX: 5, minZ: 3, maxZ: 3 }, 320, 10), null);
  assert.equal(fitProjection(PLAZA.bounds, 20, 10), null);
  assert.equal(fitProjection({ minX: 0, maxX: Number.NaN, minZ: 0, maxZ: 5 }, 320, 10), null);
});

test("a box is clipped to the ground, and one wholly outside it is dropped", () => {
  const p = fitProjection(PLAZA.bounds, 320, 10)!;
  const clipped = projectBox(p, PLAZA.obstacles[0])!;
  close(clipped.x, 10);
  close(clipped.y, 10);
  close(clipped.width, (-10.3 + 42) * p.scale);
  close(clipped.height, 5 * p.scale);
  const whole = projectBox(p, PLAZA.obstacles[1])!;
  close(whole.width, 1.23 * p.scale);
  assert.equal(projectBox(p, PLAZA.obstacles[2]), null);
});

test("the heading is the compass strip's: degrees clockwise from north", () => {
  for (const yaw of [0, Math.PI / 2, -Math.PI / 2, Math.PI, 0.3, -2.2, 7]) assert.equal(headingOf(yaw), headingFromYaw(yaw), `yaw ${yaw}`);
  assert.equal(headingOf(Math.PI / 2), 270, "yaw +90° looks west");
  assert.equal(headingOf(-Math.PI / 2), 90);
});

test("the player's mark follows the pose and points where the player looks", () => {
  const p = fitProjection(PLAZA.bounds, MAP_WIDTH, MAP_PAD)!;
  const spawn = playerMark(p, { x: 19, z: 0.6, yaw: Math.PI / 2 });
  assert.equal(spawn.heading, 270);
  assert.equal(spawn.inside, true);
  const west = playerMark(p, { x: 14, z: 0.6, yaw: Math.PI / 2 });
  close(spawn.x - west.x, 5 * p.scale);
  assert.equal(west.y, spawn.y);
  // The wedge turns the way the bearing to a place does: facing the fountain from the spawn is facing west.
  const toFountain = bearingTo({ x: 19, z: 0 }, { x: 0, z: 0 });
  assert.equal(toFountain, 270);
});

test("a pose off the ground is pinned to its edge and marked as outside", () => {
  const p = fitProjection(PLAZA.bounds, 320, 10)!;
  const off = playerMark(p, { x: 80, z: -40, yaw: 0 });
  assert.equal(off.inside, false);
  close(off.x, 310);
  close(off.y, 10);
});

test("the view lists every placed landmark in guide order, numbered, with its one-line hint", () => {
  const v = view()!;
  assert.deepEqual(v.landmarks.map((l) => l.id), LANDMARKS.map((l) => l.id));
  assert.deepEqual(v.landmarks.map((l) => l.number), [1, 2, 3, 4, 5, 6, 7]);
  for (const [i, l] of v.landmarks.entries()) {
    assert.equal(l.name, LANDMARKS[i].name);
    assert.equal(l.hint, LANDMARKS[i].hint);
    assert.ok(l.x >= 0 && l.x <= v.width && l.y >= 0 && l.y <= v.height, `${l.id} is on the map`);
  }
  const at = (id: string) => v.landmarks.find((l) => l.id === id)!;
  assert.ok(at("casino").y < at("fountain").y && at("fountain").y < at("cafe").y, "casino north of the fountain, café south");
  assert.ok(at("street-arch").x < at("arcade").x && at("arcade").x < at("fountain").x && at("fountain").x < at("compass-rose").x, "west to east");
});

test("a landmark off the ground is pinned inside the map; one not measured yet is left out and the rest keep their numbers in order", () => {
  const v = view()!;
  const arch = v.landmarks.find((l) => l.id === "street-arch")!;
  close(arch.x, MAP_PAD);
  const partial = view({ markers: landmarkMarkers(LAYOUT, {}) })!;
  assert.deepEqual(partial.landmarks.map((l) => l.id), ["compass-rose", "fountain", "merchant-house"]);
  assert.deepEqual(partial.landmarks.map((l) => l.number), [1, 2, 3]);
});

test("the quest's destination is marked out, and only it", () => {
  const v = view({ destination: "cafe" })!;
  assert.deepEqual(v.landmarks.filter((l) => l.destination).map((l) => l.id), ["cafe"]);
  assert.equal(v.destination?.name, "The Café");
  assert.equal(view({ destination: null })!.destination, null);
  assert.equal(view({ destination: "nowhere" })!.destination, null);
});

test("doors carry the names they were given, and the fountain and obstacles are drawn to scale", () => {
  const v = view()!;
  assert.deepEqual(v.doors.map((d) => d.label), ["A runtime name", "Another house"]);
  assert.deepEqual(v.doors.map((d) => d.id), ["slot-12", "slot-13"]);
  const p = v.projection;
  close(v.fountain.r, 4.1 * p.scale);
  assert.deepEqual({ x: v.fountain.x, y: v.fountain.y }, project(p, 0, 0));
  assert.equal(v.obstacles.length, 2, "the obstacle outside the ground is not drawn");
  assert.equal(v.width, MAP_WIDTH);
  close(v.ground.width, 76 * p.scale);
});

test("the map is described in words, and there is no view without a plaza", () => {
  const v = view()!;
  assert.equal(v.description, "North is at the top. 7 landmarks are numbered and 2 open doors are marked; your position is the dot with a wedge showing where you face.");
  assert.equal(view({ doors: DOORS.slice(0, 1), markers: landmarkMarkers(LAYOUT, {}) })!.description.startsWith("North is at the top. 3 landmarks are numbered and 1 open door is marked;"), true);
  assert.equal(view({ plaza: null }), null);
  assert.equal(view({ plaza: { ...PLAZA, bounds: { minX: 1, maxX: 1, minZ: 0, maxZ: 1 } } }), null);
});

test("the view and everything in it is frozen, and the inputs are left as they were", () => {
  const before = JSON.stringify([PLAZA, MARKERS, DOORS]);
  const v = view({ destination: "fountain" })!;
  for (const part of [v, v.landmarks, v.landmarks[0], v.doors, v.doors[0], v.obstacles, v.obstacles[0], v.fountain, v.ground, v.projection]) assert.ok(Object.isFrozen(part));
  assert.equal(JSON.stringify([PLAZA, MARKERS, DOORS]), before);
});

test("the open store starts closed, toggles, and tells its subscribers only about real changes", () => {
  const store = createOpenStore();
  assert.equal(store.get(), false);
  let calls = 0;
  const off = store.subscribe(() => { calls += 1; });
  store.set(false);
  assert.equal(calls, 0);
  store.toggle();
  assert.equal(store.get(), true);
  store.set(true);
  assert.equal(calls, 1);
  store.toggle();
  assert.equal(store.get(), false);
  off();
  store.set(true);
  assert.equal(calls, 2);
});

test("the model stays node-testable and names no merchant: types only are imported", () => {
  const src = readFileSync(new URL("./townMap.ts", import.meta.url), "utf8");
  const imports = src.split("\n").filter((line) => /^import\b/.test(line));
  assert.ok(imports.length > 0 && imports.every((line) => /^import type /.test(line)), imports.join("\n"));
  assert.doesNotMatch(src, /OpenPlayers|Test Builder/);
});

// --- The town guide on the map --------------------------------------------------------------------

/** Where the guide stands (scene/plazaWalkers.ts TOWN_GUIDE). */
const GUIDE = { x: 26, z: 1.8 };

test("the guide is on the map where they stand, only while they are in the scene", () => {
  const v = view({ guide: GUIDE })!;
  assert.deepEqual(v.guide, project(v.projection, GUIDE.x, GUIDE.z));
  assert.ok(Object.isFrozen(v.guide));
  assert.equal(view()!.guide, null, "no guide given: none drawn");
  assert.equal(view({ guide: null })!.guide, null);
  // A spot off the ground is pinned to its edge, like a landmark.
  close(view({ guide: { x: 99, z: 1.8 } })!.guide!.x, MAP_WIDTH - MAP_PAD);
  assert.equal(view({ guide: { x: Number.NaN, z: 0 } })!.guide, null, "a spot that is not a place is not drawn");
});

test("the guide changes nothing else on the map, and the description says how they are marked", () => {
  const without = view({ destination: "cafe" })!;
  const seen = view({ destination: "cafe", guide: GUIDE })!;
  assert.deepEqual(seen.landmarks, without.landmarks);
  assert.deepEqual(seen.doors, without.doors);
  assert.deepEqual(seen.destination, without.destination);
  assert.equal(seen.description, `${without.description} The town guide is the square marked G.`);
});

// Walking tours (world/walkingTours.ts): the next stop is marked too, apart from the quest's place.
test("with no tour under way no landmark on the map is a tour stop", () => {
  const v = view({ destination: "cafe" })!;
  assert.equal(v.tourStop, null);
  assert.ok(v.landmarks.every((l) => l.tourStop === false));
});

test("a tour's next stop is marked on the map apart from the quest's place, and one landmark can be both", () => {
  const v = view({ destination: "cafe", tourStop: "arcade" })!;
  assert.deepEqual(v.landmarks.filter((l) => l.tourStop).map((l) => l.id), ["arcade"]);
  assert.deepEqual(v.landmarks.filter((l) => l.destination).map((l) => l.id), ["cafe"], "the quest keeps its own mark");
  assert.equal(v.tourStop?.name, "The Merchants' Arcade");
  assert.equal(v.destination?.name, "The Café");
  const both = view({ destination: "cafe", tourStop: "cafe" })!;
  assert.equal(both.tourStop, both.destination);
  assert.equal(view({ tourStop: "the-moon" })!.tourStop, null);
  assert.equal(view({ tourStop: "cafe", markers: landmarkMarkers(LAYOUT, {}) })!.tourStop, null, "not on the map until it is measured");
});
