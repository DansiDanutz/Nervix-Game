import test from "node:test";
import assert from "node:assert/strict";
import { driveClock, frameTime, travelStep, MAX_FRAME_DELTA } from "./movement.ts";

test("splitting a held or coasting interval does not change its distance", () => {
  for (const target of [{ x: 4, z: -2 }, { x: 0, z: 0 }]) {
    const initial = { x: -2, z: 3 };
    const whole = travelStep(initial, target, 0.05);
    const a = travelStep(initial, target, 0.01), b = travelStep(a.velocity, target, 0.04);
    assert.ok(Math.abs(a.dx + b.dx - whole.dx) < 1e-12);
    assert.ok(Math.abs(a.dz + b.dz - whole.dz) < 1e-12);
  }
});

const idle = { forward: 0, strafe: 0, turn: 0, run: false };
test("input edges inside slow frames preserve held time with bounded collision steps", () => {
  const clock = driveClock(idle, 0);
  let seconds = 0;
  clock.change(10, { ...idle, turn: 1 }, false);
  clock.change(170, idle, false);
  clock.advance(200, (drive, dt) => {
    assert.ok(dt <= MAX_FRAME_DELTA);
    seconds += drive.turn * dt;
  }, () => assert.fail());
  assert.ok(Math.abs(seconds - 0.16) < 1e-9);
});

test("cancel discards pending motion and stops velocity before the next step", () => {
  const clock = driveClock({ ...idle, forward: 1 }, 0);
  let stopped = false;
  clock.change(30, { ...idle, forward: 1, run: true }, false);
  clock.change(90, idle, true);
  clock.advance(100, (drive) => {
    assert.ok(stopped);
    assert.equal(drive.forward, 0);
  }, () => { stopped = true; });
});

test("an input edge stamped after the presented frame time waits for the next frame", () => {
  // Input handlers run after the frame's vsync time was taken: the edge belongs to the next frame.
  const clock = driveClock(idle, 0);
  let first = 0;
  clock.change(20, { ...idle, forward: 1 }, false);
  clock.advance(16, (_, dt) => { first += dt; }, () => assert.fail());
  assert.ok(Math.abs(first - 0.016) < 1e-12, `frame 1 simulated ${first} s, past its own time`);
  let held = 0;
  clock.advance(32, (drive, dt) => { held += drive.forward * dt; }, () => assert.fail());
  assert.ok(Math.abs(held - 0.012) < 1e-9, `held ${held}`);
});

test("simulated time per frame equals the presented frame interval, however late the callback runs", () => {
  // Regular 60 Hz frame times: each frame simulates exactly one interval (no callback jitter).
  const clock = driveClock({ ...idle, forward: 1 }, 0);
  const interval = 1000 / 60;
  for (let f = 1; f <= 120; f++) {
    let simulated = 0;
    clock.advance(f * interval, (_, dt) => { simulated += dt; }, () => assert.fail());
    assert.ok(Math.abs(simulated - interval / 1000) < 1e-9, `frame ${f}: ${simulated}`);
  }
});

test("frameTime reads the document timeline (the vsync-aligned frame time), else the fallback clock", () => {
  assert.equal(frameTime({ currentTime: 1234.5 }, () => 9999), 1234.5);
  assert.equal(frameTime({ currentTime: null }, () => 42), 42);
  assert.equal(frameTime(undefined, () => 7), 7);
  assert.equal(frameTime({ currentTime: Number.NaN }, () => 8), 8);
});
