/**
 * Camera pivot follow: a critically damped spring on the point the third-person camera orbits,
 * fed forward with the player's velocity. At any steady speed the pivot sits exactly on the player
 * (so walking, running and standing frame the avatar identically); only changes of velocity
 * (starting, stopping, a wall) leave a short, smooth transient. The boom pull-in (cameraRig.ts)
 * is then applied to this pivot, so nothing ever snaps the camera across a lagged gap.
 *
 * Exact per-frame integration of the error, assuming the player moved at `velocity` during the
 * frame: frame-rate independent. Pure (node --test).
 */
import type { Vec2 } from "./cameraRig";

/** Spring rate (1/s): critically damped, settles in ~0.5 s. */
export const PIVOT_FOLLOW_RATE = 12;

export interface Pivot {
  readonly x: number;
  readonly z: number;
  /** Pivot velocity (m/s). */
  readonly vx: number;
  readonly vz: number;
}

const snap = (at: Vec2, velocity: Vec2): Pivot => Object.freeze({ x: at.x, z: at.z, vx: velocity.x, vz: velocity.z });

/** One axis of the critically damped error e'' = -2w e' - w^2 e over dt: [error, error rate]. */
function decay(e0: number, ev0: number, w: number, dt: number): readonly [number, number] {
  const k = Math.exp(-w * dt);
  const c = ev0 + w * e0;
  return [(e0 + c * dt) * k, (ev0 - c * w * dt) * k];
}

/**
 * The pivot this frame for a player now at `at`, who moved at `velocity` (m/s) over the last `dt`
 * seconds. `prev` null (first frame, teleport) and reduced motion snap to the player.
 */
export function followPivot(prev: Pivot | null, at: Vec2, velocity: Vec2, dt: number, reducedMotion: boolean): Pivot {
  if (!prev || reducedMotion) return snap(at, velocity);
  if (!(dt > 0)) return prev;
  // Where the player was at the start of the frame, on the same straight path.
  const fromX = at.x - velocity.x * dt;
  const fromZ = at.z - velocity.z * dt;
  const [ex, evx] = decay(prev.x - fromX, prev.vx - velocity.x, PIVOT_FOLLOW_RATE, dt);
  const [ez, evz] = decay(prev.z - fromZ, prev.vz - velocity.z, PIVOT_FOLLOW_RATE, dt);
  return Object.freeze({ x: at.x + ex, z: at.z + ez, vx: velocity.x + evx, vz: velocity.z + evz });
}
