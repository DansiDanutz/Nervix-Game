/**
 * How a townsperson moves: they speed up and slow down, stand a while at the end of their path, step
 * round to walk back, and turn the body only when the head alone cannot reach.
 *
 * Pure and immutable: useWalkerMotion.ts moves the figure. No runtime imports beyond the path
 * sampling, so it is unit-tested with Node type stripping.
 */
import type { WalkerPlan } from "./plazaWalkers";

type Path = WalkerPlan["path"];
export type GaitPlan = Pick<WalkerPlan, "path" | "speed" | "offset" | "yaw">;

const ACCEL = 1.5;
const BRAKE = 2;
/** For somebody in the way. */
const HARD_BRAKE = 4.5;
const REST_MIN_S = 2;
const REST_SPREAD_S = 2.5;
const TURN_RATE = 2.4;
const TURN_ACCEL = 9;
const TURN_GAIN = 3.2;
/** The body starts to turn beyond this and stops within the other; between them the head turns. */
const BODY_TURN_RAD = 0.65;
const BODY_FACED_RAD = 0.08;
/** A walker sets off once it faces its path this closely. */
const SET_OFF_RAD = 0.45;
const ARRIVED_M = 0.012;
const AT_END_M = 1e-6;
const AHEAD_M = 0.05;
/** How much of the walk clip shows while somebody steps round on the spot. */
const STEP_ROUND_WEIGHT = 0.4;
const STEP_ROUND_RATE = 0.85;
const GESTURE_FADE_S = 0.45;

export interface Gait {
  /** Metres into the ping-pong walk. */
  readonly travelled: number;
  readonly pace: number;
  readonly yaw: number;
  readonly turnRate: number;
  /** Seconds left standing at the end of the path. */
  readonly restS: number;
  readonly turning: boolean;
}

export interface GaitInput {
  readonly dtS: number;
  /** Stand still (somebody is being greeted). */
  readonly hold: boolean;
  /** Somebody is in the way: stop at once. */
  readonly blocked: boolean;
  /** Face this way while holding. */
  readonly faceYaw: number | null;
  /** Stand a while at the ends of the path. Not before the player has moved: nobody lingers in the arrival view. */
  readonly mayRest: boolean;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const toward = (from: number, to: number, step: number) => from + clamp(to - from, -step, step);

function lengthOf(path: Path): number {
  return path.slice(1).reduce((sum, [x, z], i) => sum + Math.hypot(x - path[i][0], z - path[i][1]), 0);
}

/** Heading of the ping-pong walk `travelled` metres in. */
export function pathHeading(path: Path, travelled: number, length = lengthOf(path)): number {
  const cycle = travelled % (2 * length);
  const back = cycle >= length;
  let along = back ? 2 * length - cycle : cycle;
  for (let i = 1; i < path.length; i++) {
    const dx = path[i][0] - path[i - 1][0];
    const dz = path[i][1] - path[i - 1][1];
    const segment = Math.hypot(dx, dz);
    if (along <= segment || i === path.length - 1) return back ? Math.atan2(-dx, -dz) : Math.atan2(dx, dz);
    along -= segment;
  }
  return 0;
}

const walks = (plan: GaitPlan) => plan.speed > 0 && plan.path.length > 1;

export function startGait(plan: GaitPlan): Gait {
  return Object.freeze({
    travelled: plan.offset,
    pace: walks(plan) ? plan.speed : 0,
    yaw: walks(plan) ? pathHeading(plan.path, plan.offset) : plan.yaw ?? 0,
    turnRate: 0,
    restS: 0,
    turning: false,
  });
}

/** Rests differ from lap to lap and between walkers, so the square never moves in step. */
const restAfter = (lap: number, plan: GaitPlan) => REST_MIN_S + REST_SPREAD_S * Math.abs(Math.sin(lap * 12.9898 + plan.offset * 4.1));

function turnToward(state: Gait, target: number, deadBand: number, dtS: number): Pick<Gait, "yaw" | "turnRate" | "turning"> {
  const off = wrap(target - state.yaw);
  const turning = Math.abs(off) > (state.turning ? BODY_FACED_RAD : deadBand);
  const wanted = turning ? clamp(off * TURN_GAIN, -TURN_RATE, TURN_RATE) : 0;
  const turnRate = toward(state.turnRate, wanted, TURN_ACCEL * dtS);
  return { yaw: state.yaw + turnRate * dtS, turnRate, turning };
}

export function stepGait(state: Gait, plan: GaitPlan, input: GaitInput): Gait {
  const { dtS } = input;
  if (!walks(plan)) {
    const target = input.faceYaw ?? plan.yaw ?? 0;
    return { ...state, ...turnToward(state, target, input.faceYaw === null ? BODY_FACED_RAD : BODY_TURN_RAD, dtS) };
  }
  const length = lengthOf(plan.path);
  const heading = pathHeading(plan.path, state.travelled + (state.pace === 0 || state.restS > 0 ? AHEAD_M : 0), length);
  const target = input.hold && input.faceYaw !== null ? input.faceYaw : heading;
  const resting = state.restS > 0 && !input.hold;
  const turn = turnToward(state, resting ? state.yaw : target, input.hold ? BODY_TURN_RAD : 0.02, dtS);

  // At an end exactly, a whole length is ahead again (the remainder may round either way).
  const toEnd = length - (state.travelled % length);
  const left = toEnd < AT_END_M ? length : toEnd;
  const facing = Math.abs(wrap(heading - state.yaw)) < SET_OFF_RAD;
  const mayWalk = !input.hold && !resting && (facing || state.pace > 0);
  const wanted = mayWalk ? Math.min(plan.speed, Math.sqrt(2 * BRAKE * left)) : 0;
  const slowing = wanted < state.pace;
  const brake = input.blocked ? HARD_BRAKE : BRAKE * 1.05;
  const pace = toward(state.pace, wanted, (slowing ? brake : ACCEL) * dtS);

  const step = resting ? 0 : Math.min(pace * dtS, left);
  if (mayWalk && left - step < ARRIVED_M) {
    const lap = Math.round((state.travelled + left) / length);
    return { ...state, ...turn, travelled: lap * length, pace, restS: input.mayRest ? restAfter(lap, plan) : 0 };
  }
  return { ...turn, travelled: state.travelled + step, pace, restS: Math.max(0, state.restS - dtS) };
}

export interface ClipMix {
  readonly idle: number;
  readonly walk: number;
  readonly gesture: number;
  /** Playback rate of the walk clip. */
  readonly walkRate: number;
}

/** How much of each clip makes up the pose. A short stride at a low pace, never a sliding foot. */
export function clipMix(gait: Gait, speed: number, clipSpeed: number, gesture: number): ClipMix {
  const stride = speed > 0 ? Math.sqrt(Math.min(1, gait.pace / speed)) : 0;
  const stepping = STEP_ROUND_WEIGHT * Math.min(1, Math.abs(gait.turnRate) / (TURN_RATE / 2));
  const walk = Math.max(stride, stepping);
  const walkRate = stride >= stepping && stride > 0 ? gait.pace / (clipSpeed * stride) : STEP_ROUND_RATE;
  const shown = gesture * (1 - walk);
  return { idle: 1 - walk - shown, walk, gesture: shown, walkRate };
}

/** Weight of a gesture `clipS` long, made once every `everyS` seconds. */
export function gestureWeight(timeS: number, clipS: number, everyS: number): number {
  const t = timeS % everyS;
  if (t < 0 || t > clipS) return 0;
  const edge = clamp(Math.min(t, clipS - t) / GESTURE_FADE_S, 0, 1);
  return edge * edge * (3 - 2 * edge);
}

/** Seconds between two gestures of somebody chatting, and after a greeting (once per visit). */
const CHAT_EVERY_S = 9;
const GREET_EVERY_S = 1000;

export interface GestureCue {
  /** Its plan has it talking. */
  readonly talks: boolean;
  /** It stops for the player and greets them; the others talk for as long as their plan says. */
  readonly polite: boolean;
  /** It is with the player now. */
  readonly attending: boolean;
  /** The figure's own clock, and seconds since its greeting began (negative: not yet, Infinity: never). */
  readonly livedS: number;
  readonly greetedS: number;
  readonly clipS: number;
}

/** How much gesture a figure should show now. */
export function gestureWanted({ talks, polite, attending, livedS, greetedS, clipS }: GestureCue): number {
  if (!polite) return talks ? 1 : 0;
  const chatting = talks && !attending ? gestureWeight(livedS, clipS, CHAT_EVERY_S) : 0;
  const greeting = greetedS >= 0 && Number.isFinite(greetedS) ? gestureWeight(greetedS, clipS, GREET_EVERY_S) : 0;
  return Math.max(chatting, greeting);
}

/** The shown gesture on its way to the wanted one: a chat that is broken off never snaps. */
export const easeGesture = (shown: number, wanted: number, dtS: number): number => toward(shown, wanted, dtS / GESTURE_FADE_S);
