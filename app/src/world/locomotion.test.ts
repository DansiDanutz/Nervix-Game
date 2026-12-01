import test from "node:test";
import assert from "node:assert/strict";
import {
  IDLE_ENTER_SPEED, IDLE_EXIT_SPEED, MAX_GROUND_SPEED, MAX_PLAYBACK_RATE, MIN_PLAYBACK_RATE, RUN_ENTER_SPEED, RUN_EXIT_SPEED,
  HERO_BLEND_WIDTH, K1_GAIT, heroGait, MAX_SMOOTH_STEP_S, RUN_CLIP_SPEED, RUN_SPEED, TURN_MAX_RATE, WALK_CLIP_SPEED, WALK_MAX_PLAYBACK_RATE, WALK_SPEED, WALK_TOP_SPEED, CROWD_GAIT_FRAMES, CROWD_POSES, advanceCrowdPhases, advanceGaitPhase, clipRates, crowdGaitClip, crowdPoseIndex, gaitCycleRate, clipWeights, createLocomotion, nextState, stepLocomotion, turnToward,
  type Locomotion, type LocomotionSample,
} from "./locomotion.ts";
import { MAX_CATCH_UP_MS, MAX_FRAME_DELTA, RUN_MULTIPLIER, WALK_SPEED as CT1_WALK_SPEED, driveClock, groundSpeed } from "../input/movement.ts";
import { MAX_GROUND_SPEED as PLAYER_MAX_GROUND_SPEED } from "../player/playerState.ts";
import { readFileSync } from "node:fs";
import { heroClipSpeeds, parseHeroKit } from "./heroKit.ts";

const FRAME_MS = 1000 / 60;
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

/** Feed `frames` samples moving along +z at `speed` m/s, starting from `loco`. */
function drive(loco: Locomotion, speed: number, frames: number, dir: { x: number; z: number } = { x: 0, z: 1 }): Locomotion {
  let current = loco;
  for (let i = 0; i < frames; i += 1) {
    const last = current.last ?? { x: 0, z: 0, tMs: 0 };
    const step = (speed * FRAME_MS) / 1000;
    const sample: LocomotionSample = { x: last.x + dir.x * step, z: last.z + dir.z * step, tMs: last.tMs + FRAME_MS };
    current = stepLocomotion(current, sample);
  }
  return current;
}

const started = () => stepLocomotion(createLocomotion(), { x: 0, z: 0, tMs: 0 });
const sum = (w: { idle: number; walk: number; run: number }) => w.idle + w.walk + w.run;

test("reference speeds match the CT1 controller (walk, Shift run) and the playerState teleport cap", () => {
  assert.equal(WALK_SPEED, CT1_WALK_SPEED);
  assert.equal(RUN_SPEED, groundSpeed(true));
  assert.equal(RUN_SPEED, CT1_WALK_SPEED * RUN_MULTIPLIER);
  assert.equal(MAX_GROUND_SPEED, PLAYER_MAX_GROUND_SPEED);
});

test("thresholds are ordered with hysteresis: idle < walk < run, each band has a gap", () => {
  assert.ok(0 < IDLE_ENTER_SPEED && IDLE_ENTER_SPEED < IDLE_EXIT_SPEED && IDLE_EXIT_SPEED < WALK_CLIP_SPEED);
  assert.ok(WALK_CLIP_SPEED < WALK_TOP_SPEED && WALK_TOP_SPEED < RUN_EXIT_SPEED);
  assert.ok(RUN_EXIT_SPEED < RUN_ENTER_SPEED && RUN_ENTER_SPEED < RUN_CLIP_SPEED && RUN_CLIP_SPEED < WALK_SPEED);
});

test("nextState: walk starts above IDLE_EXIT and stops only below IDLE_ENTER", () => {
  assert.equal(nextState("idle", IDLE_EXIT_SPEED - 0.01), "idle");
  assert.equal(nextState("idle", IDLE_EXIT_SPEED + 0.01), "walk");
  assert.equal(nextState("walk", IDLE_ENTER_SPEED + 0.01), "walk");
  assert.equal(nextState("walk", IDLE_ENTER_SPEED - 0.01), "idle");
});

test("nextState: run starts above RUN_ENTER and drops back only below RUN_EXIT", () => {
  assert.equal(nextState("walk", RUN_ENTER_SPEED - 0.01), "walk");
  assert.equal(nextState("walk", RUN_ENTER_SPEED + 0.01), "run");
  assert.equal(nextState("run", RUN_EXIT_SPEED + 0.01), "run");
  assert.equal(nextState("run", RUN_EXIT_SPEED - 0.01), "walk");
  assert.equal(nextState("run", 0), "idle");
  assert.equal(nextState("idle", RUN_SPEED), "run");
});

test("clipWeights: pure clips at rest, at the walk clip's speed and from the run clip's speed up; always sum to 1", () => {
  assert.deepEqual(clipWeights(0), { idle: 1, walk: 0, run: 0 });
  assert.deepEqual(clipWeights(WALK_CLIP_SPEED), { idle: 0, walk: 1, run: 0 });
  assert.deepEqual(clipWeights(WALK_TOP_SPEED), { idle: 0, walk: 1, run: 0 });
  assert.deepEqual(clipWeights(RUN_CLIP_SPEED), { idle: 0, walk: 0, run: 1 });
  assert.deepEqual(clipWeights(WALK_SPEED), { idle: 0, walk: 0, run: 1 }, "CT1 walking (4.2 m/s) is a jog: the run clip");
  assert.deepEqual(clipWeights(RUN_SPEED), { idle: 0, walk: 0, run: 1 });
  assert.deepEqual(clipWeights(RUN_SPEED * 2), { idle: 0, walk: 0, run: 1 });
  for (const s of [0.1, 1, 2.1, 3.9, 4.5, 5.67, 6.9, -3, Number.NaN]) {
    const w = clipWeights(s);
    assert.ok(Math.abs(sum(w) - 1) < 1e-9, `sum at ${s}`);
    assert.ok(Object.isFrozen(w));
  }
});

test("clipWeights blends linearly between neighbouring clips", () => {
  const half = clipWeights(WALK_CLIP_SPEED / 2);
  assert.ok(Math.abs(half.idle - 0.5) < 1e-9 && Math.abs(half.walk - 0.5) < 1e-9 && half.run === 0);
  const mid = clipWeights((WALK_TOP_SPEED + RUN_CLIP_SPEED) / 2);
  assert.ok(mid.idle === 0 && Math.abs(mid.walk - 0.5) < 1e-9 && Math.abs(mid.run - 0.5) < 1e-9);
});

test("clipRates: idle plays at 1; walk and run scale with speed inside the playback clamp", () => {
  const rest = clipRates(0);
  assert.equal(rest.idle, 1);
  assert.equal(rest.walk, MIN_PLAYBACK_RATE);
  assert.equal(rest.run, MIN_PLAYBACK_RATE);
  const fast = clipRates(RUN_SPEED * 3);
  assert.equal(fast.walk, WALK_MAX_PLAYBACK_RATE);
  assert.equal(fast.run, MAX_PLAYBACK_RATE);
  assert.ok(clipRates(1).walk < clipRates(1.5).walk, "walk speeds up with ground speed");
  assert.ok(clipRates(4).run < clipRates(5).run, "run speeds up with ground speed");
  assert.ok(Object.isFrozen(rest));
});

test("turnToward: shortest arc, capped at TURN_MAX_RATE, settles on the target", () => {
  const nearPi = turnToward(3.0, -3.0, 1 / 60);
  assert.ok(nearPi > 3.0, "turns through +pi, not the long way round");
  const capped = turnToward(0, 3, 1 / 60);
  assert.ok(capped > 0 && capped <= TURN_MAX_RATE / 60 + 1e-9);
  let yaw = 0;
  for (let i = 0; i < 120; i += 1) yaw = turnToward(yaw, 1.5, 1 / 60);
  assert.ok(Math.abs(yaw - 1.5) < 1e-3, `settled at ${yaw}`);
  assert.equal(turnToward(0.4, 0.4, 1 / 60), 0.4);
});

test("starts idle with full idle weight and the given heading", () => {
  const loco = createLocomotion(1.2);
  assert.equal(loco.state, "idle");
  assert.equal(loco.heading, 1.2);
  assert.deepEqual(loco.weights, { idle: 1, walk: 0, run: 0 });
  assert.ok(Object.isFrozen(loco));
});

test("a pedestrian at the walk clip's speed walks; holding W (4.2 m/s) jogs on the run clip; Shift+W runs", () => {
  const strolling = drive(started(), WALK_CLIP_SPEED, 60);
  assert.equal(strolling.state, "walk");
  assert.ok(strolling.weights.walk > 0.9, `walk weight ${strolling.weights.walk}`);
  const walking = drive(started(), WALK_SPEED, 30);
  assert.equal(walking.state, "run");
  assert.ok(walking.weights.run > 0.9, `run weight ${walking.weights.run}`);
  const running = drive(walking, RUN_SPEED, 30);
  assert.equal(running.state, "run");
  assert.ok(running.weights.run > 0.9, `run weight ${running.weights.run}`);
});

test("speed is smoothed: one frame of walking does not jump to full walk", () => {
  const one = drive(started(), WALK_SPEED, 1);
  assert.ok(one.speed > 0 && one.speed < WALK_SPEED / 2, `speed ${one.speed}`);
  assert.equal(one.state, "idle");
});

test("releasing W returns to idle", () => {
  const stopped = drive(drive(started(), WALK_SPEED, 30), 0, 40);
  assert.equal(stopped.state, "idle");
  assert.ok(stopped.weights.idle > 0.95);
});

test("heading follows the movement direction smoothly and holds when stopped", () => {
  const east = drive(started(), WALK_SPEED, 60, { x: 1, z: 0 });
  assert.ok(Math.abs(east.targetHeading - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(east.heading - Math.PI / 2) < 1e-3);
  const firstFrame = drive(started(), WALK_SPEED, 1, { x: 1, z: 0 });
  assert.ok(firstFrame.heading > 0 && firstFrame.heading < Math.PI / 2, "turns over several frames");
  const held = drive(east, 0, 30);
  assert.ok(Math.abs(held.targetHeading - Math.PI / 2) < 1e-9, "standing still keeps the last heading");
});

test("a teleport (door transition) reads as idle, never a one-frame run burst", () => {
  const walking = drive(started(), WALK_SPEED, 30);
  const last = walking.last as LocomotionSample;
  const jumped = stepLocomotion(walking, { x: last.x + 40, z: last.z, tMs: last.tMs + FRAME_MS });
  assert.equal(jumped.speed, 0);
  assert.equal(jumped.state, "idle");
  assert.equal(jumped.heading, walking.heading, "a teleport does not spin the avatar");
});

test("a sample after a long gap re-syncs: the spawn after a stale first sample never walks or turns the avatar", () => {
  // The local player mounts on playerState's initial sample (0, 0, tMs 0) and the next one is the
  // street spawn seconds later: 19 m over ~5 s once read as a 3.8 m/s walk that turned the avatar
  // toward +x, to face the camera on arrival.
  const spawnHeading = -Math.PI / 2;
  const mounted = stepLocomotion(createLocomotion(spawnHeading), { x: 0, z: 0, tMs: 0 });
  const arrived = stepLocomotion(mounted, { x: 19, z: 0.6, tMs: 5000 });
  assert.equal(arrived.speed, 0);
  assert.equal(arrived.state, "idle");
  assert.equal(arrived.heading, spawnHeading, "the spawn heading holds");
  assert.equal(arrived.targetHeading, spawnHeading);
  assert.deepEqual(arrived.last, { x: 19, z: 0.6, tMs: 5000 }, "later steps are measured from the new sample");
  const walking = drive(arrived, WALK_CLIP_SPEED, 60, { x: -1, z: 0 });
  assert.equal(walking.state, "walk", "walking afterwards works as before");
});

test("a stalled tab (gap beyond MAX_SMOOTH_STEP_S) also re-syncs instead of reading the gap as one step", () => {
  const walking = drive(started(), WALK_SPEED, 30);
  const last = walking.last as LocomotionSample;
  const resumed = stepLocomotion(walking, { x: last.x + 0.5, z: last.z + 3, tMs: last.tMs + (MAX_SMOOTH_STEP_S * 1000 + 50) });
  assert.equal(resumed.speed, walking.speed, "speed carries over the gap unchanged");
  assert.equal(resumed.heading, walking.heading);
  assert.equal(resumed.state, walking.state);
});

test("the smoothing window has headroom over the controller's per-frame catch-up", () => {
  // The local player stamps samples in simulated time, at most MAX_CATCH_UP_MS per frame. A float sum
  // of a full catch-up can exceed 250 ms, so equality would drop every frame on a slow renderer.
  assert.ok(MAX_SMOOTH_STEP_S > MAX_CATCH_UP_MS / 1000);
  assert.ok(MAX_SMOOTH_STEP_S >= MAX_CATCH_UP_MS / 1000 + MAX_FRAME_DELTA - 1e-12);
});

test("a slow renderer (frames over 250 ms apart) still plays the gait from simulated-time samples", () => {
  // As the controller stamps them: simulated ms summed from the clock's steps, 1.05 m per 250 ms frame.
  const walkForward = { forward: 1, strafe: 0, turn: 0, run: false };
  const clock = driveClock(walkForward, 0);
  let sim = 0, z = 0;
  let loco = started();
  const states: string[] = [];
  for (const frameEnd of [700, 1433.3, 2190.7]) {
    clock.advance(frameEnd, (drive, dt) => {
      sim += dt * 1000;
      z += drive.forward * CT1_WALK_SPEED * dt;
    }, () => assert.fail());
    loco = stepLocomotion(loco, { x: 0, z, tMs: sim });
    states.push(loco.state);
  }
  close(z, 3 * 1.05);
  assert.equal(loco.state, "run", `states ${states.join(",")}`);
  assert.ok(loco.weights.run > loco.weights.walk && loco.weights.run > 0.5, `weights ${JSON.stringify(loco.weights)}`);
});

test("a 5 s gap between samples still re-syncs", () => {
  const walking = drive(started(), WALK_SPEED, 30);
  const last = walking.last as LocomotionSample;
  const resumed = stepLocomotion(walking, { x: last.x, z: last.z + 2, tMs: last.tMs + 5000 });
  assert.equal(resumed.speed, walking.speed);
  assert.equal(resumed.state, walking.state);
  assert.deepEqual(resumed.last, { x: last.x, z: last.z + 2, tMs: last.tMs + 5000 });
});

test("ignores stale or invalid samples and never mutates its input", () => {
  const walking = drive(started(), WALK_SPEED, 10);
  const last = walking.last as LocomotionSample;
  assert.equal(stepLocomotion(walking, { ...last }), walking, "same timestamp");
  assert.equal(stepLocomotion(walking, { ...last, tMs: last.tMs - 5 }), walking, "older timestamp");
  assert.equal(stepLocomotion(walking, { x: Number.NaN, z: 0, tMs: last.tMs + 16 }), walking);
  assert.ok(Object.isFrozen(walking) && Object.isFrozen(walking.weights) && Object.isFrozen(walking.rates));
});

test("a long stall does not overshoot the smoothing", () => {
  const walking = drive(started(), WALK_SPEED, 30);
  const last = walking.last as LocomotionSample;
  const after = stepLocomotion(walking, { x: last.x, z: last.z + WALK_SPEED * 5, tMs: last.tMs + 5000 });
  assert.ok(after.speed <= WALK_SPEED + 1e-9 && after.speed >= 0);
});

test("every steady speed is carried by one unclamped clip, so the stride covers the ground", () => {
  // Pedestrians (1.4 m/s) walk at rate 1; the walk never plays faster than 1.3x (no scurry).
  assert.equal(clipRates(WALK_CLIP_SPEED).walk, 1);
  assert.ok(Math.abs(clipRates(WALK_TOP_SPEED).walk * WALK_CLIP_SPEED - WALK_TOP_SPEED) < 1e-9, "walk unclamped up to its top speed");
  assert.equal(clipRates(WALK_SPEED).walk, WALK_MAX_PLAYBACK_RATE);
  // CT1 walking (4.2) is all run clip, unclamped: its stride speed equals the body speed.
  const jog = clipRates(WALK_SPEED).run;
  assert.ok(Math.abs(jog * RUN_CLIP_SPEED - WALK_SPEED) < 1e-9 && jog < MAX_PLAYBACK_RATE);
  const run = clipRates(RUN_SPEED).run;
  assert.ok(run < MAX_PLAYBACK_RATE && Math.abs(run * RUN_CLIP_SPEED - RUN_SPEED) < 1e-9, "run is unclamped at run speed too");
});

test("gaitCycleRate: walk and run share one phase, weighted by their blend", () => {
  const durations = { walk: 22 / 30, run: 0.6 };
  const walkOnly = gaitCycleRate(clipWeights(WALK_CLIP_SPEED), clipRates(WALK_CLIP_SPEED), durations);
  assert.ok(Math.abs(walkOnly - clipRates(WALK_CLIP_SPEED).walk / durations.walk) < 1e-9);
  const runOnly = gaitCycleRate(clipWeights(RUN_SPEED), clipRates(RUN_SPEED), durations);
  assert.ok(Math.abs(runOnly - clipRates(RUN_SPEED).run / durations.run) < 1e-9);
  const mid = (WALK_TOP_SPEED + RUN_CLIP_SPEED) / 2;
  const blended = gaitCycleRate(clipWeights(mid), clipRates(mid), durations);
  const w = clipWeights(mid);
  const r = clipRates(mid);
  const expected = (w.walk * (r.walk / durations.walk) + w.run * (r.run / durations.run)) / (w.walk + w.run);
  assert.ok(Math.abs(blended - expected) < 1e-9);
  // Slow walk (mostly idle) still advances the gait at the walk clip's own rate.
  const slow = gaitCycleRate(clipWeights(1), clipRates(1), durations);
  assert.ok(Math.abs(slow - clipRates(1).walk / durations.walk) < 1e-9);
  assert.equal(gaitCycleRate(clipWeights(0), clipRates(0), durations) > 0, true);
  assert.equal(gaitCycleRate(clipWeights(WALK_SPEED), clipRates(WALK_SPEED), { walk: 0, run: 0 }), 0);
});

test("advanceGaitPhase wraps into [0, 1) and ignores invalid steps", () => {
  assert.ok(Math.abs(advanceGaitPhase(0.25, 0.5, 1) - 0.75) < 1e-9);
  assert.ok(Math.abs(advanceGaitPhase(0.75, 0.5, 1) - 0.25) < 1e-9);
  assert.ok(Math.abs(advanceGaitPhase(0.5, 2.25, 1) - 0.75) < 1e-9);
  assert.equal(advanceGaitPhase(0.4, Number.NaN, 1), 0.4);
  assert.equal(advanceGaitPhase(0.4, -1, 1), 0.4);
  assert.equal(advanceGaitPhase(0.4, 0.1, Number.POSITIVE_INFINITY), 0.4);
});

test("crowd gait: idle standing, walk at a stroll, run from the walk-to-run midpoint on", () => {
  assert.equal(crowdGaitClip(0), "idle");
  assert.equal(crowdGaitClip(0.5), "idle");
  assert.equal(crowdGaitClip(WALK_CLIP_SPEED), "walk");
  assert.equal(crowdGaitClip(WALK_SPEED), "run");
  assert.equal(crowdGaitClip(RUN_SPEED), "run");
  assert.equal(crowdGaitClip(Number.NaN), "idle");
});

test("crowd poses: one idle frame, then evenly spaced walk and run frames, each picked by phase", () => {
  assert.deepEqual(CROWD_POSES[0], { clip: "idle", at: 0 });
  for (const clip of ["walk", "run"] as const) {
    const frames = CROWD_POSES.filter((p) => p.clip === clip);
    assert.equal(frames.length, CROWD_GAIT_FRAMES[clip]);
    frames.forEach((f, i) => close(f.at, i / frames.length));
  }
  assert.equal(crowdPoseIndex(0, 0.7), 0, "standing is the idle frame whatever the phase");
  const walk0 = crowdPoseIndex(WALK_CLIP_SPEED, 0);
  assert.deepEqual(CROWD_POSES[walk0], { clip: "walk", at: 0 });
  const walkLate = CROWD_POSES[crowdPoseIndex(WALK_CLIP_SPEED, 0.99)];
  assert.equal(walkLate.clip, "walk");
  close(walkLate.at, (CROWD_GAIT_FRAMES.walk - 1) / CROWD_GAIT_FRAMES.walk);
  assert.equal(CROWD_POSES[crowdPoseIndex(RUN_SPEED, 0.5)].clip, "run");
  assert.ok(Object.isFrozen(CROWD_POSES));
});

test("crowd phases advance at the clip's cycle rate per player, stand still when idle, drop players who left", () => {
  const durations = { walk: 22 / 30, run: 0.6 };
  const prev = new Map([["a", 0.1], ["gone", 0.5]]);
  const next = advanceCrowdPhases(prev, [{ id: "a", speed: WALK_CLIP_SPEED }, { id: "b", speed: 0 }], 0.1, durations);
  close(next.get("a")!, 0.1 + (0.1 * clipRates(WALK_CLIP_SPEED).walk) / durations.walk);
  assert.equal(next.get("b"), 0);
  assert.equal(next.has("gone"), false);
  assert.equal(prev.get("a"), 0.1, "input map untouched");
  const run = advanceCrowdPhases(new Map(), [{ id: "r", speed: WALK_SPEED }], 0.05, durations);
  close(run.get("r")!, (0.05 * clipRates(WALK_SPEED).run) / durations.run);
});

/* ---- AV2 hero gait: playback follows each hero clip's authored stride ------------------- */
const A13 = heroGait(1.7782, 1.9902);

test("K1_GAIT is the K1 profile the defaults use: clipWeights/clipRates are unchanged without a profile", () => {
  for (const s of [0, 0.6, WALK_CLIP_SPEED, 1.7, 2.5, 3.6, WALK_SPEED, RUN_SPEED]) {
    assert.deepEqual(clipWeights(s, K1_GAIT), clipWeights(s), `weights ${s}`);
    assert.deepEqual(clipRates(s, K1_GAIT), clipRates(s), `rates ${s}`);
  }
  assert.ok(Object.isFrozen(K1_GAIT));
});

test("heroGait: walk alone at its own speed, run alone from the blend end up, weights sum to 1", () => {
  assert.deepEqual(clipWeights(1.7782, A13), { idle: 0, walk: 1, run: 0 });
  assert.deepEqual(clipWeights(A13.blendEnd, A13), { idle: 0, walk: 0, run: 1 });
  assert.ok(A13.blendEnd - A13.blendStart >= HERO_BLEND_WIDTH - 1e-9);
  for (let s = 0; s < 9; s += 0.07) {
    const w = clipWeights(s, A13);
    assert.ok(Math.abs(w.idle + w.walk + w.run - 1) < 1e-9, `sum at ${s}`);
  }
  assert.ok(Object.isFrozen(A13));
});

test("heroGait: no foot slide. Wherever walk or run carries weight above the playback floor, rate x clip speed = ground speed", () => {
  for (let s = 0; s <= RUN_SPEED + 1; s += 0.05) {
    const w = clipWeights(s, A13);
    const r = clipRates(s, A13);
    if (w.walk > 0 && s >= MIN_PLAYBACK_RATE * A13.walkClipSpeed) assert.ok(Math.abs(r.walk * A13.walkClipSpeed - s) < 1e-9, `walk at ${s}`);
    if (w.run > 0 && s >= MIN_PLAYBACK_RATE * A13.runClipSpeed) assert.ok(Math.abs(r.run * A13.runClipSpeed - s) < 1e-9, `run at ${s}`);
  }
  // CT1 walking and running both play the jog at the rate its stride needs.
  assert.ok(Math.abs(clipRates(WALK_SPEED, A13).run - WALK_SPEED / 1.9902) < 1e-9);
  assert.ok(Math.abs(clipRates(RUN_SPEED, A13).run - RUN_SPEED / 1.9902) < 1e-9);
});

test("heroGait: a hero whose run is much faster than its walk blends like K1 (walk clamp, then run)", () => {
  const g = heroGait(1.4, 3.6);
  assert.equal(g.blendStart, WALK_TOP_SPEED);
  assert.equal(g.blendEnd, RUN_CLIP_SPEED);
  assert.deepEqual(clipWeights(2.5, g), clipWeights(2.5));
});

test("heroGait rejects speeds that are not positive and finite", () => {
  for (const [w, r] of [[0, 2], [2, 0], [Number.NaN, 2], [2, Infinity], [-1, 2]]) assert.throws(() => heroGait(w, r), /gait/);
});

/* ---- AV2 heroes as shipped (kits/av2/manifest.json): a real run at CT1's run speed ------------ */
const AV2_KIT = parseHeroKit(JSON.parse(readFileSync(new URL("../../public/kits/av2/manifest.json", import.meta.url), "utf8")));
/** A run at 7.14 m/s takes about 1.4-1.6 strides (left + right step) a second; 1.7 is the ceiling. */
const MAX_RUN_CYCLES_PER_S = 1.7;
/** CT1's default walking pace (4.2 m/s) is a brisk jog: no slower than this many cycles a second (about 120 steps/min). */
const MIN_RUN_CYCLES_PER_S = 1.0;
/** At the cadence cap the playback still covers at least this share of the ground speed (bounded foot slide). */
const MIN_RUN_STRIDE_SHARE = 0.92;
const BLEND_SCAN_STEP_MPS = 0.001;
/** Largest change of a weight, rate or cycle rate between neighbouring scan speeds (no jumps). */
const MAX_BLEND_STEP = 0.01;

const heroDurations = (hero: (typeof AV2_KIT.heroes)[number]) => {
  const d = (name: string) => hero.clips.find((c) => c.name === name)?.durationS ?? 0;
  return { walk: d("walk"), run: d("run") };
};

for (const hero of AV2_KIT.heroes) {
  const { walk, run } = heroClipSpeeds(hero);
  const durations = heroDurations(hero);
  const gait = heroGait(walk, run, durations.run);
  const cadence = (s: number) => gaitCycleRate(clipWeights(s, gait), clipRates(s, gait), durations);

  test(`${hero.id}: CT1 running (${RUN_SPEED.toFixed(2)} m/s) plays at most ${MAX_RUN_CYCLES_PER_S} gait cycles a second`, () => {
    assert.ok(cadence(RUN_SPEED) <= MAX_RUN_CYCLES_PER_S, `${cadence(RUN_SPEED).toFixed(3)} cycles/s`);
    assert.equal(clipWeights(RUN_SPEED, gait).run, 1, "run alone at CT1 running");
    const stride = (clipRates(RUN_SPEED, gait).run * run) / RUN_SPEED;
    assert.ok(stride >= MIN_RUN_STRIDE_SHARE && stride <= 1, `playback covers ${(stride * 100).toFixed(1)} % of the ground speed`);
  });

  test(`${hero.id}: CT1 walking (${WALK_SPEED} m/s) plays the run at a natural cadence (${MIN_RUN_CYCLES_PER_S}..${MAX_RUN_CYCLES_PER_S} cycles/s), not a slow-motion bound`, () => {
    assert.equal(clipWeights(WALK_SPEED, gait).run, 1, "run alone at CT1 walking");
    const c = cadence(WALK_SPEED);
    assert.ok(c >= MIN_RUN_CYCLES_PER_S && c <= MAX_RUN_CYCLES_PER_S, `${c.toFixed(3)} cycles/s`);
  });

  test(`${hero.id}: the run cadence never exceeds ${MAX_RUN_CYCLES_PER_S} cycles/s at any legal speed`, () => {
    for (let s = 0; s <= 20; s += 0.1) assert.ok(cadence(s) <= MAX_RUN_CYCLES_PER_S + 1e-9, `${cadence(s).toFixed(3)} cycles/s at ${s.toFixed(1)} m/s`);
  });

  test(`${hero.id}: weights, rates and cadence are continuous from standing to CT1 running`, () => {
    let prev = { w: clipWeights(0, gait), r: clipRates(0, gait), c: cadence(0) };
    for (let s = BLEND_SCAN_STEP_MPS; s <= RUN_SPEED; s += BLEND_SCAN_STEP_MPS) {
      const now = { w: clipWeights(s, gait), r: clipRates(s, gait), c: cadence(s) };
      for (const k of ["idle", "walk", "run"] as const) {
        assert.ok(Math.abs(now.w[k] - prev.w[k]) < MAX_BLEND_STEP, `${k} weight jumps at ${s.toFixed(3)} m/s`);
        assert.ok(Math.abs(now.r[k] - prev.r[k]) < MAX_BLEND_STEP, `${k} rate jumps at ${s.toFixed(3)} m/s`);
      }
      assert.ok(Math.abs(now.c - prev.c) < MAX_BLEND_STEP, `cadence jumps at ${s.toFixed(3)} m/s`);
      prev = now;
    }
  });
}
