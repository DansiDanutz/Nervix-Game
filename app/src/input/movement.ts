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
/** Faster rate (1/s) once input is released: the player stops within ~0.25 m and can reverse precisely. */
export const DECELERATION = 2 * ACCELERATION;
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

export interface TravelStep {
  readonly velocity: Velocity;
  readonly dx: number;
  readonly dz: number;
}

/**
 * One step of smooth walking: the exact integral of the exponential velocity
 * ease, so the distance travelled is independent of how the time is split
 * (render frames, input edges, collision steps). Accelerates at ACCELERATION,
 * brakes at DECELERATION when input is released, then stops below STOP_SPEED.
 */
export function travelStep(current: Velocity, target: Velocity, dt: number): TravelStep {
  const idle = target.x === 0 && target.z === 0;
  const rate = idle ? DECELERATION : ACCELERATION;
  const eased = blendVelocity(current, target, rate, dt);
  const dx = target.x * dt + (current.x - eased.x) / rate;
  const dz = target.z * dt + (current.z - eased.z) / rate;
  const velocity = idle && Math.hypot(eased.x, eased.z) < STOP_SPEED ? STILL : eased;
  return Object.freeze({ velocity, dx, dz });
}

/**
 * Velocity after collision: an axis the wall blocked (moved less than asked)
 * loses its speed, so pushing into a wall never banks speed that lurches the
 * player on once the wall ends. Pure.
 */
export function clipVelocity(velocity: Velocity, intended: { dx: number; dz: number }, moved: { dx: number; dz: number }): Velocity {
  const blocked = (want: number, got: number) => Math.abs(want - got) > 1e-9;
  const x = blocked(intended.dx, moved.dx) ? 0 : velocity.x;
  const z = blocked(intended.dz, moved.dz) ? 0 : velocity.z;
  return x === velocity.x && z === velocity.z ? velocity : Object.freeze({ x, z });
}

/** Longest catch-up simulated after a stalled or suspended tab, milliseconds. */
export const MAX_CATCH_UP_MS = 250;

/** A cursor aim (mouseSteer.ts) stamped with the time it happened, replayed in order with the drive edges. */
export interface AimEdge {
  readonly kind: "aim";
  readonly at: number;
  readonly aim: number | null;
  readonly rebase: boolean;
}

interface DriveEdge {
  readonly kind: "drive";
  readonly at: number;
  readonly drive: Drive;
  readonly cancel: boolean;
}

type Edge = DriveEdge | AimEdge;

const sameDrive = (a: Drive, b: Drive) => a.forward === b.forward && a.strafe === b.strafe && a.turn === b.turn && a.run === b.run;

function lastDrive(edges: readonly Edge[], fallback: Drive): Drive {
  const drives = edges.filter((e): e is DriveEdge => e.kind === "drive");
  return drives.at(-1)?.drive ?? fallback;
}

/**
 * Split at input edges, not just render boundaries. Limit catch-up after a suspended tab.
 * Cursor aims are edges too: each is applied at its own time between the drive edges, with the
 * drive in effect then (`aimed`), so a move made after W goes down steers and one made before never does.
 */
export function driveClock(initial: Drive, now: number) {
  let drive = initial, cursor = now;
  let edges: readonly Edge[] = [];
  return {
    change(at: number, next: Drive, cancel: boolean) {
      if (cancel) {
        // Do not replay queued input across a focus/capture loss. Queued aims stay (they move the
        // steering reference) but are applied after the cancel, so no motion replays up to them.
        const edge: DriveEdge = Object.freeze({ kind: "drive", at, drive: next, cancel });
        edges = [edge, ...edges.filter((e) => e.kind === "aim")];
        return;
      }
      if (!sameDrive(lastDrive(edges, drive), next)) edges = [...edges, Object.freeze({ kind: "drive", at, drive: next, cancel })];
    },
    aim(at: number, aim: number | null, rebase: boolean) {
      edges = [...edges, Object.freeze({ kind: "aim", at, aim, rebase })];
    },
    advance(
      end: number, step: (drive: Drive, dt: number) => void, stop: () => void,
      aimed: (edge: AimEdge, drive: Drive) => void = () => undefined,
    ) {
      cursor = Math.max(cursor, end - MAX_CATCH_UP_MS);
      const until = (at: number) => {
        while (cursor < at) {
          const ms = Math.min(at - cursor, MAX_FRAME_DELTA * 1000);
          step(drive, ms / 1000);
          cursor += ms;
        }
      };
      // Edges stamped after this frame's time (handlers run after vsync) belong to the next frame.
      const due = edges.filter((e) => e.at <= end);
      edges = edges.filter((e) => e.at > end);
      for (const edge of due) {
        if (edge.kind === "aim") {
          until(edge.at);
          aimed(edge, drive);
          continue;
        }
        if (edge.cancel) {
          // A lost input must not replay unrendered motion after focus/capture loss.
          cursor = Math.max(cursor, edge.at);
          stop();
        } else until(edge.at);
        drive = edge.drive;
      }
      until(end);
    },
  };
}

/** Anything with a document timeline's currentTime (ms, same origin as performance.now()). */
export interface FrameTimeline {
  readonly currentTime: number | CSSNumberish | null;
}

/**
 * The presented frame's time (ms): inside a requestAnimationFrame callback the document timeline
 * holds that frame's vsync-aligned time, the same for every callback in the frame. Advancing the
 * walk to it (not to performance.now() whenever the callback happens to run) makes each frame
 * simulate exactly the interval it is shown for. Falls back to `now` without a timeline.
 */
export function frameTime(timeline: FrameTimeline | undefined, now: () => number): number {
  const t = timeline?.currentTime;
  return typeof t === "number" && Number.isFinite(t) ? t : now();
}
