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
 * Acceleration/deceleration blend for a smooth walk (CT6): the player's
 * velocity lerps toward the input target at this rate (1/s). Real-life walking
 * starts slow, never teleports, and settles naturally; held keys keep it running.
 */
export const ACCELERATION = 9;

export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

/** Velocity lerp share this frame (1 - exp(-a * dt)) — kept pure for tests. */
export function velocityBlend(accel: number, delta: number): number {
  if (!Number.isFinite(accel) || accel <= 0) return 1;
  return 1 - Math.exp(-accel * Math.max(0, delta));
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

/** Smooth velocity blend toward the target. Pure for tests. */
export function blendVelocity(current: Vec2, target: Vec2, accel: number, delta: number): Vec2 {
  const k = velocityBlend(accel, delta);
  const nx = current.x + (target.x - current.x) * k;
  const nz = current.z + (target.z - current.z) * k;
  return { x: nx, z: nz };
}

/** Integral of the exponential velocity blend: travel is independent of step partitioning.
 * Brake faster on release so the player can stop and reverse precisely. */
export function travelStep(current: Vec2, target: Vec2, dt: number) {
  const rate = target.x === 0 && target.z === 0 ? 2 * ACCELERATION : ACCELERATION;
  const velocity = blendVelocity(current, target, rate, dt);
  return { velocity, dx: target.x * dt + (current.x - velocity.x) / rate,
    dz: target.z * dt + (current.z - velocity.z) / rate };
}

/** Split at input edges, not just render boundaries. Limit catch-up after a suspended tab. */
export function driveClock(initial: Drive, now: number) {
  let drive = initial, cursor = now;
  const changes: { at: number; drive: Drive; cancel: boolean }[] = [];
  return {
    change(at: number, next: Drive, cancel: boolean) {
      if (cancel) changes.length = 0; // Do not replay queued input across a focus/capture loss.
      const prev = changes.at(-1)?.drive ?? drive;
      if (cancel || prev.forward !== next.forward || prev.strafe !== next.strafe || prev.turn !== next.turn || prev.run !== next.run)
        changes.push({ at, drive: next, cancel });
    },
    advance(end: number, step: (drive: Drive, dt: number) => void, stop: () => void) {
      cursor = Math.max(cursor, end - 250);
      const until = (at: number) => {
        while (cursor < at) {
          const ms = Math.min(at - cursor, MAX_FRAME_DELTA * 1000);
          step(drive, ms / 1000);
          cursor += ms;
        }
      };
      for (const change of changes) {
        if (change.cancel) {
          // A lost input must not replay unrendered motion after focus/capture loss.
          cursor = Math.max(cursor, change.at);
          stop();
        } else until(change.at);
        drive = change.drive;
      }
      changes.length = 0;
      until(end);
    },
  };
}
