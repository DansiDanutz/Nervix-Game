/**
 * How the townsfolk of the arrival square treat a player: one who comes close is noticed, faced and
 * greeted, and nobody walks through them. After a moment a walker turns back to the path and goes on.
 *
 * It starts at the distance at which they greet (townsfolkLines.ts), so the greeting and the stop
 * come together. Pure and immutable: useWalkerMotion.ts moves the figures.
 *
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { GroundPoint } from "../world/townsfolkLines";

/** The greeting distance, TRIGGER_DISTANCE_M (walkerManners.test.ts keeps the two equal). */
export const NOTICE_M = 4;
/** A walker stops again only for a player who has been at least this far away: REARM_DISTANCE_M. */
export const REARM_M = 6;
/** How long a walker stops: a little longer than its caption stays up. */
export const ATTEND_S = 6;
const WAY_M = 1.3;
const WAY_MIN_COS = Math.cos(Math.PI / 3);

export type MannersPhase = "walking" | "attending" | "returning";

export interface Manners {
  readonly phase: MannersPhase;
  readonly armed: boolean;
  readonly attendedS: number;
}

export interface MannersInput {
  readonly dtS: number;
  /** False until the player has first moved: the first untouched frame never changes. */
  readonly awake: boolean;
  /** This figure has no path to go back to. */
  readonly standing: boolean;
  readonly distanceM: number;
  /** The player stands in the walker's way. */
  readonly blocked: boolean;
  /** The figure faces along its path again. */
  readonly facingPath: boolean;
}

export const INITIAL_MANNERS: Manners = Object.freeze({ phase: "walking", armed: true, attendedS: 0 });
const ATTENDING: Manners = Object.freeze({ phase: "attending", armed: false, attendedS: 0 });

export const yawTo = (from: GroundPoint, to: GroundPoint) => Math.atan2(to.x - from.x, to.z - from.z);

/** Is the player close by and ahead of a walker heading `headingRad`? */
export function blocksWay(headingRad: number, walker: GroundPoint, player: GroundPoint): boolean {
  return Math.hypot(player.x - walker.x, player.z - walker.z) < WAY_M
    && Math.cos(yawTo(walker, player) - headingRad) > WAY_MIN_COS;
}

export function stepManners(state: Manners, input: MannersInput): Manners {
  if (!input.awake) return state;
  const gone = input.distanceM > REARM_M;
  if (state.phase === "attending") {
    const attendedS = state.attendedS + input.dtS;
    const done = gone || (!input.standing && !input.blocked && attendedS >= ATTEND_S);
    return done ? { phase: "returning", armed: gone, attendedS: 0 } : { ...state, attendedS };
  }
  const armed = state.armed || gone;
  if (input.blocked || (armed && input.distanceM < NOTICE_M)) return ATTENDING;
  if (state.phase === "returning" && input.facingPath) return { phase: "walking", armed, attendedS: 0 };
  return armed === state.armed ? state : { ...state, armed };
}
