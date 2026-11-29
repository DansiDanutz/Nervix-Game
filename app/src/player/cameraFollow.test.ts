// Run from app/: node --test src/player/cameraFollow.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { followPivot, PIVOT_FOLLOW_RATE, type Pivot } from "./cameraFollow.ts";
import { pulledInCamera, VIEW } from "./cameraRig.ts";
import { travelStep, WALK_SPEED, RUN_MULTIPLIER, STILL, type Velocity } from "../input/movement.ts";

const DT = 1 / 60;

/** Walk the player along -x from rest with the real velocity ease; returns per-frame (player, pivot). */
function walk(speed: number, seconds: number, dt = DT) {
  let v: Velocity = STILL;
  let x = 0;
  let pivot: Pivot | null = null;
  const out: { x: number; pivot: Pivot }[] = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    const step = travelStep(v, { x: -speed, z: 0 }, dt);
    v = step.velocity;
    x += step.dx;
    pivot = followPivot(pivot, { x, z: 0 }, { x: step.dx / dt, z: 0 }, dt, false);
    out.push({ x, pivot });
  }
  return out;
}

test("at a steady walk or run the pivot has no lag, so the framing does not depend on speed", () => {
  for (const speed of [WALK_SPEED, WALK_SPEED * RUN_MULTIPLIER]) {
    const last = walk(speed, 3).at(-1)!;
    assert.ok(Math.abs(last.pivot.x - last.x) < 0.005, `${speed} m/s lag ${last.pivot.x - last.x}`);
  }
});

test("the camera-to-player distance is the same standing, walking and running", () => {
  const look = { yaw: Math.PI / 2, pitch: VIEW.exterior.pitch };
  const distance = (speed: number) => {
    const last = walk(speed, 3).at(-1)!;
    const step = pulledInCamera({ at: last.pivot, look, view: VIEW.exterior, blockers: [], boom: Number.NaN, delta: DT, reducedMotion: false });
    return Math.hypot(step.camera.x - last.x, step.camera.z);
  };
  const idle = distance(0);
  for (const speed of [WALK_SPEED, WALK_SPEED * RUN_MULTIPLIER]) assert.ok(Math.abs(distance(speed) - idle) < 0.01, `${speed}: ${distance(speed)} vs ${idle}`);
});

test("starting to walk leaves only a small, short transient lag", () => {
  const frames = walk(WALK_SPEED * RUN_MULTIPLIER, 2);
  const lags = frames.map((f) => Math.abs(f.pivot.x - f.x));
  assert.ok(Math.max(...lags) < 0.15, `peak lag ${Math.max(...lags)}`);
  assert.ok(lags[Math.round(0.8 / DT)] < 0.01, "settled within 0.8 s");
});

test("the follow is frame-rate independent", () => {
  const at60 = walk(WALK_SPEED, 1, 1 / 60).at(-1)!;
  const at30 = walk(WALK_SPEED, 1, 1 / 30).at(-1)!;
  assert.ok(Math.abs(at60.pivot.x - at60.x - (at30.pivot.x - at30.x)) < 0.01);
});

test("per-frame pivot motion is smooth: no frame moves more than the player's own step plus a little", () => {
  const frames = walk(WALK_SPEED * RUN_MULTIPLIER, 3);
  for (let i = 1; i < frames.length; i++) {
    const cam = Math.abs(frames[i].pivot.x - frames[i - 1].pivot.x);
    const player = Math.abs(frames[i].x - frames[i - 1].x);
    assert.ok(cam <= player + 0.01, `frame ${i}: pivot ${cam} vs player ${player}`);
  }
});

test("the first frame, a teleport (null) and reduced motion snap to the player", () => {
  const at = { x: 3, z: -2 };
  assert.deepEqual({ x: followPivot(null, at, STILL, DT, false).x, z: followPivot(null, at, STILL, DT, false).z }, at);
  const lagging: Pivot = { x: 0, z: 0, vx: 0, vz: 0 };
  const snapped = followPivot(lagging, at, STILL, DT, true);
  assert.equal(snapped.x, 3);
  assert.equal(snapped.z, -2);
  assert.ok(Object.isFrozen(snapped));
  assert.equal(followPivot(lagging, at, STILL, 0, false), lagging, "no time passed: unchanged");
  assert.ok(PIVOT_FOLLOW_RATE > 0);
});
