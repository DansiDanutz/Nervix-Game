// Where the town guide stands (plazaWalkers.ts TOWN_GUIDE), checked against the exported square:
// out of the first untouched frame (AGENTS.md), and in nobody's way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PLAZA_WALKERS, TOWN_GUIDE, WALKER_MARGIN, clearWalkers, pathLength, samplePath } from "./plazaWalkers.ts";
import { VIEW, frameAtBoom, thirdPersonFrame, type Vec3 } from "../player/cameraRig.ts";
import { GUIDE_EXIT_M } from "../world/townGuide.ts";
import { TRIGGER_DISTANCE_M } from "../world/townsfolkLines.ts";

type Box = { minX: number; maxX: number; minZ: number; maxZ: number };
type Spot = { x: number; z: number };
const manifest = JSON.parse(readFileSync(new URL("../../public/slice/manifest.json", import.meta.url), "utf8")) as {
  runtime_layout: {
    facade_door: Spot;
    plots: { id: string; door: [number, number, number] }[];
    plaza: { spawn: Spot & { yaw: number }; fountain: Spot & { radius: number }; bounds: Box; obstacles: Box[]; test_builder_door: Spot };
  };
};
const layout = manifest.runtime_layout;
const plaza = layout.plaza;
const [GX, GZ] = TOWN_GUIDE.path[0];
const GUIDE: Spot = { x: GX, z: GZ };
const distance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** The canvas camera's vertical field of view (SceneView.tsx). */
const FOV_DEG = 55;
/** The judged first frame (first-frame-quality.spec.ts), a phone held upright, and an ultrawide monitor. */
const ASPECTS = [1672 / 941, 390 / 844, 32 / 9];
/** The guide as a column: a body's width around the spot, up to the top of the speech bubble. */
const BODY_RADIUS_M = 0.6;
const COLUMN_TOP_M = 3;
/** The landmark prompt's reach (PlayerController.tsx INTERACT_DISTANCE): the spawn is a landmark. */
const LANDMARK_REACH_M = 2.6;

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const unit = (a: Vec3): Vec3 => {
  const length = Math.hypot(a.x, a.y, a.z);
  return { x: a.x / length, y: a.y / length, z: a.z / length };
};

/** A point in a camera's own axes: how far ahead of it, to its right and above its line of sight. */
function inCamera(camera: Vec3, target: Vec3, point: Vec3) {
  const forward = unit(sub(target, camera));
  const right = unit(cross(forward, { x: 0, y: 1, z: 0 }));
  const up = cross(right, forward);
  const rel = sub(point, camera);
  return { ahead: dot(rel, forward), right: dot(rel, right), up: dot(rel, up) };
}

/** Whether a perspective camera at `camera` looking at `target` has `point` inside its view. */
function sees(camera: Vec3, target: Vec3, point: Vec3, aspect: number): boolean {
  const p = inCamera(camera, target, point);
  if (p.ahead <= 0) return false;
  const halfHeight = Math.tan((FOV_DEG * Math.PI) / 360) * p.ahead;
  return Math.abs(p.up) <= halfHeight && Math.abs(p.right) <= halfHeight * aspect;
}

/** The guide's column, sampled: the spot and eight points around it, at five heights. */
function guideColumn(): Vec3[] {
  const around = [[0, 0], ...Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4) * BODY_RADIUS_M, Math.sin((i * Math.PI) / 4) * BODY_RADIUS_M])];
  const heights = Array.from({ length: 5 }, (_, i) => (COLUMN_TOP_M * i) / 4);
  return around.flatMap(([dx, dz]) => heights.map((y) => ({ x: GX + dx, y, z: GZ + dz })));
}

/** The arrival camera: the exterior rig behind the spawn, at the full boom and pulled all the way in. */
function arrivalCameras() {
  const look = { yaw: plaza.spawn.yaw, pitch: VIEW.exterior.pitch };
  return [thirdPersonFrame(plaza.spawn, look, VIEW.exterior), frameAtBoom(plaza.spawn, look, VIEW.exterior, 0)];
}

test("the frustum check itself: the fountain is in the arrival view, a point behind the camera is not", () => {
  const [{ camera, target }] = arrivalCameras();
  const fountain = { x: plaza.fountain.x, y: 1.5, z: plaza.fountain.z };
  for (const aspect of ASPECTS) assert.equal(sees(camera, target, fountain, aspect), true, `aspect ${aspect.toFixed(2)}`);
  assert.equal(sees(camera, target, { x: camera.x + 5, y: 1.5, z: camera.z }, ASPECTS[0]), false);
  assert.ok(camera.x > plaza.spawn.x, "the camera is behind the spawn, looking west");
  assert.ok(target.x < plaza.spawn.x);
});

test("the guide is outside the arrival camera's view: no part of the figure or its bubble, at any screen shape", () => {
  for (const { camera, target } of arrivalCameras()) {
    for (const point of guideColumn()) {
      for (const aspect of ASPECTS) assert.equal(sees(camera, target, point, aspect), false, `(${point.x.toFixed(2)}, ${point.y}, ${point.z.toFixed(2)}) at aspect ${aspect.toFixed(2)}`);
      // Stronger than any field of view: the whole column is behind the camera, by a clear metre.
      assert.ok(inCamera(camera, target, point).ahead < -1, `behind the camera: ${inCamera(camera, target, point).ahead.toFixed(2)} m ahead`);
    }
  }
});

test("the guide blocks no sightline: not between the arrival camera and the fountain or the café awning side", () => {
  const [{ camera }] = arrivalCameras();
  // Everything the arrival frame shows lies west of the camera; the guide stands east of it.
  assert.ok(GX - BODY_RADIUS_M > camera.x + 1, `guide at x ${GX}, camera at x ${camera.x.toFixed(2)}`);
  assert.ok(plaza.fountain.x < camera.x);
});

test("the guide is out of earshot of the spawn, and their card never shares the screen with the spawn's landmark prompt", () => {
  const fromSpawn = distance(plaza.spawn, GUIDE);
  assert.ok(fromSpawn > GUIDE_EXIT_M, `${fromSpawn.toFixed(2)} m from the spawn`);
  assert.ok(fromSpawn > GUIDE_EXIT_M + LANDMARK_REACH_M, "in reach of the guide is out of reach of the Compass Rose");
});

test("the guide stands on open paving: clear of every collider, with room to walk past on both sides", () => {
  assert.equal(TOWN_GUIDE.speed, 0);
  assert.equal(TOWN_GUIDE.path.length, 1);
  assert.deepEqual(clearWalkers([TOWN_GUIDE], plaza.obstacles, plaza.bounds), [TOWN_GUIDE]);
  const roomy = WALKER_MARGIN + 0.6;
  for (const b of plaza.obstacles) {
    const dx = Math.max(b.minX - GX, 0, GX - b.maxX);
    const dz = Math.max(b.minZ - GZ, 0, GZ - b.maxZ);
    assert.ok(Math.hypot(dx, dz) > roomy, `${Math.hypot(dx, dz).toFixed(2)} m from the box at (${b.minX}, ${b.minZ})`);
  }
});

test("the guide is on no walker's path and in no doorway", () => {
  for (const w of PLAZA_WALKERS) {
    const length = pathLength(w.path);
    const steps = Math.max(1, Math.ceil(length / 0.25));
    for (let i = 0; i <= steps; i++) {
      const p = samplePath(w.path, (i / steps) * length);
      assert.ok(distance(p, GUIDE) > TRIGGER_DISTANCE_M, `${w.id} passes ${distance(p, GUIDE).toFixed(2)} m away: two voices would overlap`);
    }
  }
  const doors: [string, Spot][] = [
    ["casino", layout.facade_door],
    ["merchant house", plaza.test_builder_door],
    ...layout.plots.map((p): [string, Spot] => [p.id, { x: p.door[0], z: p.door[2] }]),
  ];
  assert.ok(doors.length > 2);
  for (const [id, door] of doors) assert.ok(distance(door, GUIDE) > 3, `${id} door is ${distance(door, GUIDE).toFixed(2)} m away`);
});

test("the guide faces the square and wears a body and a fallback the kits have; the guide is not one of the walkers", () => {
  assert.ok(Math.sin(TOWN_GUIDE.yaw ?? 0) < -0.99, "facing west (-x)");
  const av2 = JSON.parse(readFileSync(new URL("../../public/kits/av2/manifest.json", import.meta.url), "utf8")) as { heroes: { id: string; clips: { name: string }[] }[] };
  const hero = av2.heroes.find((h) => h.id === TOWN_GUIDE.hero);
  assert.ok(hero, `hero ${TOWN_GUIDE.hero}`);
  assert.ok(hero.clips.some((c) => c.name === "idle") && hero.clips.some((c) => c.name === "idle_happy"), "idle, and idle_happy for talking");
  const k1 = JSON.parse(readFileSync(new URL("../../public/kits/k1/manifest.json", import.meta.url), "utf8")) as { presets: { id: string }[] };
  assert.ok(k1.presets.some((p) => p.id === TOWN_GUIDE.preset), `preset ${TOWN_GUIDE.preset}`);
  assert.ok(!PLAZA_WALKERS.some((w) => w.id === TOWN_GUIDE.id));
  assert.ok(Object.isFrozen(TOWN_GUIDE));
});
