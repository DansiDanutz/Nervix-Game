// Run: node --test scripts/av2/runSynth.test.mjs
// Direct checks of the pure run synthesis on a small synthetic rig (no GLB, no gltf-transform).
import test from "node:test";
import assert from "node:assert/strict";
import { RUN_DESIGN, leftLeadPhase, measureStanceSpeed, qmul, synthRun } from "./runSynth.mjs";

const ID = [0, 0, 0, 1];
const BONES = {
  Hips: [0, 1, 0],
  LeftUpLeg: [0.1, 0, 0], LeftLeg: [0, -0.45, 0], LeftFoot: [0, -0.45, 0], LeftToeBase: [0, -0.05, 0.1],
  RightUpLeg: [-0.1, 0, 0], RightLeg: [0, -0.45, 0], RightFoot: [0, -0.45, 0], RightToeBase: [0, -0.05, 0.1],
};
const rest = (name) => ({ t: BONES[name] ?? [0, 0.1, 0], r: ID });
const jog = (name, path) => (path === "rotation" ? ID : rest(name).t);
const SCALE = 1;
const channels = ["Hips", ...Object.keys(BONES).slice(1), "Spine", "Neck", "LeftArm", "RightArm", "LeftForeArm", "RightForeArm"].flatMap((n) => [[n, "rotation"], ...(n === "Hips" ? [[n, "translation"]] : [])]);
const run = synthRun({ rest, jog, scale: SCALE, channels, walkLead: 0.3 });
const framesOf = Math.round(RUN_DESIGN.durationS * RUN_DESIGN.fps);

test("synthRun: one key per frame plus the loop end, every channel the same length", () => {
  assert.equal(run.keys, framesOf + 1);
  for (const [key, values] of run.values) assert.equal(values.length / run.keys, key.endsWith("translation") ? 3 : 4, key);
});

test("synthRun: the loop closes exactly (last key equals first) and rotations stay unit length", () => {
  for (const [key, values] of run.values) {
    const k = values.length / run.keys;
    assert.deepEqual([...values.slice(-k)], [...values.slice(0, k)], key);
    if (k === 4) for (let i = 0; i < run.keys; i++) assert.ok(Math.abs(Math.hypot(...values.slice(i * 4, i * 4 + 4)) - 1) < 1e-4, `${key}[${i}]`);
  }
});

test("synthRun: the planted foot moves backward at the design speed (measured from the keys)", () => {
  assert.ok(Math.abs(run.speedMps - RUN_DESIGN.speedMps) < 1e-6, `${run.speedMps}`);
  assert.ok(Math.abs(measureStanceSpeed(run.diagnostics, SCALE) - run.speedMps) < 1e-9);
});

test("synthRun: the legs never reach full extension (no knee pops) and the feet leave the ground in flight", () => {
  const reach = Math.max(...run.diagnostics.flatMap((d) => [d.Left.reach, d.Right.reach]));
  assert.ok(reach < 0.995, `max reach ${reach}`);
  assert.ok(run.diagnostics.some((d) => !d.Left.planted && !d.Right.planted), "a flight phase with both feet up");
});

test("synthRun: the run's left-foot-leads phase lands on the walk's (the clips share one gait phase)", () => {
  const sampleKey = (name, path, u) => {
    const values = run.values.get(`${name}/${path}`);
    const k = path === "rotation" ? 4 : 3;
    const i = Math.round(u * (run.keys - 1)) % (run.keys - 1);
    return [...values.slice(i * k, i * k + k)];
  };
  const lead = leftLeadPhase(rest, sampleKey);
  const gap = Math.min(Math.abs(lead - 0.3), 1 - Math.abs(lead - 0.3));
  assert.ok(gap < 0.08, `run lead ${lead.toFixed(3)} vs walk 0.3`);
});

test("qmul composes a rotation with its conjugate to identity", () => {
  const q = [0.1, 0.2, 0.3, Math.sqrt(1 - 0.14)];
  const id = qmul(q, [-q[0], -q[1], -q[2], q[3]]);
  assert.ok(id.every((v, i) => Math.abs(v - ID[i]) < 1e-9));
});
