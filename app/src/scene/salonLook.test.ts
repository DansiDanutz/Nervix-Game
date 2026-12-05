// Run from app/: node --test src/scene/salonLook.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boomRay, pullInDistance, rayBoxDistance, roomWalls, VIEW, type Box } from "../player/cameraRig.ts";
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

test("salon camera blockers keep every collision box and add the four hall walls", () => {
  const blockers = salonCameraBlockers(salon.obstacles, roomWalls(salon.bounds));
  assert.equal(blockers.length, salon.obstacles.length + 4);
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
  assert.doesNotMatch(RECEPTIONIST.greeting, /balance|chips|credit|paid/i, "no money claim without a server decision");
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
