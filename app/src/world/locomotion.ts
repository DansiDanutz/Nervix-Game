/**
 * Locomotion (C7): the idle / walk / run state machine behind the skinned K1 avatar.
 * Pure and immutable; world3d/SkinnedAvatar.tsx drives a three.js AnimationMixer from it.
 *
 * Input is a position sample per frame ({x, z, tMs}: playerState.ref.current for the local
 * player, an interpolated pose for a remote one). Ground speed is derived from consecutive
 * samples and smoothed, so a single jittery frame never flips the clip. The discrete state has
 * hysteresis on both thresholds; the clip weights blend continuously by speed and always sum to 1.
 * The avatar turns toward the direction it moves along the shortest arc, with a rate cap.
 *
 * Reference speeds are the CT1 controller's (input/movement.ts): walk 4.2 m/s, Shift run x1.7.
 * They are repeated here because this module has no runtime imports (unit-tested with Node type
 * stripping); locomotion.test.ts asserts they stay equal to the controller's.
 */

export type LocomotionState = "idle" | "walk" | "run";

/** CT1 walking speed, m/s (input/movement.ts WALK_SPEED). */
export const WALK_SPEED = 4.2;
/** CT1 Shift multiplier (input/movement.ts RUN_MULTIPLIER). */
const RUN_MULTIPLIER = 1.7;
/** CT1 running speed, m/s (groundSpeed(true)). */
export const RUN_SPEED = WALK_SPEED * RUN_MULTIPLIER;
/** A step faster than this is a teleport or door transition (player/playerState.ts). */
export const MAX_GROUND_SPEED = 20;

/** Ground speed the K1 clips were authored at (kits/k1/manifest.json clips[].speed_mps): at this
 * speed and playback rate 1 a planted foot moves backward exactly as fast as the body moves on
 * (blender/scripts/k1_anim.py _gait; k1Gait.test.ts measures it from the GLB). */
export const WALK_CLIP_SPEED = 1.4;
export const RUN_CLIP_SPEED = 3.6;
/** Playback clamp: limits foot slide without turning the stride into a blur. */
export const MIN_PLAYBACK_RATE = 0.5;
/** Run clamp (7.14 / 3.6 = 1.98 at RUN_SPEED, so run never clamps at its own speed). */
export const MAX_PLAYBACK_RATE = 2;
/**
 * Walk clamp. Past it the walk would scurry (CT1's 4.2 m/s is three walk strides a second), so the
 * gait hands over to the run clip instead: walk plays alone up to WALK_TOP_SPEED, blends into run
 * up to RUN_CLIP_SPEED, and run carries every faster speed, CT1 walking (4.2) and running (7.14)
 * included, at a rate that keeps its planted foot still.
 */
export const WALK_MAX_PLAYBACK_RATE = 1.3;
/** Fastest ground speed the walk clip covers without sliding (1.82 m/s). */
export const WALK_TOP_SPEED = WALK_CLIP_SPEED * WALK_MAX_PLAYBACK_RATE;

/** Walk starts above this smoothed speed (m/s)... */
export const IDLE_EXIT_SPEED = 0.8;
/** ...and stops only below this one, so a slow drift never flickers between clips. */
export const IDLE_ENTER_SPEED = 0.4;
/** Half way through the walk-to-run blend, with RUN_HYSTERESIS either side. */
const RUN_MIDPOINT = (WALK_TOP_SPEED + RUN_CLIP_SPEED) / 2;
const RUN_HYSTERESIS = 0.25;
export const RUN_ENTER_SPEED = RUN_MIDPOINT + RUN_HYSTERESIS;
export const RUN_EXIT_SPEED = RUN_MIDPOINT - RUN_HYSTERESIS;

/** Exponential approach rate of the smoothed speed, per second (95% in about 0.37 s). */
export const SPEED_SMOOTHING_RATE = 8;
/** Exponential approach rate of the facing toward the travel direction, per second. */
export const TURN_SMOOTHING_RATE = 12;
/** Fastest turn the avatar shows, radians per second. */
export const TURN_MAX_RATE = 9;
/** Smallest step (m) that defines a travel direction; below it the heading holds. */
export const HEADING_MIN_STEP = 0.002;
/**
 * Longest step (s) the smoothing integrates; a longer gap between samples re-syncs instead.
 * The local player stamps samples in simulated time, at most input/movement.ts MAX_CATCH_UP_MS
 * (0.25 s) per frame: this leaves one MAX_FRAME_DELTA (0.05 s) of headroom over it, so a full
 * catch-up frame (whose float sum can exceed 0.25 s) is always integrated, at any frame rate.
 * locomotion.test.ts asserts the relation.
 */
export const MAX_SMOOTH_STEP_S = 0.3;

const MS_PER_S = 1000;

export interface LocomotionSample {
  readonly x: number;
  readonly z: number;
  readonly tMs: number;
}

export interface ClipWeights {
  readonly idle: number;
  readonly walk: number;
  readonly run: number;
}

export type ClipRates = ClipWeights;

export interface Locomotion {
  readonly state: LocomotionState;
  /** Smoothed ground speed, m/s. */
  readonly speed: number;
  /** Displayed rotation.y (0 faces +z, the K1 forward). */
  readonly heading: number;
  /** Direction of travel the heading turns toward. */
  readonly targetHeading: number;
  readonly last: LocomotionSample | null;
  readonly weights: ClipWeights;
  readonly rates: ClipRates;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finiteSpeed = (s: number) => (Number.isFinite(s) && s > 0 ? s : 0);

/** Wraps an angle into (-pi, pi]. */
function wrapAngle(a: number): number {
  const turn = Math.PI * 2;
  const wrapped = a - turn * Math.floor((a + Math.PI) / turn);
  return wrapped === -Math.PI ? Math.PI : wrapped;
}

export function nextState(state: LocomotionState, speed: number): LocomotionState {
  const s = finiteSpeed(speed);
  if (state === "idle") return s > RUN_ENTER_SPEED ? "run" : s > IDLE_EXIT_SPEED ? "walk" : "idle";
  if (s < IDLE_ENTER_SPEED) return "idle";
  if (state === "walk") return s > RUN_ENTER_SPEED ? "run" : "walk";
  return s < RUN_EXIT_SPEED ? "walk" : "run";
}

/**
 * How a body's gait clips map onto ground speed: the speed each clip was authored at, where walk
 * hands over to run, and the playback clamps. K1_GAIT is the K1 kit's; heroGait() builds one from a
 * hero's measured clip speeds (kits/av2/manifest.json).
 */
export interface GaitProfile {
  readonly walkClipSpeed: number;
  readonly runClipSpeed: number;
  /** Walk plays alone from walkClipSpeed up to here, then blends into run... */
  readonly blendStart: number;
  /** ...which plays alone from here up. */
  readonly blendEnd: number;
  readonly walkMaxRate: number;
  readonly runMaxRate: number;
}

export const K1_GAIT: GaitProfile = Object.freeze({
  walkClipSpeed: WALK_CLIP_SPEED,
  runClipSpeed: RUN_CLIP_SPEED,
  blendStart: WALK_TOP_SPEED,
  blendEnd: RUN_CLIP_SPEED,
  walkMaxRate: WALK_MAX_PLAYBACK_RATE,
  runMaxRate: MAX_PLAYBACK_RATE,
});

/** Narrowest walk -> run blend a hero gets (m/s), so a jog barely faster than the walk still eases in. */
export const HERO_BLEND_WIDTH = 0.5;

/**
 * A hero's gait from its clips' authored ground speeds. Walk blends into run from the walk clamp (or
 * the run's own speed, if lower) over at least HERO_BLEND_WIDTH. The rate clamps sit where each clip
 * stops carrying weight (walk) or past any legal ground speed (run), so playback always follows the
 * stride: the planted foot never slides. The Rodin jog is barely faster than its walk, so CT1's
 * 4.2 m/s and 7.14 m/s play it at about 2.1x and 3.6x.
 */
export function heroGait(walkClipSpeed: number, runClipSpeed: number, runDurationS?: number): GaitProfile {
  const valid = (v: number) => Number.isFinite(v) && v > 0;
  if (!valid(walkClipSpeed) || !valid(runClipSpeed)) throw new Error("hero gait: clip speeds must be finite and > 0");
  if (runDurationS !== undefined && !valid(runDurationS)) throw new Error("hero gait: the run clip length must be finite and > 0");
  const blendStart = Math.min(walkClipSpeed * WALK_MAX_PLAYBACK_RATE, runClipSpeed);
  const blendEnd = Math.max(runClipSpeed, blendStart + HERO_BLEND_WIDTH);
  return Object.freeze({
    walkClipSpeed,
    runClipSpeed,
    blendStart,
    blendEnd,
    walkMaxRate: blendEnd / walkClipSpeed,
    runMaxRate: runMaxRate(runClipSpeed, runDurationS),
  });
}

/** Most gait cycles a second a hero's run may play (a left + right stride): a sprint cadence, never a blur. */
export const HERO_MAX_RUN_CYCLES_PER_S = 1.7;

/**
 * Run playback ceiling. Without the clip length it follows the stride to any legal ground speed (no
 * slide). With it, the ceiling also holds the cadence at HERO_MAX_RUN_CYCLES_PER_S: past that speed
 * the planted foot slides a little instead of the legs spinning faster.
 */
function runMaxRate(runClipSpeed: number, runDurationS: number | undefined): number {
  const followsStride = Math.max(MAX_PLAYBACK_RATE, MAX_GROUND_SPEED / runClipSpeed);
  return runDurationS === undefined ? followsStride : Math.min(followsStride, HERO_MAX_RUN_CYCLES_PER_S * runDurationS);
}

/**
 * idle -> walk over 0..walkClipSpeed, walk alone up to blendStart, walk -> run over
 * blendStart..blendEnd, run alone above it (for K1: CT1 walking and running both run).
 */
export function clipWeights(speed: number, gait: GaitProfile = K1_GAIT): ClipWeights {
  const s = finiteSpeed(speed);
  if (s < gait.walkClipSpeed) {
    const t = s / gait.walkClipSpeed;
    return Object.freeze({ idle: 1 - t, walk: t, run: 0 });
  }
  const t = clamp((s - gait.blendStart) / (gait.blendEnd - gait.blendStart), 0, 1);
  return Object.freeze({ idle: 0, walk: 1 - t, run: t });
}

/** Clip playback rates: walk and run follow ground speed inside the playback clamp. */
export function clipRates(speed: number, gait: GaitProfile = K1_GAIT): ClipRates {
  const s = finiteSpeed(speed);
  return Object.freeze({
    idle: 1,
    walk: clamp(s / gait.walkClipSpeed, MIN_PLAYBACK_RATE, gait.walkMaxRate),
    run: clamp(s / gait.runClipSpeed, MIN_PLAYBACK_RATE, gait.runMaxRate),
  });
}

/** Clip lengths in seconds (AnimationClip.duration). */
export interface GaitDurations {
  readonly walk: number;
  readonly run: number;
}

const cyclesPerS = (rate: number, durationS: number) => (durationS > 0 && Number.isFinite(durationS) ? rate / durationS : 0);

/**
 * Gait cycles per second for the shared walk/run phase: each clip's cycle rate (playback rate over
 * clip length) weighted by its share of the walk + run blend. Driving both clips from one normalised
 * phase keeps the legs in step while walk and run are mixed (4.2..7.14 m/s).
 */
export function gaitCycleRate(weights: ClipWeights, rates: ClipRates, durations: GaitDurations): number {
  const walk = cyclesPerS(rates.walk, durations.walk);
  const run = cyclesPerS(rates.run, durations.run);
  const share = weights.walk + weights.run;
  if (share <= 0) return walk;
  return (weights.walk * walk + weights.run * run) / share;
}

/** Advances a normalised gait phase in [0, 1). Invalid or negative steps leave it unchanged. */
export function advanceGaitPhase(phase: number, dtS: number, cycleRate: number): number {
  const step = dtS * cycleRate;
  if (!Number.isFinite(step) || step < 0) return phase;
  const next = (phase + step) % 1;
  return next < 0 ? next + 1 : next;
}

/** One smoothing step from `current` toward `target` along the shortest arc, rate-capped. */
export function turnToward(current: number, target: number, dtS: number): number {
  const diff = wrapAngle(target - current);
  if (diff === 0) return current;
  const eased = diff * (1 - Math.exp(-TURN_SMOOTHING_RATE * dtS));
  const cap = TURN_MAX_RATE * dtS;
  return wrapAngle(current + clamp(eased, -cap, cap));
}

function build(state: LocomotionState, speed: number, heading: number, targetHeading: number, last: LocomotionSample | null): Locomotion {
  return Object.freeze({ state, speed, heading, targetHeading, last, weights: clipWeights(speed), rates: clipRates(speed) });
}

export function createLocomotion(heading = 0): Locomotion {
  return build("idle", 0, heading, heading, null);
}

const validSample = (s: LocomotionSample) => [s.x, s.z, s.tMs].every(Number.isFinite);

/** Advances the machine by one position sample. Stale or invalid samples return `prev` unchanged. */
export function stepLocomotion(prev: Locomotion, sample: LocomotionSample): Locomotion {
  if (!validSample(sample)) return prev;
  const last = prev.last;
  const frozen = Object.freeze({ x: sample.x, z: sample.z, tMs: sample.tMs });
  if (!last) return build(prev.state, prev.speed, prev.heading, prev.targetHeading, frozen);
  const dtS = (sample.tMs - last.tMs) / MS_PER_S;
  if (dtS <= 0) return prev;
  // A long gap (the first sample after mount, a stalled tab) says nothing about the motion between
  // its ends: re-sync from the new sample, keeping the current speed and facing.
  if (dtS > MAX_SMOOTH_STEP_S) return build(prev.state, prev.speed, prev.heading, prev.targetHeading, frozen);
  const dx = sample.x - last.x;
  const dz = sample.z - last.z;
  const moved = Math.hypot(dx, dz);
  const raw = moved / dtS;
  if (raw > MAX_GROUND_SPEED) return build("idle", 0, prev.heading, prev.heading, frozen);
  const step = Math.min(dtS, MAX_SMOOTH_STEP_S);
  const speed = prev.speed + (raw - prev.speed) * (1 - Math.exp(-SPEED_SMOOTHING_RATE * step));
  const targetHeading = moved > HEADING_MIN_STEP ? Math.atan2(dx, dz) : prev.targetHeading;
  const heading = turnToward(prev.heading, targetHeading, step);
  return build(nextState(prev.state, speed), speed, heading, targetHeading, frozen);
}

/* ---- Instanced crowd gait --------------------------------------------------
 * The mid-distance remote crowd is drawn from figures baked at a few poses (world3d/crowdFigure.ts):
 * idle, then evenly spaced frames of the walk and run cycles. Each player advances its own
 * normalised phase at the clip's cycle rate for its ground speed, and draws the nearest-below frame.
 */

export type GaitClip = "idle" | "walk" | "run";

/** Baked frames per cycle (walk and run each carry two steps per cycle). */
export const CROWD_GAIT_FRAMES: Readonly<Record<"walk" | "run", number>> = Object.freeze({ walk: 6, run: 4 });

export interface CrowdPose {
  readonly clip: GaitClip;
  /** Normalised clip time, 0..1. */
  readonly at: number;
}

const framesOf = (clip: "walk" | "run") =>
  Array.from({ length: CROWD_GAIT_FRAMES[clip] }, (_, i) => Object.freeze({ clip, at: i / CROWD_GAIT_FRAMES[clip] }));

/** Every baked crowd pose: idle first, then the walk frames, then the run frames. */
export const CROWD_POSES: readonly CrowdPose[] = Object.freeze([Object.freeze({ clip: "idle" as const, at: 0 }), ...framesOf("walk"), ...framesOf("run")]);

/** The clip that dominates the locomotion blend at this speed (idle below the walk's half weight). */
export function crowdGaitClip(speed: number): GaitClip {
  const w = clipWeights(speed);
  if (w.run > w.walk) return "run";
  return w.walk > w.idle ? "walk" : "idle";
}

/** Index into CROWD_POSES for a player at `speed` and gait phase `phase` (0..1). */
export function crowdPoseIndex(speed: number, phase: number): number {
  const clip = crowdGaitClip(speed);
  if (clip === "idle") return 0;
  const frames = CROWD_GAIT_FRAMES[clip];
  const frame = Math.min(frames - 1, Math.max(0, Math.floor((Number.isFinite(phase) ? phase : 0) * frames)));
  return 1 + (clip === "run" ? CROWD_GAIT_FRAMES.walk : 0) + frame;
}

/** Each listed player's phase one step on; players not listed are dropped. Never mutates `prev`. */
export function advanceCrowdPhases(
  prev: ReadonlyMap<string, number>,
  players: readonly { readonly id: string; readonly speed: number }[],
  dtS: number,
  durations: GaitDurations,
): ReadonlyMap<string, number> {
  const next = new Map<string, number>();
  for (const { id, speed } of players) {
    const clip = crowdGaitClip(speed);
    const phase = prev.get(id) ?? 0;
    const rate = clip === "idle" ? 0 : cyclesPerS(clipRates(speed)[clip], durations[clip]);
    next.set(id, advanceGaitPhase(phase, dtS, rate));
  }
  return next;
}
