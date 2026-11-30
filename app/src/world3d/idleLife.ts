/**
 * Idle life: a small additive layer over the idle clip so a standing figure breathes, shifts its
 * weight and now and then glances aside instead of looping one clip in lockstep.
 *
 * - A 0.25 Hz chest breath (a slight chest pitch).
 * - A slow weight shift: the spine leans a little to one side, easing to a new seeded lean every
 *   SHIFT_MIN_S..SHIFT_MAX_S.
 * - An occasional head glance: the head turns a little, holds, and returns.
 *
 * The layer is scaled by the idle clip's weight (locomotion clipWeights, talk share removed), so
 * walk, run and talk play exactly as authored. Bones are found by a name map that covers the K1
 * 18-joint rig and the AV2 (Mixamo-named) heroes; a missing bone is simply skipped.
 *
 * Per frame it allocates nothing: the clock and rig are created once per dressed figure and
 * updated in place (an explicit, documented exception to the immutable style, for 60 fps).
 * Imports three only, so it is unit-tested with Node type stripping (idleLife.test.ts).
 */
import * as THREE from "three";

/** Breathing rate (Hz) and chest pitch (rad) at the top of a breath. */
export const BREATH_HZ = 0.25;
export const BREATH_PITCH = 0.018;
/** Weight shift: lean (rad) about the forward axis, re-picked every SHIFT_MIN_S..SHIFT_MAX_S, eased at SHIFT_EASE (1/s). */
export const SHIFT_LEAN = 0.03;
export const SHIFT_MIN_S = 4;
export const SHIFT_MAX_S = 7;
const SHIFT_EASE = 0.8;
/** Head glance: turn (rad) about the up axis, held GLANCE_HOLD_S, one every GLANCE_MIN_S..GLANCE_MAX_S. */
export const GLANCE_YAW = 0.28;
export const GLANCE_MIN_S = 6;
export const GLANCE_MAX_S = 11;
export const GLANCE_HOLD_S = 1.6;
const GLANCE_EASE = 3;
/** The neck takes this share of the glance, the head the rest. */
const NECK_SHARE = 0.35;
/** The spine carries this share of the breath, the chest the rest. */
const SPINE_BREATH_SHARE = 0.3;

/** Bone names per role, K1 first then the AV2 Mixamo names. */
export const IDLE_BONE_NAMES = Object.freeze({
  spine: Object.freeze(["spine", "Spine"]),
  chest: Object.freeze(["chest", "Spine2", "Spine1"]),
  neck: Object.freeze(["neck", "Neck"]),
  head: Object.freeze(["head", "Head"]),
});
export type IdleRole = keyof typeof IDLE_BONE_NAMES;

/** The idle-life timeline for one figure. Mutable on purpose: stepped in place every frame. */
export interface IdleClock {
  time: number;
  rng: number;
  /** Current and target lean (rad), and when the next target is picked (s). */
  lean: number;
  leanTo: number;
  nextShift: number;
  /** Current and target glance (rad), when it returns (s) and when the next one starts (s). */
  glance: number;
  glanceTo: number;
  glanceEnd: number;
  nextGlance: number;
  /** Chest pitch (rad) from the breath. */
  breath: number;
}

/** A small deterministic PRNG step (mulberry32); returns [0, 1) and the next state. */
function nextRandom(clock: IdleClock): number {
  clock.rng = (clock.rng + 0x6d2b79f5) | 0;
  let t = clock.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const between = (clock: IdleClock, lo: number, hi: number) => lo + (hi - lo) * nextRandom(clock);

/** A seeded string or number to a 32-bit PRNG state (figures with different seeds drift apart). */
export function idleSeed(key: string | number): number {
  const text = String(key);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h | 0;
}

export function createIdleClock(seed: number): IdleClock {
  const clock: IdleClock = { time: 0, rng: seed | 0, lean: 0, leanTo: 0, nextShift: 0, glance: 0, glanceTo: 0, glanceEnd: 0, nextGlance: 0, breath: 0 };
  clock.time = between(clock, 0, 1 / BREATH_HZ); // out of phase with other figures
  clock.nextShift = clock.time + between(clock, 0.5, SHIFT_MIN_S);
  clock.nextGlance = clock.time + between(clock, GLANCE_MIN_S * 0.5, GLANCE_MAX_S);
  return clock;
}

const easeToward = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));

/** Advances the clock by `dt` seconds in place. Deterministic for a seed and step sequence. */
export function stepIdleClock(clock: IdleClock, dt: number): void {
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  clock.time += step;
  const t = clock.time;
  if (t >= clock.nextShift) {
    clock.leanTo = between(clock, -SHIFT_LEAN, SHIFT_LEAN);
    clock.nextShift = t + between(clock, SHIFT_MIN_S, SHIFT_MAX_S);
  }
  if (t >= clock.nextGlance) {
    const side = nextRandom(clock) < 0.5 ? -1 : 1;
    clock.glanceTo = side * between(clock, GLANCE_YAW * 0.5, GLANCE_YAW);
    clock.glanceEnd = t + GLANCE_HOLD_S;
    clock.nextGlance = t + between(clock, GLANCE_MIN_S, GLANCE_MAX_S);
  }
  if (t >= clock.glanceEnd) clock.glanceTo = 0;
  clock.lean = easeToward(clock.lean, clock.leanTo, SHIFT_EASE, step);
  clock.glance = easeToward(clock.glance, clock.glanceTo, GLANCE_EASE, step);
  clock.breath = BREATH_PITCH * 0.5 * (1 - Math.cos(2 * Math.PI * BREATH_HZ * t));
}

/** One bone's additive layer: its rotation axes in bone space and the last values it wrote. */
interface IdleJoint {
  readonly bone: THREE.Bone;
  /** The figure's right (pitch), forward (lean) and up (turn) axes in this bone's local space. */
  readonly right: THREE.Vector3;
  readonly forward: THREE.Vector3;
  readonly up: THREE.Vector3;
  /** The quaternion before and after the last offset, to undo it when no clip rewrote the bone. */
  readonly base: THREE.Quaternion;
  readonly written: THREE.Quaternion;
  primed: boolean;
}

export interface IdleRig {
  readonly joints: Readonly<Partial<Record<IdleRole, IdleJoint>>>;
  /** Scratch quaternions, reused every frame. */
  readonly offset: THREE.Quaternion;
  readonly part: THREE.Quaternion;
}

/** The first bone under `root` whose name is in `names` (in name order), or null. */
function findBone(root: THREE.Object3D, names: readonly string[]): THREE.Bone | null {
  const bones = new Map<string, THREE.Bone>();
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone && !bones.has(o.name)) bones.set(o.name, o as THREE.Bone);
  });
  for (const name of names) {
    const bone = bones.get(name);
    if (bone) return bone;
  }
  return null;
}

/** `axis` (in the figure root's space) expressed in `bone`'s local space, from the current pose. */
function localAxis(root: THREE.Object3D, bone: THREE.Bone, axis: THREE.Vector3): THREE.Vector3 {
  const rootQ = root.getWorldQuaternion(new THREE.Quaternion());
  const boneQ = bone.getWorldQuaternion(new THREE.Quaternion());
  const rel = rootQ.invert().multiply(boneQ); // bone orientation relative to the root
  return axis.clone().applyQuaternion(rel.invert()).normalize();
}

function joint(root: THREE.Object3D, bone: THREE.Bone): IdleJoint {
  return {
    bone,
    right: localAxis(root, bone, new THREE.Vector3(1, 0, 0)),
    forward: localAxis(root, bone, new THREE.Vector3(0, 0, 1)),
    up: localAxis(root, bone, new THREE.Vector3(0, 1, 0)),
    base: new THREE.Quaternion(),
    written: new THREE.Quaternion(),
    primed: false,
  };
}

/**
 * The idle rig for a dressed figure (built once, at dress time, in its bind or first pose), or null
 * when none of the bones exist. The spine and chest are distinct bones or the chest is dropped.
 */
export function createIdleRig(root: THREE.Object3D): IdleRig | null {
  root.updateMatrixWorld(true);
  const found = Object.fromEntries(
    (Object.keys(IDLE_BONE_NAMES) as IdleRole[]).map((role) => [role, findBone(root, IDLE_BONE_NAMES[role])]),
  ) as Record<IdleRole, THREE.Bone | null>;
  if (found.chest && found.chest === found.spine) found.chest = null;
  const joints: Partial<Record<IdleRole, IdleJoint>> = {};
  for (const role of Object.keys(found) as IdleRole[]) {
    const bone = found[role];
    if (bone) joints[role] = joint(root, bone);
  }
  if (Object.keys(joints).length === 0) return null;
  return Object.freeze({ joints: Object.freeze(joints), offset: new THREE.Quaternion(), part: new THREE.Quaternion() });
}

/** Rotates `j` by `pitch`, `lean` and `turn` (rad, figure axes) on top of its current pose. */
function offsetJoint(rig: IdleRig, j: IdleJoint | undefined, pitch: number, lean: number, turn: number): void {
  if (!j) return;
  const q = j.bone.quaternion;
  // No clip wrote this bone since our last offset: undo it, so offsets never accumulate.
  if (j.primed && q.equals(j.written)) q.copy(j.base);
  j.base.copy(q);
  rig.offset.setFromAxisAngle(j.right, pitch);
  rig.offset.multiply(rig.part.setFromAxisAngle(j.forward, lean));
  rig.offset.multiply(rig.part.setFromAxisAngle(j.up, turn));
  q.multiply(rig.offset);
  j.written.copy(q);
  j.primed = true;
}

/**
 * Layers the clock's breath, lean and glance onto the rig's bones, scaled by `weight` (the idle
 * clip's weight, 0..1). Call right after mixer.update(). Allocates nothing.
 */
export function applyIdleLife(rig: IdleRig, clock: IdleClock, weight: number): void {
  const w = Math.min(1, Math.max(0, Number.isFinite(weight) ? weight : 0));
  const { spine, chest, neck, head } = rig.joints;
  const breath = clock.breath * w;
  const chestBreath = chest ? breath * (1 - SPINE_BREATH_SHARE) : 0;
  const spineBreath = chest ? breath * SPINE_BREATH_SHARE : breath;
  // Breathing in lifts the chest: a slight backward pitch (negative about the figure's right axis).
  offsetJoint(rig, spine, -spineBreath, clock.lean * w, 0);
  offsetJoint(rig, chest, -chestBreath, 0, 0);
  const glance = clock.glance * w;
  offsetJoint(rig, neck, 0, 0, glance * NECK_SHARE);
  offsetJoint(rig, head, breath * 0.5, -clock.lean * w * 0.5, glance * (neck ? 1 - NECK_SHARE : 1));
}
