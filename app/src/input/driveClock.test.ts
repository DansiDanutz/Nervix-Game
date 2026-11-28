import test from "node:test";
import assert from "node:assert/strict";
import { driveClock, travelStep, MAX_FRAME_DELTA } from "./movement.ts";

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
