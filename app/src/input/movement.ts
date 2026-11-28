/**
 * Keyboard and touch locomotion tuning, as named constants and pure functions
 * the player controller runs every frame (tested in movement.test.ts).
 */
import type { HeldKeys } from "./keys";

/** Walking speed, metres per second. */
export const WALK_SPEED = 4.2;
/** Shift multiplies the walking speed (run / walk distance ratio). */
export const RUN_MULTIPLIER = 1.7;
/** Q turns left and R turns right at this rate, radians per second. */
export const KEY_TURN_RATE = 1.8;
/** Longest frame step simulated, seconds: a stall never teleports the player. */
export const MAX_FRAME_DELTA = 0.05;
/**
 * Smooth walking (CT6): the velocity eases toward the input target at this
 * rate (1/s) while speeding up or turning, so a step starts soft and never jumps.
 */
export const ACCELERATION = 9;
/** Faster rate (1/s) while slowing down: a released key stops within ~0.25 m. */
export const DECELERATION = 18;
/** Below this speed (m/s) with no input the player is stopped, so the ease never trails on. */
export const STOP_SPEED = 0.05;

export interface Velocity {
  readonly x: number;
  readonly z: number;
}

export const STILL: Velocity = Object.freeze({ x: 0, z: 0 });

/** Share of the velocity gap closed this frame (1 - exp(-rate * dt)); a bad rate snaps. */
export function velocityBlend(rate: number, delta: number): number {
  if (!Number.isFinite(rate) || rate <= 0) return 1;
  return 1 - Math.exp(-rate * Math.max(0, delta));
}

export interface TouchState {
  readonly forward: boolean;
  readonly back: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

export interface Drive {
  /** +1 forward, -1 back, 0 none. */
  readonly forward: number;
  /** +1 screen-right, -1 screen-left, 0 none. */
  readonly strafe: number;
  readonly run: boolean;
  /** +1 turning left (yaw increases), -1 turning right. */
  readonly turn: number;
}

const axis = (plus: boolean, minus: boolean) => (plus ? 1 : 0) - (minus ? 1 : 0);

export function driveFrom(held: HeldKeys, touch: TouchState): Drive {
  return Object.freeze({
    forward: axis(held.has("w") || held.has("arrowup") || touch.forward, held.has("s") || held.has("arrowdown") || touch.back),
    strafe: axis(held.has("d") || held.has("arrowright") || touch.right, held.has("a") || held.has("arrowleft") || touch.left),
    run: held.has("shift"),
    turn: axis(held.has("q"), held.has("r")),
  });
}

export function groundSpeed(run: boolean): number {
  return WALK_SPEED * (run ? RUN_MULTIPLIER : 1);
}

export function turnYaw(yaw: number, turn: number, delta: number): number {
  return turn === 0 ? yaw : yaw + turn * KEY_TURN_RATE * delta;
}

export function frameDelta(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(raw, MAX_FRAME_DELTA);
}

/** Target ground speed (m/s): the walk or run speed whenever any direction is held (diagonals never faster). */
export function targetSpeed(drive: Drive): number {
  return drive.forward === 0 && drive.strafe === 0 ? 0 : groundSpeed(drive.run);
}

/** Velocity eased toward the target at `rate` over `delta` seconds. Pure. */
export function blendVelocity(current: Velocity, target: Velocity, rate: number, delta: number): Velocity {
  const k = velocityBlend(rate, delta);
  return Object.freeze({ x: current.x + (target.x - current.x) * k, z: current.z + (target.z - current.z) * k });
}

/** One frame of smooth walking: accelerate toward a faster target, brake harder toward a slower one, then stop. */
export function stepVelocity(current: Velocity, target: Velocity, delta: number): Velocity {
  const slowing = Math.hypot(target.x, target.z) < Math.hypot(current.x, current.z);
  const next = blendVelocity(current, target, slowing ? DECELERATION : ACCELERATION, delta);
  const idle = target.x === 0 && target.z === 0;
  return idle && Math.hypot(next.x, next.z) < STOP_SPEED ? STILL : next;
}
