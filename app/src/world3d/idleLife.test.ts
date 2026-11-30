// Run: node --test app/src/world3d/idleLife.test.ts (Node type stripping; three core only)
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  BREATH_HZ, BREATH_PITCH, GLANCE_YAW, SHIFT_LEAN, SHIFT_MAX_S, SHIFT_MIN_S,
  applyIdleLife, createIdleClock, createIdleRig, idleSeed, stepIdleClock, type IdleClock,
} from "./idleLife.ts";

const DT = 1 / 60;

/** A bone chain named like `names`, each 0.2 m above its parent, with an optional rest rotation. */
function chain(names: readonly string[], restTurn = 0): { root: THREE.Group; bones: THREE.Bone[] } {
  const root = new THREE.Group();
  const bones = names.map((name) => Object.assign(new THREE.Bone(), { name }));
  bones.forEach((b, i) => {
    b.position.y = 0.2;
    b.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), restTurn);
    (i === 0 ? root : bones[i - 1]).add(b);
  });
  return { root, bones };
}

const K1 = ["root", "hips", "spine", "chest", "neck", "head"];
const AV2 = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head"];

function run(clock: IdleClock, seconds: number, each?: (c: IdleClock) => void): void {
  for (let t = 0; t < seconds; t += DT) {
    stepIdleClock(clock, DT);
    each?.(clock);
  }
}

test("the clock is deterministic per seed and differs between seeds", () => {
  const a = createIdleClock(idleSeed("k1"));
  const b = createIdleClock(idleSeed("k1"));
  const c = createIdleClock(idleSeed("a15_traveler"));
  run(a, 20);
  run(b, 20);
  run(c, 20);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test("the breath is a 0.25 Hz chest pitch within its amplitude", () => {
  const clock = createIdleClock(1);
  let peak = 0;
  run(clock, 1 / BREATH_HZ, (c) => {
    peak = Math.max(peak, c.breath);
    assert.ok(c.breath >= 0 && c.breath <= BREATH_PITCH + 1e-12);
  });
  assert.ok(peak > BREATH_PITCH * 0.95, `breath peaked at ${peak}`);
  const t0 = clock.breath;
  run(clock, 1 / BREATH_HZ);
  assert.ok(Math.abs(clock.breath - t0) < 1e-3, "one breath per four seconds");
});

test("the weight shift re-picks every 4-7 s, the lean and glance stay small", () => {
  const clock = createIdleClock(idleSeed("npc-7"));
  const picks: number[] = [];
  let last = clock.nextShift;
  let glanced = 0;
  run(clock, 120, (c) => {
    if (c.nextShift !== last) {
      picks.push(c.nextShift - c.time);
      last = c.nextShift;
    }
    assert.ok(Math.abs(c.lean) <= SHIFT_LEAN + 1e-12);
    assert.ok(Math.abs(c.glance) <= GLANCE_YAW + 1e-12);
    glanced = Math.max(glanced, Math.abs(c.glance));
  });
  assert.ok(picks.length >= 15, `${picks.length} shifts in two minutes`);
  for (const gap of picks) assert.ok(gap >= SHIFT_MIN_S - DT && gap <= SHIFT_MAX_S + DT, `gap ${gap}`);
  assert.ok(glanced > GLANCE_YAW * 0.3, "the head glances now and then");
});

test("a bad dt never breaks the clock", () => {
  const clock = createIdleClock(3);
  const before = clock.time;
  stepIdleClock(clock, Number.NaN);
  stepIdleClock(clock, -1);
  assert.equal(clock.time, before);
  assert.ok(Number.isFinite(clock.breath));
});

test("the rig finds the K1 and AV2 spine, chest, neck and head by name", () => {
  const k1 = createIdleRig(chain(K1).root);
  assert.deepEqual(Object.keys(k1?.joints ?? {}).sort(), ["chest", "head", "neck", "spine"]);
  assert.equal(k1?.joints.chest?.bone.name, "chest");
  const av2 = createIdleRig(chain(AV2).root);
  assert.equal(av2?.joints.spine?.bone.name, "Spine");
  assert.equal(av2?.joints.chest?.bone.name, "Spine2");
  assert.equal(av2?.joints.head?.bone.name, "Head");
});

test("missing bones are skipped; a rig with none is null and nothing throws", () => {
  const { root, bones } = chain(["Hips", "Spine", "Head"]);
  const rig = createIdleRig(root);
  assert.ok(rig);
  assert.equal(rig.joints.neck, undefined);
  assert.equal(rig.joints.chest, undefined);
  const clock = createIdleClock(5);
  run(clock, 3, (c) => applyIdleLife(rig, c, 1));
  assert.ok(Number.isFinite(bones[2].quaternion.x));
  assert.equal(createIdleRig(chain(["foo", "bar"]).root), null);
});

test("weight 0 leaves the clip pose exactly as it was", () => {
  const { root, bones } = chain(K1, 0.1);
  const rig = createIdleRig(root);
  assert.ok(rig);
  const pose = bones.map((b) => b.quaternion.clone());
  const clock = createIdleClock(9);
  run(clock, 10, (c) => {
    bones.forEach((b, i) => b.quaternion.copy(pose[i])); // the mixer rewrites the clip pose
    applyIdleLife(rig, c, 0);
    bones.forEach((b, i) => assert.ok(b.quaternion.angleTo(pose[i]) < 1e-6));
  });
});

test("at full idle weight the chest moves a little over the clip pose, and offsets never accumulate", () => {
  const { root, bones } = chain(K1, 0.1);
  const rig = createIdleRig(root);
  assert.ok(rig);
  const chest = bones[3];
  const rest = chest.quaternion.clone();
  const clock = createIdleClock(11);
  let moved = 0;
  // No mixer rewrites the bones here: each frame must undo the last offset, not stack on it.
  run(clock, 30, (c) => {
    applyIdleLife(rig, c, 1);
    const angle = chest.quaternion.angleTo(rest);
    moved = Math.max(moved, angle);
    assert.ok(angle < BREATH_PITCH * 2, `chest drifted ${angle} rad`);
  });
  assert.ok(moved > BREATH_PITCH * 0.3, `chest moved ${moved} rad`);
});
