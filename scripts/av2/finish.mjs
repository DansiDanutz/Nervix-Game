// AV2 finishing pass: in-place gait (root motion stripped and centred on the rest pose, measured), the Rodin jog
// trimmed to one cycle and rebuilt as a real run (runSynth.mjs), 1.8 m tall standing on y=0, quantized, pruned.
// Prints the clip speeds.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune, dedup, quantize, resample } from "@gltf-transform/functions";
import { RUN_DESIGN, leftLeadPhase, synthRun } from "./runSynth.mjs";
const [src, out, heightArg] = process.argv.slice(2);
const TARGET_H = Number(heightArg ?? 1.8);
const FPS = 30;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
const root = doc.getRoot();
const anims = Object.fromEntries(root.listAnimations().map((a) => [a.getName(), a]));
const armature = root.getDefaultScene().listChildren().find((n) => n.getName() === "Armature");

// --- sampling helpers -------------------------------------------------------
function sample(sampler, t) {
  const inp = sampler.getInput().getArray(), outp = sampler.getOutput().getArray();
  const k = outp.length / inp.length;
  if (t <= inp[0]) return [...outp.slice(0, k)];
  if (t >= inp[inp.length - 1]) return [...outp.slice(-k)];
  let i = 1; while (inp[i] < t) i++;
  const u = (t - inp[i - 1]) / (inp[i] - inp[i - 1]);
  const a = outp.slice((i - 1) * k, i * k), b = outp.slice(i * k, (i + 1) * k);
  if (k === 4) { // nlerp with shortest path
    const d = a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3], s = d < 0 ? -1 : 1;
    const q = [0,1,2,3].map((j) => a[j]*(1-u) + s*b[j]*u); const n = Math.hypot(...q); return q.map((v) => v / n);
  }
  return [...a].map((v, j) => v * (1 - u) + b[j] * u);
}
const channel = (anim, node, path) => anim.listChannels().find((c) => c.getTargetNode().getName() === node && c.getTargetPath() === path);
const duration = (anim) => Math.max(...anim.listSamplers().map((s) => { const a = s.getInput().getArray(); return a[a.length - 1]; }));
const qdist = (a, b) => 1 - Math.abs(a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]);
const LEGS = ["LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg"];
const legPose = (anim, t) => LEGS.map((n) => sample(channel(anim, n, "rotation").getSampler(), t));
const poseDist = (p, q) => p.reduce((s, r, i) => s + qdist(r, q[i]), 0);

// --- run: one cycle, phase-matched to walk ------------------------------------
const walk = anims.walk, run = anims.run;
const walkD = duration(walk), runD = duration(run);
let best = { p: 0, e: Infinity };
for (let p = 0.5; p <= 1.3; p += 1 / (FPS * 4)) {
  let e = 0, n = 0;
  for (let t = 0; t + p <= runD; t += 1 / FPS) { e += poseDist(legPose(run, t), legPose(run, t + p)); n++; }
  if (n > 10 && e / n < best.e) best = { p, e: e / n };
}
const period = Math.round(best.p * FPS) / FPS;
let off = { o: 0, e: Infinity };
for (let o = 0; o < period; o += 1 / FPS) {
  let e = 0;
  for (let f = 0; f < 1; f += 0.05) e += poseDist(legPose(walk, f * walkD), legPose(run, o + f * period));
  if (e < off.e) off = { o, e };
}
console.log("RUN period", period.toFixed(4), "loop err", best.e.toFixed(5), "phase offset", off.o.toFixed(4), "match err", off.e.toFixed(4));

// The Rodin samplers share one time accessor, so every channel is sampled from the original keys
// first and only then given new accessors: rewriting the shared input in place while looping left
// every channel after the first sampled past its end (a frozen run).
function rebake(anim, t0, d) {
  const n = Math.round(d * FPS);
  const times = Float32Array.from({ length: n + 1 }, (_, i) => i / FPS);
  const baked = anim.listSamplers().map((s) => ({ s, vals: [...times].map((t) => sample(s, t0 + t)).flat() }));
  const input = doc.createAccessor(`${anim.getName()}_time`).setType("SCALAR").setArray(times).setBuffer(root.listBuffers()[0]);
  for (const { s, vals } of baked) {
    const output = doc.createAccessor().setType(s.getOutput().getType()).setArray(Float32Array.from(vals)).setBuffer(root.listBuffers()[0]);
    s.setInput(input).setOutput(output).setInterpolation("LINEAR");
  }
}
rebake(run, off.o, period);

// --- root motion: measure, then strip the forward travel (keep bob and sway) ----
const scale = (() => {
  const prim = root.listMeshes()[0].listPrimitives()[0].getAttribute("POSITION");
  return TARGET_H / (prim.getMax([])[1] - prim.getMin([])[1]);
})();
const speeds = {};
for (const name of ["walk", "run", "idle", "idle_happy"]) {
  const anim = anims[name];
  const s = channel(anim, "Hips", "translation").getSampler();
  const inp = s.getInput().getArray(), o = s.getOutput().getArray();
  const D = inp[inp.length - 1];
  const last = o.length - 3;
  const dx = o[last] - o[0], dz = o[last + 2] - o[2];
  const travel = Math.hypot(dx, dz);
  speeds[name] = +(travel * scale / D).toFixed(4);
  // Strip the travel, then centre the Hips x/z on the rest pose: the run is cut from the middle of the
  // Rodin jog, where the Hips have already travelled ~1.6 m, so removing only the drift would leave the
  // body drawn that far from the player. Bob (y) and sway (around the centre) stay.
  const rest = root.listNodes().find((n) => n.getName() === "Hips").getTranslation();
  const next = Float32Array.from(o);
  if (travel > 0.01) for (let i = 0; i < inp.length; i++) { const u = inp[i] / D; next[i*3] -= dx * u; next[i*3+2] -= dz * u; }
  for (const axis of [0, 2]) {
    let mean = 0; for (let i = 0; i < inp.length; i++) mean += next[i*3+axis] / inp.length;
    for (let i = 0; i < inp.length; i++) next[i*3+axis] += rest[axis] - mean;
  }
  s.getOutput().setArray(next);
  // exact loop: every other channel's last key equals its first
  for (const c of anim.listChannels()) {
    const cs = c.getSampler(); const arr = cs.getOutput().getArray(); const k = arr.length / cs.getInput().getArray().length;
    const fixed = Float32Array.from(arr); for (let j = 0; j < k; j++) fixed[arr.length - k + j] = arr[j]; cs.getOutput().setArray(fixed);
  }
  console.log("CLIP", name, "duration", D.toFixed(4), "travel(m, scaled)", (travel * scale).toFixed(3), "speed m/s", speeds[name]);
}
// --- run: rebuild the jog cycle as a run (planted stance, flight, IK legs; jog upper body) ----
function bakeRun() {
  const nodes = Object.fromEntries(root.listNodes().map((n) => [n.getName(), n]));
  const rest = (name) => ({ t: nodes[name].getTranslation(), r: nodes[name].getRotation() });
  const jog = (name, path, u) => sample(channel(run, name, path).getSampler(), u * period);
  const channels = run.listChannels().map((c) => [c.getTargetNode().getName(), c.getTargetPath()]);
  const walkSample = (name, path, u) => sample(channel(walk, name, path).getSampler(), u * walkD);
  const { keys, values, diagnostics, jogTouch, shift, speedMps } = synthRun({ rest, jog, scale, channels, walkLead: leftLeadPhase(rest, walkSample) });
  const times = Float32Array.from({ length: keys }, (_, i) => i / RUN_DESIGN.fps);
  const input = doc.createAccessor("run_time").setType("SCALAR").setArray(times).setBuffer(root.listBuffers()[0]);
  for (const c of run.listChannels()) {
    const s = c.getSampler();
    const output = doc.createAccessor().setType(s.getOutput().getType()).setArray(values.get(`${c.getTargetNode().getName()}/${c.getTargetPath()}`)).setBuffer(root.listBuffers()[0]);
    s.setInput(input).setOutput(output).setInterpolation("LINEAR");
  }
  const maxReach = Math.max(...diagnostics.flatMap((d) => [d.Left.reach, d.Right.reach]));
  console.log("RUN synthesized: duration", RUN_DESIGN.durationS.toFixed(4), "stance speed m/s", speedMps.toFixed(4), "phase shift", shift.toFixed(3), "jog left touch-down", jogTouch.toFixed(3), "max reach", maxReach.toFixed(3));
  // RUN_DUMP=1 prints each frame's Hips and ankle spots (armature units) to check the arc, flight and reach.
  if (process.env.RUN_DUMP) for (const d of diagnostics) console.log("FRAME", JSON.stringify(d, (_, v) => (typeof v === "number" ? +v.toFixed(3) : v)));
  return +speedMps.toFixed(4);
}
speeds.run = bakeRun();

// --- stand 1.8 m tall on y = 0 ---------------------------------------------------
const pos = root.listMeshes()[0].listPrimitives()[0].getAttribute("POSITION");
armature.setScale([scale, scale, scale]);
armature.setTranslation([0, -pos.getMin([])[1] * scale, 0]);
armature.setName("av2_rig");
root.listMeshes()[0].setName("av2_body");
await doc.transform(resample({ tolerance: 1e-4 }), dedup(), prune(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 8 }));
await io.write(out, doc);
console.log("SPEEDS", JSON.stringify({ scale: +scale.toFixed(5), walk: speeds.walk, run: speeds.run, runDuration: +RUN_DESIGN.durationS.toFixed(4), jogPeriod: period }));
