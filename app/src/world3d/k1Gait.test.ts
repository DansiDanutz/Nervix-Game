// Run: node --test app/src/world3d/k1Gait.test.ts (Node type stripping; three core and examples only)
//
// Foot slide, measured on the shipped K1 GLB the way SkinnedAvatar drives it: clip weights and
// rates from world/locomotion.ts, walk and run posed from one shared gait phase. The figure moves
// forward (+z) at the ground speed while the clips play in place, so a planted foot's world speed
// is ground speed + its in-place z velocity. Planted = the lower sole, while on the ground.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RUN_SPEED, WALK_CLIP_SPEED, WALK_SPEED, advanceGaitPhase, clipRates, clipWeights, gaitCycleRate } from "../world/locomotion.ts";

const GLB = new URL("../../public/kits/k1/k1_pedestrian.glb", import.meta.url);
const STEP_S = 1 / 240;
const MEASURE_S = 2;
/** A sole lower than this (m) touches the ground. */
const GROUND_Y = 0.02;
/** Sole vertices: body vertices this close to the ground in the rest pose. */
const SOLE_Y = 0.06;
/** Planted-foot speed the review asked for: 10th percentile under 0.1 m/s. */
const MAX_SLIDE_P10 = 0.1;
const MAX_SLIDE_MEDIAN = 0.15;

async function loadKit(): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }> {
  const bytes = readFileSync(GLB);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return new Promise((resolve, reject) => new GLTFLoader().parse(buffer, "", resolve, reject));
}

type Sole = { mesh: THREE.SkinnedMesh; index: number }[];

function soles(root: THREE.Object3D): { L: Sole; R: Sole } {
  root.updateMatrixWorld(true);
  const out = { L: [] as Sole, R: [] as Sole };
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.name.startsWith("k1_body")) return;
    const pos = mesh.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (v.y < SOLE_Y) out[v.x > 0 ? "L" : "R"].push({ mesh, index: i });
    }
  });
  return out;
}

/** Mean z and lowest y of one sole at the current pose. */
function soleAt(sole: Sole): { z: number; y: number } {
  const v = new THREE.Vector3();
  let z = 0;
  let y = Infinity;
  for (const { mesh, index } of sole) {
    v.fromBufferAttribute(mesh.geometry.getAttribute("position"), index);
    mesh.applyBoneTransform(index, v);
    v.applyMatrix4(mesh.matrixWorld);
    z += v.z;
    y = Math.min(y, v.y);
  }
  return { z: z / sole.length, y };
}

function quantile(sorted: readonly number[], q: number): number {
  return sorted[Math.floor(q * (sorted.length - 1))];
}

/** Planted-foot world speeds (m/s), sorted, over MEASURE_S of steady movement at `speed`. */
function plantedSlide(kit: { scene: THREE.Group; animations: THREE.AnimationClip[] }, speed: number): number[] {
  const root = kit.scene;
  const mixer = new THREE.AnimationMixer(root);
  const clip = (name: string) => THREE.AnimationClip.findByName(kit.animations, name);
  const actions = { idle: mixer.clipAction(clip("idle")), walk: mixer.clipAction(clip("walk")), run: mixer.clipAction(clip("run")) };
  Object.values(actions).forEach((a) => a.play());
  const durations = { walk: clip("walk").duration, run: clip("run").duration };
  const weights = clipWeights(speed);
  const rates = clipRates(speed);
  const feet = soles(root);
  let phase = 0;
  let prev: { L: { z: number; y: number }; R: { z: number; y: number } } | null = null;
  const slide: number[] = [];
  for (let t = 0; t < MEASURE_S; t += STEP_S) {
    phase = advanceGaitPhase(phase, STEP_S, gaitCycleRate(weights, rates, durations));
    for (const name of ["walk", "run"] as const) {
      actions[name].setEffectiveWeight(weights[name]);
      actions[name].setEffectiveTimeScale(0);
      actions[name].time = phase * durations[name];
    }
    actions.idle.setEffectiveWeight(weights.idle);
    mixer.update(STEP_S);
    root.updateMatrixWorld(true);
    const now = { L: soleAt(feet.L), R: soleAt(feet.R) };
    if (prev) {
      const side = now.L.y < now.R.y ? "L" : "R";
      if (now[side].y < GROUND_Y && prev[side].y < GROUND_Y) slide.push(Math.abs(speed + (now[side].z - prev[side].z) / STEP_S));
    }
    prev = now;
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  return slide.sort((a, b) => a - b);
}

const kit = await loadKit();

for (const [label, speed] of [["pedestrian walk", WALK_CLIP_SPEED], ["CT1 walking", WALK_SPEED], ["CT1 Shift run", RUN_SPEED]] as const) {
  test(`${label} (${speed.toFixed(2)} m/s): the planted foot does not slide`, () => {
    const slide = plantedSlide(kit, speed);
    assert.ok(slide.length > 50, `a foot is planted for long enough to measure (${slide.length} samples)`);
    const p10 = quantile(slide, 0.1);
    const median = quantile(slide, 0.5);
    assert.ok(p10 < MAX_SLIDE_P10, `planted-foot speed p10 ${p10.toFixed(3)} m/s`);
    assert.ok(median < MAX_SLIDE_MEDIAN, `planted-foot speed median ${median.toFixed(3)} m/s`);
  });
}
