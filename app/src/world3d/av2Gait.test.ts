// Run: node --test app/src/world3d/av2Gait.test.ts (Node type stripping; three core and examples only)
//
// Measured on the shipped AV2 hero GLBs, not on finish.mjs output: every manifest clip is in the GLB
// at its stated length, the in-place clips keep the body over the player (the Hips stay where idle
// and the rest pose put them), and the speed_mps the playback follows is the clip's real stride (the
// planted foot does not slide when the figure moves at that speed, driven the way SkinnedAvatar
// drives it). Node has no image decoder, so the textures are dropped before parsing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { parseHeroKit, type Hero } from "../world/heroKit.ts";
import { advanceGaitPhase, clipRates, clipWeights, gaitCycleRate, heroGait } from "../world/locomotion.ts";

const KIT_DIR = new URL("../../public/kits/av2/", import.meta.url);
const kit = parseHeroKit(JSON.parse(readFileSync(new URL("manifest.json", KIT_DIR), "utf8")));
const FRAME_S = 1 / 30;
/** The body may sway this far from the player (m, mean over the clip)... */
const MAX_HIPS_MEAN_OFFSET_M = 0.05;
/** ...and never this far at any key. */
const MAX_HIPS_KEY_OFFSET_M = 0.2;
const STEP_S = 1 / 240;
const MEASURE_S = 2;
const GROUND_Y = 0.02;
/** The manifest speed may differ from the least-slide speed measured on the GLB by this much (m/s). */
const MAX_STRIDE_ERROR_MPS = 0.1;
const STRIDE_SCAN_STEP_MPS = 0.025;
/** Firm contact for the jog, whose foot rolls off late in stance (m). */
const FIRM_GROUND_Y = 0.005;
const SOLE_Y = 0.06;
const MAX_SLIDE_P10 = 0.1;
const MAX_SLIDE_MEDIAN = 0.15;
/** A run, not a jog: the run clip's stride covers at least this ground speed (m/s). */
const MIN_RUN_SPEED_MPS = 3.4;
/** The run's planted foot is on the ground for a short stance only, so its bound is looser. */
const MAX_RUN_SLIDE_P10 = 0.15;
const MAX_RUN_SLIDE_MEDIAN = 0.25;
/** Every leg bone of a gait clip turns by at least this much over a cycle (quaternion 1 - |dot|). */
const MIN_LEG_SWING = 0.01;
const LEG_BONES = ["LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg"];
/** Walk and run share one gait phase, so their left touch-downs must fall at (nearly) the same phase. */
const MAX_PHASE_GAP = 0.1;
const PHASE_SCAN_STEPS = 120;
/** CT1 running (7.14 m/s): the run is capped at a natural cadence, so a planted foot may slide a little. */
const CT1_RUN_SPEED_MPS = 4.2 * 1.7;
const MAX_CT1_RUN_SLIDE_MEDIAN = 0.5;
const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;

type Gltf = { scene: THREE.Group; animations: THREE.AnimationClip[] };

/** The GLB with its images, textures and texture references removed (Node cannot decode WebP). */
function withoutTextures(bytes: Buffer): ArrayBuffer {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint32(0, true), GLB_MAGIC, "a GLB");
  const jsonLength = view.getUint32(12, true);
  assert.equal(view.getUint32(16, true), JSON_CHUNK);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)));
  const materials = (json.materials ?? []).map((m: Record<string, unknown>) => {
    const pbr = { ...(m.pbrMetallicRoughness as Record<string, unknown>) };
    delete pbr.baseColorTexture;
    delete pbr.metallicRoughnessTexture;
    const { normalTexture: _n, occlusionTexture: _o, emissiveTexture: _e, ...rest } = m;
    return { ...rest, pbrMetallicRoughness: pbr };
  });
  const { images: _i, textures: _t, samplers: _s, ...others } = json;
  const stripped = { ...others, materials, extensionsUsed: (json.extensionsUsed ?? []).filter((e: string) => e !== "EXT_texture_webp") };
  const text = new TextEncoder().encode(JSON.stringify(stripped));
  const padded = new Uint8Array(Math.ceil(text.length / 4) * 4).fill(0x20);
  padded.set(text);
  const rest = bytes.subarray(20 + jsonLength);
  const out = new Uint8Array(20 + padded.length + rest.length);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, GLB_MAGIC, true);
  outView.setUint32(4, 2, true);
  outView.setUint32(8, out.length, true);
  outView.setUint32(12, padded.length, true);
  outView.setUint32(16, JSON_CHUNK, true);
  out.set(padded, 20);
  out.set(rest, 20 + padded.length);
  return out.buffer;
}

async function loadHero(hero: Hero): Promise<Gltf> {
  const buffer = withoutTextures(readFileSync(new URL(hero.glb, KIT_DIR)));
  return new Promise((resolve, reject) => new GLTFLoader().parse(buffer, "", resolve, reject));
}

/** Hips x/z offsets from the rest pose at every key of a clip, in world metres. */
function hipsOffsets(gltf: Gltf, clip: THREE.AnimationClip): { x: number; z: number }[] {
  const hips = gltf.scene.getObjectByName("Hips");
  assert.ok(hips?.parent, "a Hips bone");
  gltf.scene.updateMatrixWorld(true);
  const track = clip.tracks.find((t) => t.name === "Hips.position");
  if (!track) return [{ x: 0, z: 0 }];
  const toWorld = hips.parent.matrixWorld;
  const rest = hips.position.clone().applyMatrix4(toWorld);
  const v = new THREE.Vector3();
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < track.times.length; i++) {
    v.fromArray(track.values, i * 3).applyMatrix4(toWorld);
    out.push({ x: v.x - rest.x, z: v.z - rest.z });
  }
  return out;
}

type Sole = { mesh: THREE.SkinnedMesh; index: number }[];

function soles(root: THREE.Object3D): { L: Sole; R: Sole } {
  root.updateMatrixWorld(true);
  const out = { L: [] as Sole, R: [] as Sole };
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const pos = mesh.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (v.y < SOLE_Y) out[v.x > 0 ? "L" : "R"].push({ mesh, index: i });
    }
  });
  return out;
}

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

const quantile = (sorted: readonly number[], q: number) => sorted[Math.floor(q * (sorted.length - 1))];

/** Planted-foot world speeds (m/s), sorted, while the figure moves forward (+z) at `speed`. */
function plantedSlide(gltf: Gltf, hero: Hero, speed: number): number[] {
  const speeds = Object.fromEntries(hero.clips.map((c) => [c.name, c.speedMps]));
  const gait = heroGait(speeds.walk, speeds.run, hero.clips.find((c) => c.name === "run")?.durationS);
  const root = gltf.scene;
  const mixer = new THREE.AnimationMixer(root);
  const clip = (name: string) => THREE.AnimationClip.findByName(gltf.animations, name);
  const actions = { idle: mixer.clipAction(clip("idle")), walk: mixer.clipAction(clip("walk")), run: mixer.clipAction(clip("run")) };
  Object.values(actions).forEach((a) => a.play());
  const durations = { walk: clip("walk").duration, run: clip("run").duration };
  const weights = clipWeights(speed, gait);
  const rates = clipRates(speed, gait);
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

/**
 * Planted-foot world speeds (m/s), sorted, for one clip played alone at rate 1 while the figure
 * moves at `speed`: if `speed` is the clip's stride, a firmly planted foot stays put.
 */
function clipSlide(gltf: Gltf, name: string, speed: number, groundY: number): number[] {
  const root = gltf.scene;
  const mixer = new THREE.AnimationMixer(root);
  const clip = THREE.AnimationClip.findByName(gltf.animations, name);
  const action = mixer.clipAction(clip);
  action.play();
  action.setEffectiveTimeScale(0);
  const feet = soles(root);
  let prev: { L: { z: number; y: number }; R: { z: number; y: number } } | null = null;
  const slide: number[] = [];
  for (let t = 0; t < MEASURE_S; t += STEP_S) {
    action.time = t % clip.duration;
    mixer.update(0);
    root.updateMatrixWorld(true);
    const now = { L: soleAt(feet.L), R: soleAt(feet.R) };
    if (prev && t % clip.duration >= STEP_S) {
      const side = now.L.y < now.R.y ? "L" : "R";
      if (now[side].y < groundY && prev[side].y < groundY) slide.push(Math.abs(speed + (now[side].z - prev[side].z) / STEP_S));
    }
    prev = now;
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  return slide.sort((a, b) => a - b);
}

/** Cycle fraction at which the left foot is furthest ahead of the right (the left touch-down of a gait clip). */
function leftFootForwardPhase(gltf: Gltf, name: string): number {
  const root = gltf.scene;
  const mixer = new THREE.AnimationMixer(root);
  const clip = THREE.AnimationClip.findByName(gltf.animations, name);
  const action = mixer.clipAction(clip);
  action.play();
  action.setEffectiveTimeScale(0);
  const feet = soles(root);
  let best = { phase: 0, gap: -Infinity };
  for (let i = 0; i < PHASE_SCAN_STEPS; i++) {
    action.time = (i / PHASE_SCAN_STEPS) * clip.duration;
    mixer.update(0);
    root.updateMatrixWorld(true);
    const gap = soleAt(feet.L).z - soleAt(feet.R).z;
    if (gap > best.gap) best = { phase: i / PHASE_SCAN_STEPS, gap };
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  return best.phase;
}

const circularGap = (a: number, b: number) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));

for (const hero of kit.heroes) {
  const gltf = await loadHero(hero);

  test(`${hero.id}: every manifest clip is in the GLB, once, at its stated length (±1 frame)`, () => {
    const names = gltf.animations.map((a) => a.name);
    assert.equal(new Set(names).size, names.length, `unique GLB clip names: ${names.join(", ")}`);
    for (const c of hero.clips) {
      const clip = THREE.AnimationClip.findByName(gltf.animations, c.name);
      assert.ok(clip, `${c.name} is in the GLB`);
      assert.ok(Math.abs(clip.duration - c.durationS) <= FRAME_S, `${c.name}: GLB ${clip.duration.toFixed(4)} s vs manifest ${c.durationS} s`);
    }
  });

  for (const c of hero.clips) {
    test(`${hero.id} ${c.name}: the Hips stay over the player (no baked root offset)`, () => {
      const offsets = hipsOffsets(gltf, THREE.AnimationClip.findByName(gltf.animations, c.name));
      const mean = offsets.reduce((s, o) => ({ x: s.x + o.x / offsets.length, z: s.z + o.z / offsets.length }), { x: 0, z: 0 });
      const worst = Math.max(...offsets.map((o) => Math.hypot(o.x, o.z)));
      assert.ok(Math.hypot(mean.x, mean.z) < MAX_HIPS_MEAN_OFFSET_M, `mean Hips x/z offset (${mean.x.toFixed(3)}, ${mean.z.toFixed(3)}) m`);
      assert.ok(worst < MAX_HIPS_KEY_OFFSET_M, `largest Hips x/z offset ${worst.toFixed(3)} m`);
    });
  }

  for (const gaitClip of ["walk", "run"] as const) {
    test(`${hero.id} ${gaitClip}: every leg bone swings over the cycle (the clip is not frozen)`, () => {
      const clip = THREE.AnimationClip.findByName(gltf.animations, gaitClip);
      for (const bone of LEG_BONES) {
        const track = clip.tracks.find((t) => t.name === `${bone}.quaternion`);
        assert.ok(track, `${gaitClip} has a ${bone} rotation track`);
        const v = track.values;
        let swing = 0;
        for (let i = 4; i < v.length; i += 4) swing = Math.max(swing, 1 - Math.abs(v[0] * v[i] + v[1] * v[i + 1] + v[2] * v[i + 2] + v[3] * v[i + 3]));
        assert.ok(swing > MIN_LEG_SWING, `${gaitClip} ${bone} swings ${swing.toFixed(4)}`);
      }
    });
  }

  const walkSpeed = hero.clips.find((c) => c.name === "walk")?.speedMps ?? 0;
  const runSpeed = hero.clips.find((c) => c.name === "run")?.speedMps ?? 0;
  for (const [name, speed] of [["walk", walkSpeed], ["run", runSpeed]] as const) {
    test(`${hero.id} ${name}: the manifest speed (${speed} m/s) is the stride measured on the GLB (±${MAX_STRIDE_ERROR_MPS} m/s)`, () => {
      // The ground speed at which the firmly planted foot slides least, played alone at rate 1.
      let best = { speed: 0, median: Infinity };
      for (let v = speed * 0.6; v <= speed * 1.4; v += STRIDE_SCAN_STEP_MPS) {
        const median = quantile(clipSlide(gltf, name, v, FIRM_GROUND_Y), 0.5);
        if (median < best.median) best = { speed: v, median };
      }
      assert.ok(Math.abs(best.speed - speed) <= MAX_STRIDE_ERROR_MPS, `least slide at ${best.speed.toFixed(3)} m/s (median ${best.median.toFixed(3)} m/s)`);
    });
  }

  test(`${hero.id}: walk and run are in step (left foot leads at the same gait phase, within ${MAX_PHASE_GAP})`, () => {
    const walkPhase = leftFootForwardPhase(gltf, "walk");
    const runPhase = leftFootForwardPhase(gltf, "run");
    assert.ok(circularGap(walkPhase, runPhase) < MAX_PHASE_GAP, `walk ${walkPhase.toFixed(3)} vs run ${runPhase.toFixed(3)}`);
  });

  test(`${hero.id} run at CT1 running speed (${CT1_RUN_SPEED_MPS.toFixed(2)} m/s): the capped cadence keeps the planted foot slide small`, () => {
    const slide = plantedSlide(gltf, hero, CT1_RUN_SPEED_MPS);
    assert.ok(slide.length > 50, `a foot is planted for long enough to measure (${slide.length} samples)`);
    const median = quantile(slide, 0.5);
    assert.ok(median < MAX_CT1_RUN_SLIDE_MEDIAN, `planted-foot speed median ${median.toFixed(3)} m/s`);
  });

  test(`${hero.id} run: the clip is a run, not a jog (stride >= ${MIN_RUN_SPEED_MPS} m/s)`, () => {
    assert.ok(runSpeed >= MIN_RUN_SPEED_MPS, `run speed_mps ${runSpeed}`);
  });

  // The manifest walk and run speeds each play their clip alone through the gait mixer (heroGait).
  const plantedCases = [
    ["walk at its manifest speed", walkSpeed, MAX_SLIDE_P10, MAX_SLIDE_MEDIAN],
    ["run at its manifest speed", runSpeed, MAX_RUN_SLIDE_P10, MAX_RUN_SLIDE_MEDIAN],
  ] as const;
  for (const [label, speed, maxP10, maxMedian] of plantedCases) {
    test(`${hero.id} ${label} (${speed.toFixed(2)} m/s): the planted foot does not slide`, () => {
      const slide = plantedSlide(gltf, hero, speed);
      assert.ok(slide.length > 50, `a foot is planted for long enough to measure (${slide.length} samples)`);
      const p10 = quantile(slide, 0.1);
      const median = quantile(slide, 0.5);
      assert.ok(p10 < maxP10, `planted-foot speed p10 ${p10.toFixed(3)} m/s`);
      assert.ok(median < maxMedian, `planted-foot speed median ${median.toFixed(3)} m/s`);
    });
  }
}
