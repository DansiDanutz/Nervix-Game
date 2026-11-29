// AV2 run synthesis: the Rodin "run" is a jog (about 1.9 m/s), which played at CT1's run speed (7.14 m/s) is a
// blur of legs. This rebuilds the legs and Hips of one run cycle procedurally (planted stance, flight, knee
// recovery, 2-bone IK) and keeps the jog's upper body, leaned and with a bigger arm swing. Pure math: the
// caller (finish.mjs) supplies the rest pose and a jog sampler, and writes the returned keys.
// Quaternions are glTF [x, y, z, w]; positions are armature space before the 1.8 m scale.

/** Design of the synthesized run, in world metres and seconds (see scripts/av2/README.md). */
export const RUN_DESIGN = Object.freeze({
  durationS: 32 / 30, // one left + right stride (4.0 m at the clip speed); the game caps the cadence at 1.7 cycles/s
  fps: 30,
  speedMps: 3.75, // planted-foot ground speed at playback rate 1
  duty: 0.16, // share of the cycle each foot is on the ground (the rest is swing; both feet up in between)
  stanceForward: 0.04, // stance sweep centre ahead of the rest ankle (m): the leaned Hips sit forward of it
  reach: 0.96, // hip-to-ankle distance at touch-down and toe-off, as a share of the leg length
  stanceDip: 0.02, // Hips drop at mid-stance (m)
  flightLift: 0.05, // Hips rise at mid-flight (m)
  hipsLeanDeg: 5,
  spineLeanDeg: 4,
  neckLeanDeg: -6,
  armSwingGain: 1.5,
  toeOffPitchDeg: 40,
  heelStrikePitchDeg: -12,
});

// Swing path of the ankle, relative to its rest spot (dz forward, dy up, metres) at swing fraction w.
// h is half the stance sweep. Heel kicks up behind, the knee leads, the foot reaches and comes back down
// moving rearward so touch-down meets the ground speed.
const swingKeys = (h) => [
  { w: 0, z: -h, y: 0 },
  { w: 0.2, z: -h - 0.12, y: 0.25 },
  { w: 0.45, z: -0.05, y: 0.36 },
  { w: 0.7, z: h + 0.12, y: 0.24 },
  { w: 0.88, z: h + 0.06, y: 0.07 },
  { w: 1, z: h, y: 0 },
];
const SWING_START_TANGENT = { z: -0.8, y: 1.4 };
const SWING_END_TANGENT = { z: -1.4, y: -0.5 };

// --- vector and quaternion math -------------------------------------------------
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, k) => a.map((v) => v * k);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(...a);
const unit = (a) => mul(a, 1 / len(a));
const DEG = Math.PI / 180;

export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
const qunit = (q) => mul(q, 1 / len(q));
export const qrot = (q, v) => qmul(qmul(q, [...v, 0]), qconj(q)).slice(0, 3);
export const qaxis = (axis, angle) => [...mul(unit(axis), Math.sin(angle / 2)), Math.cos(angle / 2)];
const qalign = (q, ref) => (dot(q, ref) < 0 ? mul(q, -1) : q);

/** Quaternion of the rotation whose matrix has columns x, y, z (orthonormal). */
function qbasis(x, y, z) {
  const [m00, m10, m20] = x, [m01, m11, m21] = y, [m02, m12, m22] = z;
  const tr = m00 + m11 + m22;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; return qunit([(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]); }
  if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; return qunit([s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]); }
  if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; return qunit([(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]); }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return qunit([(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]);
}

/** q raised to the power k (the rotation angle scaled by k about the same axis). */
function qpow(q, k) {
  const w = Math.min(1, Math.max(-1, q[3]));
  const half = Math.acos(w), s = Math.sin(half);
  if (s < 1e-8) return [0, 0, 0, 1];
  return [...mul(q.slice(0, 3), Math.sin(half * k) / s), Math.cos(half * k)];
}

/** Rotation taking the frame (bone b0, side x0) onto (bone b, side x), x orthogonalised against its bone. */
function frameRotation(b0, x0, b, x) {
  const frame = (bone, side) => { const s = unit(sub(side, mul(bone, dot(side, bone)))); return qbasis(s, bone, cross(s, bone)); };
  return qmul(frame(b, x), qconj(frame(b0, x0)));
}

// --- swing path (non-uniform Catmull-Rom with fixed end tangents) -----------------
function hermite(p0, p1, m0, m1, u, span) {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 * span + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m1 * span;
}
function swingPoint(keys, w) {
  const i = Math.min(keys.length - 2, keys.findIndex((k, j) => j > 0 && w <= k.w) - 1);
  const a = keys[i], b = keys[i + 1], span = b.w - a.w;
  const tangent = (j, axis) => {
    if (j === 0) return SWING_START_TANGENT[axis];
    if (j === keys.length - 1) return SWING_END_TANGENT[axis];
    return (keys[j + 1][axis] - keys[j - 1][axis]) / (keys[j + 1].w - keys[j - 1].w);
  };
  const u = (w - a.w) / span;
  return { z: hermite(a.z, b.z, tangent(i, "z"), tangent(i + 1, "z"), u, span), y: hermite(a.y, b.y, tangent(i, "y"), tangent(i + 1, "y"), u, span) };
}

// --- rig ----------------------------------------------------------------------------
const SIDES = ["Left", "Right"];
const ARMS = ["LeftArm", "RightArm", "LeftForeArm", "RightForeArm"];
const legNames = (side) => ({ up: `${side}UpLeg`, leg: `${side}Leg`, foot: `${side}Foot`, toe: `${side}ToeBase` });

/** Rest-pose world (armature space) rotations and the ankle spot of one leg. */
function restLeg(rest, side) {
  const n = legNames(side), hips = rest("Hips");
  const up = qmul(hips.r, rest(n.up).r), leg = qmul(up, rest(n.leg).r), foot = qmul(leg, rest(n.foot).r);
  const hip = add(hips.t, qrot(hips.r, rest(n.up).t));
  const knee = add(hip, qrot(up, rest(n.leg).t));
  const ankle = add(knee, qrot(leg, rest(n.foot).t));
  return { n, up, leg, foot, ankle, hipOffset: qrot(hips.r, rest(n.up).t), l1: len(rest(n.leg).t), l2: len(rest(n.foot).t) };
}

const PHASE_STEPS = 120;

/** Ankle z of one side relative to the Hips root, for a clip sampled by `jog(name, path, u)` at cycle fraction u. */
function ankleZ(rest, jog, side, u) {
  const n = legNames(side);
  const hipsR = jog("Hips", "rotation", u), up = qmul(hipsR, jog(n.up, "rotation", u)), leg = qmul(up, jog(n.leg, "rotation", u));
  return add(add(qrot(hipsR, rest(n.up).t), qrot(up, rest(n.leg).t)), qrot(leg, rest(n.foot).t))[2];
}

/** Cycle fraction of the first sample maximising `score`. */
function argmaxPhase(score) {
  let best = { u: 0, v: -Infinity };
  for (let i = 0; i < PHASE_STEPS; i++) {
    const v = score(i / PHASE_STEPS);
    if (v > best.v) best = { u: i / PHASE_STEPS, v };
  }
  return best.u;
}

/** Cycle fraction where the left ankle is furthest ahead of the Hips (left touch-down) in a sampled clip. */
export const leftTouchdown = (rest, jog) => argmaxPhase((u) => ankleZ(rest, jog, "Left", u));

/** Cycle fraction where the left foot leads the right furthest (the phase walk and run share a left touch-down at). */
export const leftLeadPhase = (rest, clip) => argmaxPhase((u) => ankleZ(rest, clip, "Left", u) - ankleZ(rest, clip, "Right", u));

// --- per-frame pose -------------------------------------------------------------------
/** Ankle target and foot pitch of a leg at cycle phase q (0 = its own touch-down). */
function anklePlan(q, plan, restAnkle) {
  const { duty, h, k } = plan;
  const z0 = restAnkle[2] + RUN_DESIGN.stanceForward * k;
  if (q < duty) return { pos: [restAnkle[0], restAnkle[1], z0 + (h - (2 * h * q) / duty) * k], pitch: 0, planted: true };
  const w = (q - duty) / (1 - duty);
  const p = swingPoint(plan.swing, w);
  const pitch = w < 0.6 ? RUN_DESIGN.toeOffPitchDeg * Math.sin((Math.PI * w) / 0.6) : RUN_DESIGN.heelStrikePitchDeg * Math.sin((Math.PI * (w - 0.6)) / 0.4);
  return { pos: [restAnkle[0], restAnkle[1] + p.y * k, z0 + p.z * k], pitch: pitch * DEG, planted: false };
}

/** Phase at which the synthesized left foot leads the right furthest (ankle plan only, no IK). */
function runLeadPhase(plan, restAnkle) {
  return argmaxPhase((p) => anklePlan(p, plan, restAnkle.Left).pos[2] - anklePlan((p + 0.5) % 1, plan, restAnkle.Right).pos[2]);
}

/** Hips height at phase p: a dip through each stance and a rise through each flight. */
function hipsHeight(p, plan) {
  const s = p % 0.5;
  if (s < plan.duty) return plan.yTouch - RUN_DESIGN.stanceDip * plan.k * Math.sin((Math.PI * s) / plan.duty);
  return plan.yTouch + RUN_DESIGN.flightLift * plan.k * Math.sin((Math.PI * (s - plan.duty)) / (0.5 - plan.duty));
}

/** 2-bone IK: local rotations of UpLeg, Leg and Foot that put the ankle on `target`. */
function solveLeg(hipsPos, hipsRot, restSide, target, pitch) {
  const hip = add(hipsPos, qrot(hipsRot, restSide.restHipLocal));
  const { l1, l2 } = restSide;
  const toAnkle = sub(target, hip);
  const reachRatio = len(toAnkle) / (l1 + l2);
  const d = Math.min(len(toAnkle), 0.999 * (l1 + l2));
  const u = unit(toAnkle);
  const pole = unit(sub([0, 0, 1], mul(u, u[2])));
  const a = (d * d + l1 * l1 - l2 * l2) / (2 * d);
  const knee = add(hip, add(mul(u, a), mul(pole, Math.sqrt(Math.max(0, l1 * l1 - a * a)))));
  const side = unit(cross(u, pole));
  const sideFor = (restRot) => { const x0 = qrot(restRot, [1, 0, 0]); return dot(side, x0) < 0 ? mul(side, -1) : side; };
  const boneDir = (restRot, t) => unit(qrot(restRot, t));
  const up = qmul(frameRotation(boneDir(restSide.up, restSide.legT), qrot(restSide.up, [1, 0, 0]), unit(sub(knee, hip)), sideFor(restSide.up)), restSide.up);
  const leg = qmul(frameRotation(boneDir(restSide.leg, restSide.footT), qrot(restSide.leg, [1, 0, 0]), unit(sub(target, knee)), sideFor(restSide.leg)), restSide.leg);
  const foot = qmul(qaxis([1, 0, 0], pitch), restSide.foot);
  return { up: qmul(qconj(hipsRot), up), leg: qmul(qconj(up), leg), foot: qmul(qconj(leg), foot), reachRatio };
}

/** Mean rotation of a jog channel over the cycle (sign-aligned average). */
function meanRotation(jog, name, steps = 60) {
  const first = jog(name, "rotation", 0);
  let acc = [0, 0, 0, 0];
  for (let i = 0; i < steps; i++) acc = add(acc, qalign(jog(name, "rotation", i / steps), first));
  return qunit(acc);
}

/** Upper-body overrides: leaned spine and neck, a bigger arm swing about each arm's mean pose. */
function upperBody(jog, u, means) {
  const out = {
    Spine: qmul(qaxis([1, 0, 0], RUN_DESIGN.spineLeanDeg * DEG), jog("Spine", "rotation", u)),
    Neck: qmul(qaxis([1, 0, 0], RUN_DESIGN.neckLeanDeg * DEG), jog("Neck", "rotation", u)),
  };
  for (const arm of ARMS) {
    const q = qalign(jog(arm, "rotation", u), means[arm]);
    out[arm] = qunit(qmul(means[arm], qpow(qmul(qconj(means[arm]), q), RUN_DESIGN.armSwingGain)));
  }
  return out;
}

/** Fixed per-clip quantities: rest legs, stance sweep and touch-down Hips height (armature units). */
function makePlan(rest, scale) {
  const k = 1 / scale;
  const h = (RUN_DESIGN.speedMps * RUN_DESIGN.duty * RUN_DESIGN.durationS) / 2;
  const legs = Object.fromEntries(SIDES.map((side) => {
    const r = restLeg(rest, side);
    return [side, { ...r, restHipLocal: rest(r.n.up).t, legT: rest(r.n.leg).t, footT: rest(r.n.foot).t }];
  }));
  const L = legs.Left.l1 + legs.Left.l2;
  const reachDrop = Math.sqrt((RUN_DESIGN.reach * L) ** 2 - (h * k) ** 2);
  const yTouch = legs.Left.ankle[1] + reachDrop - legs.Left.hipOffset[1];
  return { k, h, duty: RUN_DESIGN.duty, legs, yTouch, swing: swingKeys(h) };
}

/**
 * Ground speed (m/s) of the planted feet as the baked keys carry it: a least-squares line through each stance's
 * ankle z over time (armature units times `scale` = metres). A figure moving at this speed leaves the foot still.
 */
export function measureStanceSpeed(diagnostics, scale) {
  const dt = RUN_DESIGN.durationS / diagnostics.length;
  const slopes = SIDES.flatMap((side) => {
    const pts = diagnostics.map((d, i) => ({ t: i * dt, z: d[side].ankle[2], planted: d[side].planted })).filter((q) => q.planted);
    // a stance that wraps the cycle end is split in two runs: fit each run on its own
    const runs = pts.reduce((acc, q, i) => (i > 0 && q.t - pts[i - 1].t < 1.5 * dt ? [...acc.slice(0, -1), [...acc[acc.length - 1], q]] : [...acc, [q]]), []);
    return runs.filter((r) => r.length >= 3).map(slope);
  });
  return (-slopes.reduce((a, b) => a + b, 0) / slopes.length) * scale;
}

function slope(points) {
  const n = points.length, mt = points.reduce((a, q) => a + q.t, 0) / n, mz = points.reduce((a, q) => a + q.z, 0) / n;
  return points.reduce((a, q) => a + (q.t - mt) * (q.z - mz), 0) / points.reduce((a, q) => a + (q.t - mt) ** 2, 0);
}

/**
 * Synthesizes one run cycle. `rest(name)` gives {t, r}; `jog(name, path, u)` samples the jog at cycle fraction u.
 * `walkLead` is the walk's left-foot-leads phase (leftLeadPhase). Returns the key count, the per-channel values for
 * `channels` ([name, path] pairs), per-frame diagnostics and the measured stance speed.
 */
export function synthRun({ rest, jog, scale, channels, walkLead }) {
  const plan = makePlan(rest, scale);
  const frames = Math.round(RUN_DESIGN.durationS * RUN_DESIGN.fps);
  const jogTouch = leftTouchdown(rest, jog);
  const means = Object.fromEntries(ARMS.map((a) => [a, meanRotation(jog, a)]));
  // Clip phase c shows run phase c + shift, so the run's left-foot-leads phase lands on the walk's: the two
  // clips are driven from one shared gait phase, and a half-cycle offset would blend opposite legs.
  const shift = (((runLeadPhase(plan, { Left: plan.legs.Left.ankle, Right: plan.legs.Right.ankle }) - walkLead) % 1) + 1) % 1;
  const poses = Array.from({ length: frames }, (_, i) => framePose(((i / frames + shift) % 1 + 1) % 1, plan, rest, jog, jogTouch, means));
  const keyed = [...poses, poses[0]];
  const values = new Map(channels.map(([name, path]) => [`${name}/${path}`, Float32Array.from(keyed.flatMap((pose) => pose.value(name, path)))]));
  const diagnostics = poses.map((p) => p.diag);
  return { keys: frames + 1, values, diagnostics, jogTouch, shift, speedMps: measureStanceSpeed(diagnostics, scale) };
}

function framePose(p, plan, rest, jog, jogTouch, means) {
  const u = (jogTouch + p) % 1;
  const jogT = jog("Hips", "translation", u);
  const hipsPos = [jogT[0], hipsHeight(p, plan), jogT[2]];
  const hipsRot = qunit(qmul(qaxis([1, 0, 0], RUN_DESIGN.hipsLeanDeg * DEG), jog("Hips", "rotation", u)));
  const overrides = { Hips: { translation: hipsPos, rotation: hipsRot } };
  const diag = { p, hips: hipsPos };
  for (const [side, offset] of [["Left", 0], ["Right", 0.5]]) {
    const leg = plan.legs[side];
    const ankle = anklePlan((p - offset + 1) % 1, plan, leg.ankle);
    const solved = solveLeg(hipsPos, hipsRot, leg, ankle.pos, ankle.pitch);
    overrides[leg.n.up] = { rotation: solved.up };
    overrides[leg.n.leg] = { rotation: solved.leg };
    overrides[leg.n.foot] = { rotation: solved.foot };
    overrides[leg.n.toe] = { rotation: rest(leg.n.toe).r };
    diag[side] = { ankle: ankle.pos, reach: solved.reachRatio, planted: ankle.planted };
  }
  for (const [name, r] of Object.entries(upperBody(jog, u, means))) overrides[name] = { rotation: r };
  const value = (name, path) => overrides[name]?.[path] ?? jog(name, path, u);
  return { value, diag };
}
