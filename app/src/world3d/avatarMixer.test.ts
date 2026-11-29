// Run: node --test app/src/world3d/avatarMixer.test.ts (Node type stripping; three core only)
// Regression for the StrictMode crash: React 19 dev runs every effect mount -> cleanup -> mount.
// Reusing AnimationActions across AnimationMixer.uncacheRoot() threw
// "Cannot set properties of undefined (setting '_cacheIndex')" in AnimationMixer._lendBinding,
// so every skinned avatar fell back to the pawn.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { actionWeights, bindClipActions } from "./avatarMixer.ts";

const NAMES = ["idle", "walk", "run"] as const;

function rig() {
  const root = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = "hips";
  root.add(hips);
  const track = (name: string) =>
    new THREE.AnimationClip(name, 1, [new THREE.QuaternionKeyframeTrack("hips.quaternion", [0, 1], [0, 0, 0, 1, 0, 0, 0.7071, 0.7071])]);
  const clips = NAMES.map(track);
  return { root, clips, mixer: new THREE.AnimationMixer(root) };
}

test("mount, cleanup, mount on one mixer (StrictMode) plays again without throwing", () => {
  const { root, clips, mixer } = rig();
  const first = bindClipActions(mixer, root, clips, NAMES);
  mixer.update(0.016);
  first.release();
  const second = bindClipActions(mixer, root, clips, NAMES);
  assert.doesNotThrow(() => mixer.update(0.016));
  assert.deepEqual(second.actions.map((a) => a.name), [...NAMES]);
  assert.ok(second.actions.every(({ action }) => action.isRunning()), "every clip is playing after the remount");
  for (const { action } of second.actions) {
    assert.ok(!first.actions.some((a) => a.action === action), "the remount gets fresh actions, never the uncached ones");
  }
});

test("bound actions start at weight 0 so locomotion fades them in", () => {
  const { root, clips, mixer } = rig();
  const { actions } = bindClipActions(mixer, root, clips, NAMES);
  assert.ok(actions.every(({ action }) => action.getEffectiveWeight() === 0));
  assert.ok(Object.isFrozen(actions));
});

test("a clip missing from the GLB is skipped, never an undefined action", () => {
  const { root, clips, mixer } = rig();
  const { actions } = bindClipActions(mixer, root, clips.slice(0, 2), NAMES);
  assert.deepEqual(actions.map((a) => a.name), ["idle", "walk"]);
});

test("release stops every action and frees the root's bindings", () => {
  const { root, clips, mixer } = rig();
  const bound = bindClipActions(mixer, root, clips, NAMES);
  mixer.update(0.016);
  bound.release();
  assert.ok(bound.actions.every(({ action }) => !action.isRunning()));
  assert.equal(mixer.stats.actions.total, 0);
  assert.equal(mixer.stats.bindings.total, 0);
});

test("actionWeights counts a gait clip posed by hand at time scale 0, and nothing once released", () => {
  const { root, clips, mixer } = rig();
  const bound = bindClipActions(mixer, root, clips, NAMES);
  const [idle, walk] = bound.actions;
  idle.action.setEffectiveWeight(0.25);
  walk.action.setEffectiveWeight(0.75).setEffectiveTimeScale(0);
  mixer.update(0.016);
  assert.deepEqual(actionWeights(bound.actions), [
    { name: "idle", weight: 0.25 },
    { name: "walk", weight: 0.75 },
    { name: "run", weight: 0 },
  ]);
  bound.release();
  assert.ok(actionWeights(bound.actions).every((a) => a.weight === 0));
});

test("SkinnedAvatar binds its actions inside the effect, never in a memo that outlives the cleanup", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("./SkinnedAvatar.tsx", import.meta.url), "utf8");
  // One gait mixer hook serves the K1 and the AV2 hero figure: it binds on the figure root it is given.
  assert.match(source, /useEffect\(\(\) => \{\s+const next = bindClipActions\(mixer, root, animations, CLIPS\);/);
  assert.match(source, /next\.release\(\);/);
  assert.doesNotMatch(source, /clipAction\(/, "actions are created only through bindClipActions");
});
