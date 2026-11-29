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
const SOLE_Y = 0.06;
const MAX_SLIDE_P10 = 0.1;
const MAX_SLIDE_MEDIAN = 0.15;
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
  const gait = heroGait(speeds.walk, speeds.run);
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
    const speed = hero.clips.find((c) => c.name === gaitClip)?.speedMps ?? 0;
    test(`${hero.id} ${gaitClip} at its manifest speed (${speed} m/s): the planted foot does not slide`, () => {
      const slide = plantedSlide(gltf, hero, speed);
      assert.ok(slide.length > 50, `a foot is planted for long enough to measure (${slide.length} samples)`);
      const p10 = quantile(slide, 0.1);
      const median = quantile(slide, 0.5);
      assert.ok(p10 < MAX_SLIDE_P10, `planted-foot speed p10 ${p10.toFixed(3)} m/s`);
      assert.ok(median < MAX_SLIDE_MEDIAN, `planted-foot speed median ${median.toFixed(3)} m/s`);
    });
  }
}
