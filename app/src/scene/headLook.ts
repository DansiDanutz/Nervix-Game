/**
 * Where a townsperson looks. The head goes first and the body follows only when it must
 * (walkerGait.ts), and somebody who stops for the player gives a small nod.
 *
 * Pure: no runtime imports, unit-tested with Node type stripping.
 */
export const MAX_LOOK_RAD = 1.05;
/** Beyond this the player is behind: look ahead rather than twist the neck. */
const BEHIND_RAD = 2;
/** A critically damped spring: no jump at the start, no swing at the end. */
const STIFFNESS = 7;
export const NOD_S = 0.95;
const NOD_RAD = 0.2;

export interface Look {
  readonly yaw: number;
  readonly rate: number;
}
export const INITIAL_LOOK: Look = Object.freeze({ yaw: 0, rate: 0 });

/** Turns the head toward `offsetRad` from straight ahead, or back to the front (null). */
export function stepLook(look: Look, offsetRad: number | null, dtS: number): Look {
  const seen = offsetRad !== null && Math.abs(offsetRad) < BEHIND_RAD;
  const target = seen ? Math.min(MAX_LOOK_RAD, Math.max(-MAX_LOOK_RAD, offsetRad)) : 0;
  const rate = look.rate + ((target - look.yaw) * STIFFNESS * STIFFNESS - 2 * STIFFNESS * look.rate) * dtS;
  return { yaw: look.yaw + rate * dtS, rate };
}

/** Pitch of the nod `t` seconds after it began (down is positive). */
export function nodAngle(t: number): number {
  const phase = t / NOD_S;
  return phase <= 0 || phase >= 1 ? 0 : NOD_RAD * Math.sin(Math.PI * phase) ** 2;
}
