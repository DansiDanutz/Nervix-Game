// Run from app/: node --test src/scene/salonLook.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boomRay, CAMERA_COLLISION, pulledInCamera, pullInDistance, rayBoxDistance, roomWalls, VIEW, type Box } from "../player/cameraRig.ts";
import { salonGroundY } from "../player/groundHeight.ts";
import { LANTERNS } from "./salonGlowModel.ts";
import {
  EXIT_DAYLIGHT,
  RECEPTIONIST,
  receptionistSpeaks,
  SALON_EXIT_LABEL,
  SALON_FILL,
  SALON_SUN,
  SALON_WINDOW_GLOW,
  SALON_WINDOWS,
  SUN_PATCH,
  sunPatch,
  salonCameraBlockers,
  salonCastsShadow,
  SALON_CAMERA_PROPS,
  SALON_LANTERNS,
  SALON_STAIR_RAILS,
  SALON_STAIR_SOLIDS,
  yawToward,
} from "./salonLook.ts";

const manifest = JSON.parse(readFileSync(new URL("../../public/slice/manifest.json", import.meta.url), "utf8"));
const salon = manifest.runtime_layout.salon as {
  spawn: { x: number; z: number; yaw: number };
  bounds: Box;
  obstacles: Box[];
  reception: { x: number; z: number };
};
const heroes = JSON.parse(readFileSync(new URL("../../public/kits/av2/manifest.json", import.meta.url), "utf8")).heroes as { id: string; clips: { name: string }[] }[];

test("the salon's own walls stop the camera boom, so the spawn view never starts inside the entrance arch", () => {
  const blockers = salonCameraBlockers(salon.obstacles, roomWalls(salon.bounds));
  const look = { yaw: salon.spawn.yaw, pitch: VIEW.interior.pitch };
  const ray = boomRay(salon.spawn, look, VIEW.interior);
  const boom = pullInDistance(ray.length, rayBoxDistance(ray.origin, ray.direction, ray.length, blockers));
  const camZ = ray.origin.z + ray.direction.z * boom;
  assert.ok(camZ <= salon.bounds.maxZ, `camera z ${camZ.toFixed(2)} is behind the entrance wall (${salon.bounds.maxZ})`);
});

test("the salon spawn leaves room for the full interior boom, so the first view is the hall, not the back of the avatar's head", () => {
  const look = { yaw: salon.spawn.yaw, pitch: VIEW.interior.pitch };
  const ray = boomRay(salon.spawn, look, VIEW.interior);
  const blockers = salonCameraBlockers(salon.obstacles, roomWalls(salon.bounds));
  const boom = pullInDistance(ray.length, rayBoxDistance(ray.origin, ray.direction, ray.length, blockers));
  assert.equal(boom, ray.length, `boom pulled in to ${boom.toFixed(2)} m of ${ray.length.toFixed(2)} m at spawn`);
});

test("salon camera blockers keep every collision box and add the four hall walls, the stair and the wall props", () => {
  const blockers = salonCameraBlockers(salon.obstacles, roomWalls(salon.bounds));
  assert.equal(blockers.length, salon.obstacles.length + 4 + SALON_STAIR_SOLIDS.length + SALON_STAIR_RAILS.length + SALON_CAMERA_PROPS.length);
  assert.ok(Object.isFrozen(blockers));
  for (const o of salon.obstacles) assert.ok(blockers.includes(o));
});

test("window glass, glow panes and light fittings let the sun into the salon; walls and furniture still cast", () => {
  for (const name of ["oc_glass_leaded", "oc_window_warm", "oc_crystal", "oc_candle_glow", "oc_lantern_glow"]) {
    assert.equal(salonCastsShadow(name), false, name);
  }
  for (const name of ["oc_sandstone_ashlar", "oc_green_felt", "oc_plum_wood", "oc_velvet_plum", ""]) {
    assert.equal(salonCastsShadow(name), true, name);
  }
});

test("the sun's shadow frustum covers the whole hall and the fill stays low enough for contrast", () => {
  const { minX, maxX, minZ, maxZ } = salon.bounds;
  const halfDiagonal = Math.hypot(maxX - minX, maxZ - minZ) / 2;
  assert.ok(SALON_SUN.shadowExtent >= halfDiagonal, "shadow camera clips the hall");
  assert.ok(SALON_SUN.intensity > 3 * (SALON_FILL.ambient + SALON_FILL.hemisphere), "sun must dominate the fill");
  assert.ok(SALON_FILL.ambient + SALON_FILL.hemisphere < 0.8, "fill flattens the room above this");
  assert.ok(SALON_WINDOW_GLOW < 3.5, "window panes must not blow out to flat white");
});

test("the plaza exit label is a modest sign, not a billboard over the hall", () => {
  // Its largest scale is reached at nearDistance; before, distanceFactor 9 at ~1.5 m was about 6x.
  assert.ok(SALON_EXIT_LABEL.distanceFactor / SALON_EXIT_LABEL.nearDistance <= 1.8);
  assert.ok(SALON_EXIT_LABEL.distanceFactor / 9 >= 0.8, "readable from across the hall");
});

test("a hostess from the hero kit stands at the reception spot, behind the desk, facing the entrance", () => {
  const hero = heroes.find((h) => h.id === RECEPTIONIST.heroId);
  assert.ok(hero, `hero ${RECEPTIONIST.heroId} is not in the AV2 kit`);
  assert.ok(hero.clips.some((c) => c.name === RECEPTIONIST.clip));
  // Behind the counter: inside an obstacle, so no player can walk into her.
  const { x, z } = salon.reception;
  assert.ok(salon.obstacles.some((o) => x > o.minX && x < o.maxX && z > o.minZ && z < o.maxZ), "receptionist is not behind the desk");
  const yaw = yawToward(salon.reception, RECEPTIONIST.faces);
  assert.ok(Math.cos(yaw) > 0, "she must face toward the entrance (+z), not the stairs");
});

test("yawToward: 0 faces +z, a quarter turn faces +x", () => {
  assert.equal(yawToward({ x: 0, z: 0 }, { x: 0, z: 5 }), 0);
  assert.ok(Math.abs(yawToward({ x: 0, z: 0 }, { x: 5, z: 0 }) - Math.PI / 2) < 1e-9);
});

test("the hostess greets a player who walks up and stays quiet across the room, without flicker", () => {
  assert.equal(receptionistSpeaks(RECEPTIONIST.greetAt - 0.1, false), true);
  assert.equal(receptionistSpeaks(RECEPTIONIST.greetAt + 0.1, false), false);
  assert.equal(receptionistSpeaks(RECEPTIONIST.greetAt + 0.1, true), true);
  assert.equal(receptionistSpeaks(RECEPTIONIST.quietAt + 0.1, true), false);
});

test("each west window throws a sun patch onto the hall floor, starting at the wall and running into the room", () => {
  assert.equal(SALON_WINDOWS.centresZ.length, 3);
  for (const z of SALON_WINDOWS.centresZ) {
    const patch = sunPatch(z);
    assert.equal(patch.length, 4);
    for (const [x, pz] of patch) {
      assert.ok(x >= SALON_WINDOWS.wallX && x <= salon.bounds.maxX, `x ${x} outside the hall`);
      assert.ok(pz >= salon.bounds.minZ && pz <= salon.bounds.maxZ, `z ${pz} outside the hall`);
    }
    // The sun comes from the west (-x): the far edge lies further into the room than the sill edge.
    assert.ok(patch[2][0] > patch[0][0] + 2);
  }
  assert.ok(SUN_PATCH.floorOpacity < 0.6 && SUN_PATCH.shaftOpacity < SUN_PATCH.floorOpacity);
});

test("daylight shows through the entrance from behind the wall, never inside the hall", () => {
  assert.ok(EXIT_DAYLIGHT.z > salon.bounds.maxZ + 0.5);
  assert.ok(EXIT_DAYLIGHT.width >= 2.6 && EXIT_DAYLIGHT.height >= 3.4, "must fill the door opening");
});

/** No box in `boxes` lies between the eye pivot and the camera. */
function clearSight(at: { x: number; z: number }, yaw: number, boxes: readonly Box[], camera: { x: number; y: number; z: number }) {
  const o = boomRay(at, { yaw, pitch: VIEW.interior.pitch }, VIEW.interior).origin;
  const d = { x: camera.x - o.x, y: camera.y - o.y, z: camera.z - o.z };
  const len = Math.hypot(d.x, d.y, d.z);
  return rayBoxDistance(o, { x: d.x / len, y: d.y / len, z: d.z / len }, len, boxes) === null;
}

const inside = (b: Box, p: { x: number; y: number; z: number }) =>
  p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ && p.y < (b.topY ?? Infinity);

test("the stair solids stay under the treads: a camera anywhere just above the stair is never inside one", () => {
  for (let x = -3.4; x <= 3.4; x += 0.1) {
    for (let z = -5.45; z <= 1.2; z += 0.05) {
      const y = salonGroundY(x, z);
      if (y <= 0) continue;
      for (const b of SALON_STAIR_SOLIDS) assert.ok(!inside(b, { x, y: y + 0.01, z }), `(${x.toFixed(2)}, ${z.toFixed(2)}) on the tread at ${y.toFixed(2)} m`);
    }
  }
});

/** Hugging the stair, the boom is already at its shortest (minDistance) and cannot pull in further. */
const HUG = CAMERA_COLLISION.minDistance + CAMERA_COLLISION.margin;
const STAIR = [...SALON_STAIR_SOLIDS, ...SALON_STAIR_RAILS];
const nearStair = (x: number, z: number) =>
  STAIR.some((b) => x > b.minX - HUG && x < b.maxX + HUG && z > b.minZ - HUG && z < b.maxZ + HUG);

test("from anywhere on the hall floor, the view never cuts through the stair or its balustrade (the 'inside the staircase' view)", () => {
  const blockers = salonCameraBlockers(salon.obstacles, roomWalls(salon.bounds));
  let checked = 0;
  for (let x = -6; x <= 6; x += 0.5) {
    for (let z = -8; z <= 6; z += 0.5) {
      if (salonGroundY(x, z) > 0 || nearStair(x, z)) continue;
      for (let yaw = 0; yaw < 2 * Math.PI; yaw += 0.4) {
        const step = pulledInCamera({ at: { x, z }, look: { yaw, pitch: VIEW.interior.pitch }, view: VIEW.interior, blockers, boom: Number.NaN, delta: 1 / 60, reducedMotion: true });
        assert.ok(clearSight({ x, z }, yaw, STAIR, step.camera), `standing at (${x}, ${z}) facing ${yaw.toFixed(1)}: camera ${JSON.stringify(step.camera)}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 1000);
});

test("every hall lantern keeps the camera out, and the lantern list matches the glow model's", () => {
  assert.deepEqual(SALON_LANTERNS.map((l) => [l.x, l.z]), LANTERNS.map((l) => [l.x, l.z]));
  for (const l of LANTERNS) {
    assert.ok(SALON_CAMERA_PROPS.some((b) => inside(b, l)), `lantern at ${l.x}, ${l.z}`);
  }
  // Facing the entrance by the spade doors (the view that put the camera in a lantern and the lemon tree).
  const blockers = salonCameraBlockers(salon.obstacles, roomWalls(salon.bounds));
  const step = pulledInCamera({ at: { x: 4.6, z: -4.0 }, look: { yaw: 2.4, pitch: VIEW.interior.pitch }, view: VIEW.interior, blockers, boom: Number.NaN, delta: 1 / 60, reducedMotion: true });
  for (const b of SALON_CAMERA_PROPS) assert.ok(!inside(b, step.camera), `camera at ${JSON.stringify(step.camera)}`);
  assert.ok(clearSight({ x: 4.6, z: -4.0 }, 2.4, SALON_CAMERA_PROPS, step.camera), "no lantern or foliage between the eye and the camera");
});
