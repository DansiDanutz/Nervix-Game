/**
 * Merchant NPCs turn to the K1 "talk" clip while the player stands near them (C8 polish).
 * Pure: the distance rule with hysteresis, an eased blend factor, and how talk shares the
 * locomotion weights. No runtime imports: unit-tested with Node type stripping.
 */
import type { ClipWeights } from "./locomotion";

/** Starts talking inside this ground distance to the player (m): about a counter's depth away. */
export const TALK_ENTER_M = 3.2;
/** Stops only beyond this one, so a player at the edge never flickers the clip. */
export const TALK_EXIT_M = 4.2;
/** Exponential approach rate of the talk blend, per second (95% in about 0.75 s). */
export const TALK_BLEND_RATE = 4;

export function nextTalking(talking: boolean, distanceM: number): boolean {
  if (!Number.isFinite(distanceM)) return false;
  return talking ? distanceM <= TALK_EXIT_M : distanceM < TALK_ENTER_M;
}

/** One easing step of the talk blend toward 1 (talking) or 0. */
export function easeTalk(blend: number, talking: boolean, dtS: number): number {
  if (!Number.isFinite(dtS) || dtS < 0) return blend;
  const target = talking ? 1 : 0;
  return blend + (target - blend) * (1 - Math.exp(-TALK_BLEND_RATE * dtS));
}

export interface TalkWeights extends ClipWeights {
  readonly talk: number;
}

/** Talk replaces the idle share by `blend`; walk and run are untouched. */
export function withTalk(weights: ClipWeights, blend: number): TalkWeights {
  const t = Math.min(1, Math.max(0, blend));
  return Object.freeze({ idle: weights.idle * (1 - t), walk: weights.walk, run: weights.run, talk: weights.idle * t });
}
