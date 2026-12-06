// Where the Market Corner stands (world/marketRoom.ts, from shared/contracts/market-room.json),
// checked against the exported square and the game's own values: out of the first untouched frame
// (AGENTS.md), in nobody's way, and the screen in view from every seat. The contract's own test
// (shared/contracts/districts/market-room.test.mjs) checks the same spot against mirrored numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MARKET_ROOM, MARKET_ROOM_SOURCE, bearingInFrame, nearestFreeMarketSeat, screenInReach, seatedLookYaw, type FrameAt } from "./marketRoom.ts";
import { PLAZA_WALKERS, TOWN_GUIDE, pathLength, samplePath } from "../scene/plazaWalkers.ts";
import { VIEW, frameAtBoom, thirdPersonFrame, type Vec3 } from "../player/cameraRig.ts";
import { GUIDE_EXIT_M } from "./townGuide.ts";
import { TRIGGER_DISTANCE_M } from "./townsfolkLines.ts";
import { DISTRICTS } from "../scene/districts.ts";

type Box = { minX: number; maxX: number; minZ: number; maxZ: number };
type Spot = { x: number; z: number };
const manifest = JSON.parse(readFileSync(new URL("../../public/slice/manifest.json", import.meta.url), "utf8")) as {
  district: string;
  runtime_layout: {
    facade_door: Spot;
    plots: { id: string; door: [number, number, number] }[];
    plaza: { spawn: Spot & { yaw: number }; fountain: Spot; bounds: Box; obstacles: Box[]; test_builder_door: Spot };
  };
};
const layout = manifest.runtime_layout;
const plaza = layout.plaza;
const { screen, seats } = MARKET_ROOM;
const [GX, GZ] = TOWN_GUIDE.path[0];
const GUIDE: Spot = { x: GX, z: GZ };
const distance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** The canvas camera's vertical field of view (SceneView.tsx). */
const FOV_DEG = 55;
/** The judged first frame (first-frame-quality.spec.ts), a phone held upright, and an ultrawide monitor. */
const ASPECTS = [1672 / 941, 390 / 844, 32 / 9];
/** The two phone sizes the corner's panel is checked at (e2e/market-corner.spec.ts), held upright. */
const PHONES = [390 / 844, 320 / 568];
/** PlayerController.tsx PLAYER_RADIUS and INTERACT_DISTANCE; targets.ts PLAZA_DOOR_REACH. */
const PLAYER_RADIUS_M = 0.35;
const PLAZA_DOOR_REACH_M = 2.8;
/** A seated player as a column: a body's width around the seat, up to a speech bubble. */
const BODY_RADIUS_M = 0.5;
const COLUMN_TOP_M = 2.6;
const STOOL_RADIUS_M = 0.2;

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const unit = (a: Vec3): Vec3 => {
  const length = Math.hypot(a.x, a.y, a.z);
  return { x: a.x / length, y: a.y / length, z: a.z / length };
};

function inCamera(camera: Vec3, target: Vec3, point: Vec3) {
  const forward = unit(sub(target, camera));
  const right = unit(cross(forward, { x: 0, y: 1, z: 0 }));
  const up = cross(right, forward);
  const rel = sub(point, camera);
  return { ahead: dot(rel, forward), right: dot(rel, right), up: dot(rel, up) };
}

function sees(camera: Vec3, target: Vec3, point: Vec3, aspect: number): boolean {
  const p = inCamera(camera, target, point);
  if (p.ahead <= 0) return false;
  const halfHeight = Math.tan((FOV_DEG * Math.PI) / 360) * p.ahead;
  return Math.abs(p.up) <= halfHeight && Math.abs(p.right) <= halfHeight * aspect;
}

/** The screen's face: its four corners and centre, in runtime metres. */
function screenFace(): Vec3[] {
  const along = { x: Math.cos(screen.yaw), z: -Math.sin(screen.yaw) };
  const at = (u: number, v: number): Vec3 => ({ x: screen.x + along.x * u * (screen.width / 2), y: screen.y + v * (screen.height / 2), z: screen.z + along.z * u * (screen.width / 2) });
  return [at(0, 0), at(-1, -1), at(1, -1), at(-1, 1), at(1, 1)];
}

/** Everything the corner draws or seats, sampled: the face, the posts down to the ground, and a column at each seat. */
function cornerPoints(): Vec3[] {
  const face = screenFace();
  const posts = face.slice(1, 3).flatMap((p) => [0, 0.5, 1].map((y) => ({ ...p, y })));
  const around = [[0, 0], ...Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4) * BODY_RADIUS_M, Math.sin((i * Math.PI) / 4) * BODY_RADIUS_M])];
  const columns = seats.flatMap((s) => around.flatMap(([dx, dz]) => [0, COLUMN_TOP_M / 2, COLUMN_TOP_M].map((y) => ({ x: s.x + dx, y, z: s.z + dz }))));
  return [...face, ...posts, ...columns];
}

function arrivalCameras() {
  const look = { yaw: plaza.spawn.yaw, pitch: VIEW.exterior.pitch };
  return [thirdPersonFrame(plaza.spawn, look, VIEW.exterior), frameAtBoom(plaza.spawn, look, VIEW.exterior, 0)];
}

test("the corner is placed for the one district there is: a second district must place its own", () => {
  assert.equal(MARKET_ROOM_SOURCE.district, manifest.district);
  assert.deepEqual(Object.keys(DISTRICTS), [MARKET_ROOM_SOURCE.district]);
});

test("the frustum check itself: the fountain is in the arrival view, a point behind the camera is not", () => {
  const [{ camera, target }] = arrivalCameras();
  const fountain = { x: plaza.fountain.x, y: 1.5, z: plaza.fountain.z };
  for (const aspect of ASPECTS) assert.equal(sees(camera, target, fountain, aspect), true);
  assert.equal(sees(camera, target, { x: camera.x + 5, y: 1.5, z: camera.z }, ASPECTS[0]), false);
});

test("no part of the corner or anyone seated there is in the arrival camera's view, at any screen shape", () => {
  for (const { camera, target } of arrivalCameras()) {
    for (const point of cornerPoints()) {
      for (const aspect of ASPECTS) assert.equal(sees(camera, target, point, aspect), false, `(${point.x.toFixed(2)}, ${point.y}, ${point.z.toFixed(2)})`);
      assert.ok(inCamera(camera, target, point).ahead < -1, `behind the camera by a clear metre: ${inCamera(camera, target, point).ahead.toFixed(2)}`);
    }
  }
});

/** The game's own exterior camera (PlayerController.tsx), as world/useMarketSeat.ts passes it. */
const frameAt: FrameAt = (at, yaw) => thirdPersonFrame(at, { yaw, pitch: VIEW.exterior.pitch }, VIEW.exterior);

test("seated, the camera turns a little to make up for its shoulder offset, so the screen is in the middle", () => {
  for (const seat of seats) {
    assert.ok(bearingInFrame(frameAt(seat, seat.yaw), screen) < -0.1, `${seat.id}: looking where the figure faces, the screen is off to the left`);
    const yaw = seatedLookYaw(seat, screen, frameAt);
    assert.ok(Math.abs(bearingInFrame(frameAt(seat, yaw), screen)) < 1e-4, seat.id);
    // Under 20 degrees: the figure, still facing the screen, stays in the lower left as it always is.
    assert.ok(yaw > seat.yaw && yaw - seat.yaw < 0.35, `${seat.id}: turned ${(yaw - seat.yaw).toFixed(3)} rad`);
  }
});

test("from every seat the whole screen is in view: on a desktop, an ultrawide and both phones held upright", () => {
  for (const seat of seats) {
    const { camera, target } = frameAt(seat, seatedLookYaw(seat, screen, frameAt));
    for (const point of screenFace()) {
      for (const aspect of [...ASPECTS, ...PHONES]) assert.equal(sees(camera, target, point, aspect), true, `${seat.id}: (${point.x.toFixed(2)}, ${point.y.toFixed(2)}) at aspect ${aspect.toFixed(2)}`);
    }
    // The face looks back at the camera: it is the front of the screen that shows.
    const normal = { x: Math.sin(screen.yaw), z: Math.cos(screen.yaw) };
    assert.ok(normal.x * (camera.x - screen.x) + normal.z * (camera.z - screen.z) > 0, `${seat.id} sees the front`);
  }
  // A camera pulled all the way in to the eye (a wall behind) still has the screen's middle ahead.
  for (const seat of seats) {
    const { camera, target } = frameAtBoom(seat, { yaw: seatedLookYaw(seat, screen, frameAt), pitch: VIEW.exterior.pitch }, VIEW.exterior, 0);
    assert.equal(sees(camera, target, screenFace()[0], ASPECTS[0]), true, `${seat.id} pulled in`);
  }
});

test("the screen answers a click from every seat and not from the spawn; each seat is offered at the seat", () => {
  for (const seat of seats) {
    assert.equal(screenInReach(MARKET_ROOM, seat.x, seat.z), true, seat.id);
    assert.equal(nearestFreeMarketSeat(MARKET_ROOM, seat.x, seat.z, new Set())?.id, seat.id);
  }
  assert.equal(screenInReach(MARKET_ROOM, plaza.spawn.x, plaza.spawn.z), false);
  assert.equal(nearestFreeMarketSeat(MARKET_ROOM, plaza.spawn.x, plaza.spawn.z, new Set()), null);
});

test("the seats and the screen are on open paving inside the square, clear of every collider", () => {
  const points: [string, Spot, number][] = [
    ...seats.map((s): [string, Spot, number] => [s.id, s, PLAYER_RADIUS_M]),
    ...screenFace().slice(1, 3).map((p, i): [string, Spot, number] => [`screen post ${i}`, p, 0.1]),
  ];
  for (const [id, p, radius] of points) {
    assert.ok(p.x - radius > plaza.bounds.minX && p.x + radius < plaza.bounds.maxX, `${id} inside x bounds`);
    assert.ok(p.z - radius > plaza.bounds.minZ && p.z + radius < plaza.bounds.maxZ, `${id} inside z bounds`);
    for (const b of plaza.obstacles) {
      const dx = Math.max(b.minX - p.x, 0, p.x - b.maxX);
      const dz = Math.max(b.minZ - p.z, 0, p.z - b.maxZ);
      assert.ok(Math.hypot(dx, dz) > radius, `${id} is ${Math.hypot(dx, dz).toFixed(2)} m from the box at (${b.minX}, ${b.minZ})`);
    }
  }
});

test("sitting at the corner is out of the town guide's talk, and no walker's voice or path reaches the seats or the screen", () => {
  for (const seat of seats) assert.ok(distance(seat, GUIDE) > GUIDE_EXIT_M, `${seat.id} is ${distance(seat, GUIDE).toFixed(2)} m from the guide`);
  const things: [string, Spot][] = [...seats.map((s): [string, Spot] => [s.id, s]), ["screen", screen]];
  for (const w of PLAZA_WALKERS) {
    const length = pathLength(w.path);
    const steps = Math.max(1, Math.ceil(length / 0.25));
    for (let i = 0; i <= steps; i++) {
      const p = samplePath(w.path, (i / steps) * length);
      for (const [id, spot] of things) {
        const reach = id === "screen" ? screen.width / 2 + STOOL_RADIUS_M : TRIGGER_DISTANCE_M;
        assert.ok(distance(p, spot) > reach, `${w.id} passes ${distance(p, spot).toFixed(2)} m from ${id}`);
      }
    }
  }
});

test("no door is in reach from a seat: E at the corner only ever sits", () => {
  const doors: [string, Spot][] = [
    ["casino", layout.facade_door],
    ["merchant house", plaza.test_builder_door],
    ...layout.plots.map((p): [string, Spot] => [p.id, { x: p.door[0], z: p.door[2] }]),
  ];
  for (const seat of seats) {
    for (const [id, door] of doors) assert.ok(distance(door, seat) > PLAZA_DOOR_REACH_M, `${id} door is ${distance(door, seat).toFixed(2)} m from ${seat.id}`);
  }
});
