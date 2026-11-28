import test from "node:test";
import assert from "node:assert/strict";
import {
  ACCELERATION, blendVelocity, clipVelocity, DECELERATION, driveFrom, frameDelta, groundSpeed, KEY_TURN_RATE, RUN_MULTIPLIER, STILL,
  STOP_SPEED, targetSpeed, travelStep, turnYaw, velocityBlend, WALK_SPEED,
} from "./movement.ts";

const NO_TOUCH = Object.freeze({ forward: false, back: false, left: false, right: false });
const FPS = 60;

test("velocity ramps up and coasts to rest without changing direction or overshooting", () => {
  const rest = { x: 0, z: 0 }, target = { x: 3, z: -3 };
  const v = blendVelocity(rest, target, ACCELERATION, 0.05);
  assert.ok(v.x > 0 && v.x < target.x);
  assert.equal(v.x, -v.z);
  const coast = blendVelocity(v, rest, ACCELERATION, 0.05);
  assert.ok(coast.x > 0 && coast.x < v.x);
  assert.deepEqual(blendVelocity(v, target, ACCELERATION, 0), v);
});

/** Distance covered holding the keys for `seconds`, frame by frame as the controller does. */
function distanceHeld(keys: string[], seconds: number) {
  const drive = driveFrom(new Set(keys), NO_TOUCH);
  let d = 0;
  for (let i = 0; i < seconds * FPS; i++) d += Math.abs(drive.forward) * groundSpeed(drive.run) * frameDelta(1 / FPS);
  return d;
}

function yawHeld(keys: string[], seconds: number) {
  const drive = driveFrom(new Set(keys), NO_TOUCH);
  let yaw = 0;
  for (let i = 0; i < seconds * FPS; i++) yaw = turnYaw(yaw, drive.turn, frameDelta(1 / FPS));
  return yaw;
}

test("run and turn tuning are named constants", () => {
  assert.equal(WALK_SPEED, 4.2);
  assert.equal(RUN_MULTIPLIER, 1.7);
  assert.equal(KEY_TURN_RATE, 1.8);
});

test("Shift+W covers 1.6-1.8 times the distance of W", () => {
  const ratio = distanceHeld(["shift", "w"], 1) / distanceHeld(["w"], 1);
  assert.ok(ratio >= 1.6 && ratio <= 1.8, `ratio ${ratio}`);
  assert.ok(Math.abs(distanceHeld(["w"], 1) - WALK_SPEED) < 1e-6);
});

test("the run ratio holds at a slow frame rate (clamped delta)", () => {
  const drive = driveFrom(new Set(["w"]), NO_TOUCH);
  const run = driveFrom(new Set(["w", "shift"]), NO_TOUCH);
  const dt = frameDelta(0.2);
  assert.equal(dt, 0.05);
  const ratio = (groundSpeed(run.run) * dt) / (groundSpeed(drive.run) * dt);
  assert.ok(ratio >= 1.6 && ratio <= 1.8);
});

test("holding Q for 1 s turns about +1.8 rad, R about -1.8 rad, both cancel", () => {
  assert.ok(Math.abs(yawHeld(["q"], 1) - 1.8) < 0.01);
  assert.ok(Math.abs(yawHeld(["r"], 1) + 1.8) < 0.01);
  assert.equal(yawHeld(["q", "r"], 1), 0);
});

test("WASD, arrows and touch map to forward and strafe; opposite keys cancel", () => {
  assert.deepEqual(driveFrom(new Set(["w", "d"]), NO_TOUCH), { forward: 1, strafe: 1, run: false, turn: 0 });
  assert.deepEqual(driveFrom(new Set(["arrowdown", "arrowleft"]), NO_TOUCH), { forward: -1, strafe: -1, run: false, turn: 0 });
  assert.equal(driveFrom(new Set(["w", "s"]), NO_TOUCH).forward, 0);
  assert.equal(driveFrom(new Set(), { ...NO_TOUCH, forward: true }).forward, 1);
  assert.equal(driveFrom(new Set(), { ...NO_TOUCH, right: true }).strafe, 1);
});

test("frameDelta clamps long frames and rejects bad input", () => {
  assert.equal(frameDelta(0.016), 0.016);
  assert.equal(frameDelta(5), 0.05);
  assert.equal(frameDelta(-1), 0);
  assert.equal(frameDelta(Number.NaN), 0);
});

test("velocityBlend closes 1 - exp(-rate * dt) of the gap and snaps on a bad rate", () => {
  assert.equal(velocityBlend(ACCELERATION, 0), 0);
  assert.ok(Math.abs(velocityBlend(ACCELERATION, 0.1) - (1 - Math.exp(-0.9))) < 1e-12);
  assert.equal(velocityBlend(ACCELERATION, -1), 0);
  assert.equal(velocityBlend(0, 0.016), 1);
  assert.equal(velocityBlend(Number.NaN, 0.016), 1);
});

test("blendVelocity eases toward the target and never mutates its input", () => {
  const current = Object.freeze({ x: 0, z: 0 });
  const next = blendVelocity(current, { x: 4, z: -2 }, ACCELERATION, Math.log(2) / ACCELERATION);
  assert.ok(Math.abs(next.x - 2) < 1e-9 && Math.abs(next.z + 1) < 1e-9);
  assert.deepEqual(current, { x: 0, z: 0 });
  assert.deepEqual(blendVelocity(current, { x: 4, z: 0 }, ACCELERATION, 0), { x: 0, z: 0 });
});

test("targetSpeed is the walk or run speed for any held direction, diagonals included", () => {
  const speed = (keys: string[]) => targetSpeed(driveFrom(new Set(keys), NO_TOUCH));
  assert.equal(speed([]), 0);
  assert.equal(speed(["w"]), WALK_SPEED);
  assert.equal(speed(["w", "d"]), WALK_SPEED);
  assert.equal(speed(["s", "a"]), WALK_SPEED);
  assert.equal(speed(["shift", "w"]), WALK_SPEED * RUN_MULTIPLIER);
  assert.equal(speed(["shift", "w", "a"]), WALK_SPEED * RUN_MULTIPLIER);
  assert.equal(speed(["shift"]), 0);
  assert.equal(speed(["w", "s"]), 0);
});

/** Distance and final speed after holding a speed for `hold` s, then releasing for `coast` s at 60 fps. */
function smoothWalk(speed: number, hold: number, coast: number) {
  let v = STILL;
  let d = 0;
  for (let i = 0; i < hold * FPS; i++) {
    const s = travelStep(v, { x: speed, z: 0 }, 1 / FPS);
    v = s.velocity;
    d += s.dx;
  }
  const held = d;
  const top = v.x;
  for (let i = 0; i < coast * FPS; i++) {
    const s = travelStep(v, STILL, 1 / FPS);
    v = s.velocity;
    d += s.dx;
  }
  return { held, top, total: d, end: v };
}

test("smooth walking reaches walking speed within half a second and stops within 0.3 m", () => {
  const w = smoothWalk(WALK_SPEED, 0.5, 0.5);
  assert.ok(w.top > WALK_SPEED * 0.98, `top ${w.top}`);
  assert.ok(w.total - w.held < 0.3, `coast ${w.total - w.held}`);
  assert.equal(w.end, STILL);
  assert.ok(ACCELERATION < DECELERATION);
});

test("the first frame starts soft: no instant jump to full speed", () => {
  const { velocity, dx } = travelStep(STILL, { x: WALK_SPEED, z: 0 }, 1 / FPS);
  assert.ok(velocity.x > 0 && velocity.x < WALK_SPEED * 0.2, `first frame ${velocity.x}`);
  assert.ok(dx > 0 && dx < velocity.x / FPS, `first step ${dx}`);
});

test("the run ratio survives smooth acceleration (Shift+W covers 1.6-1.8 times W)", () => {
  const ratio = smoothWalk(WALK_SPEED * RUN_MULTIPLIER, 0.6, 0.15).total / smoothWalk(WALK_SPEED, 0.6, 0.15).total;
  assert.ok(ratio >= 1.6 && ratio <= 1.8, `ratio ${ratio}`);
});

test("travelStep stops a slow drift with no input but keeps a slow push", () => {
  assert.equal(travelStep({ x: STOP_SPEED / 2, z: 0 }, STILL, 1 / FPS).velocity, STILL);
  const pushing = travelStep({ x: 0.01, z: 0 }, { x: WALK_SPEED, z: 0 }, 1 / FPS);
  assert.ok(pushing.velocity.x > 0.01);
});

test("released input brakes at DECELERATION, held input eases at ACCELERATION", () => {
  const coast = travelStep({ x: 4, z: 0 }, STILL, 0.05).velocity;
  assert.ok(Math.abs(coast.x - 4 * Math.exp(-DECELERATION * 0.05)) < 1e-12);
  const speedUp = travelStep(STILL, { x: 4, z: 0 }, 0.05).velocity;
  assert.ok(Math.abs(speedUp.x - 4 * (1 - Math.exp(-ACCELERATION * 0.05))) < 1e-12);
});

test("clipVelocity drops the speed of an axis a wall blocked and keeps the sliding axis", () => {
  const v = Object.freeze({ x: 3, z: -2 });
  assert.equal(clipVelocity(v, { dx: 0.1, dz: -0.05 }, { dx: 0.1, dz: -0.05 }), v);
  assert.deepEqual(clipVelocity(v, { dx: 0.1, dz: -0.05 }, { dx: 0, dz: -0.05 }), { x: 0, z: -2 });
  assert.deepEqual(clipVelocity(v, { dx: 0.1, dz: -0.05 }, { dx: 0, dz: 0 }), { x: 0, z: 0 });
  assert.deepEqual(v, { x: 3, z: -2 });
});
