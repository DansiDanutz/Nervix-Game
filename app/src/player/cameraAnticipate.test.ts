// Run from app/: node --test src/player/cameraAnticipate.test.ts
// The camera boom starts pulling in before a wall reaches it, so walking past a wall end never
// snaps the camera metres forward in one frame (measured: 2.3 m on the street east of the fountain).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plazaCameraBlockers } from "./cameraBlockers.ts";
import { boomRay, CAMERA_COLLISION, pullInDistance, pulledInCamera, rayBoxDistance, VIEW, type Box } from "./cameraRig.ts";
import { WALK_SPEED, RUN_MULTIPLIER } from "../input/movement.ts";

const manifest = JSON.parse(readFileSync(new URL("../../public/slice/manifest.json", import.meta.url), "utf8"));
const plaza = manifest.runtime_layout.plaza as { obstacles: Box[]; fountain: { x: number; z: number } };
const blockers = plazaCameraBlockers(plaza.obstacles, plaza.fountain);
const DT = 1 / 60;

function runPastWallEnd(reducedMotion = false) {
  // Running north along the plaza/east-street corner (street_right_01 starts at x=19.2, z=-4.0).
  const look = { yaw: -0.052, pitch: VIEW.exterior.pitch };
  const speed = WALK_SPEED * RUN_MULTIPLIER;
  const velocity = { x: 0, z: -speed };
  let boom = Number.NaN;
  const frames: { boom: number; hard: number }[] = [];
  for (let z = -3.5; z > -7.5; z += velocity.z * DT) {
    const at = { x: 18.75, z };
    const step = pulledInCamera({ at, look, view: VIEW.exterior, blockers, boom, delta: DT, reducedMotion, velocity });
    const ray = boomRay(at, look, VIEW.exterior);
    const hard = pullInDistance(ray.length, rayBoxDistance(ray.origin, ray.direction, ray.length, blockers));
    frames.push({ boom: step.boom, hard });
    boom = step.boom;
  }
  return frames;
}

test("running past a wall end pulls the boom in over several frames, not in one jump", () => {
  const frames = runPastWallEnd();
  const drops = frames.slice(1).map((f, i) => frames[i].boom - f.boom);
  assert.ok(Math.min(...frames.map((f) => f.boom)) < 1.5, "the scene does pull the camera in here");
  assert.ok(Math.max(...drops) < 0.5, `largest one-frame pull-in ${Math.max(...drops).toFixed(2)} m`);
});

test("the boom is never longer than the wall allows, so a wall never shows between eye and camera", () => {
  for (const f of runPastWallEnd()) assert.ok(f.boom <= f.hard + 1e-9, `${f.boom} > ${f.hard}`);
});

test("standing still or with no velocity the pull-in stays instant, and reduced motion snaps", () => {
  const at = { x: 18.75, z: -7.2 };
  const look = { yaw: -0.052, pitch: VIEW.exterior.pitch };
  const ray = boomRay(at, look, VIEW.exterior);
  const hard = pullInDistance(ray.length, rayBoxDistance(ray.origin, ray.direction, ray.length, blockers));
  assert.ok(hard < ray.length);
  const still = pulledInCamera({ at, look, view: VIEW.exterior, blockers, boom: ray.length, delta: DT, reducedMotion: false });
  assert.equal(still.boom, hard);
  const frames = runPastWallEnd(true);
  for (const f of frames) assert.equal(f.boom, f.hard);
  assert.ok(CAMERA_COLLISION.pullInRate > 0 && CAMERA_COLLISION.anticipateS > 0);
});
