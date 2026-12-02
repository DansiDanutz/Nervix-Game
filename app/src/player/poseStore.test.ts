// Run from app/: node --test src/player/poseStore.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { POSE_INTERVAL_MS, createPoseStore, playerPose } from "./poseStore.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("the store starts with no pose and keeps the first one offered", () => {
  const store = createPoseStore();
  assert.equal(store.get(), null);
  store.write(17.5, 0.6, 1.57, 1000);
  assert.deepEqual(store.get(), { x: 17.5, z: 0.6, yaw: 1.57 });
  assert.ok(Object.isFrozen(store.get()));
});

test("a pose is kept at most about ten times a second, however often it is offered", () => {
  assert.equal(POSE_INTERVAL_MS, 100);
  const store = createPoseStore();
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  // One second of 60 fps frames, turning all the while.
  for (let frame = 0; frame < 60; frame++) store.write(0, 0, frame * 0.01, 1000 + (frame * 1000) / 60);
  assert.ok(calls >= 9 && calls <= 10, `${calls} notifications in a second`);
});

test("an unchanged pose never notifies; the same reference is returned until it changes", () => {
  const store = createPoseStore();
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  store.write(1, 2, 0.5, 0);
  const first = store.get();
  for (let t = 100; t <= 5000; t += 16) store.write(1, 2, 0.5, t);
  assert.equal(calls, 1);
  assert.equal(store.get(), first, "useSyncExternalStore needs a stable snapshot");
});

test("each of x, z and yaw counts as a change", () => {
  const store = createPoseStore();
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  store.write(1, 2, 0.5, 0);
  store.write(1.5, 2, 0.5, 200);
  store.write(1.5, 2.5, 0.5, 400);
  store.write(1.5, 2.5, 0.75, 600);
  assert.equal(calls, 4);
  assert.deepEqual(store.get(), { x: 1.5, z: 2.5, yaw: 0.75 });
});

test("the pose the player stops at is kept: the write held back by the interval lands on a later frame", () => {
  const store = createPoseStore();
  store.write(0, 0, 0, 1000);
  store.write(0, 0, 0.2, 1016);
  assert.deepEqual(store.get(), { x: 0, z: 0, yaw: 0 }, "too soon");
  // The controller offers the pose every frame, moving or not.
  store.write(0, 0, 0.2, 1032);
  store.write(0, 0, 0.2, 1100);
  assert.deepEqual(store.get(), { x: 0, z: 0, yaw: 0.2 });
});

test("a pose that is not a number is refused", () => {
  const store = createPoseStore();
  store.write(1, 2, 0.5, 0);
  store.write(Number.NaN, 2, 0.5, 500);
  store.write(1, Number.POSITIVE_INFINITY, 0.5, 1000);
  assert.deepEqual(store.get(), { x: 1, z: 2, yaw: 0.5 });
});

test("an unsubscribed listener hears nothing more", () => {
  const store = createPoseStore();
  let calls = 0;
  const off = store.subscribe(() => { calls += 1; });
  store.write(1, 2, 0.5, 0);
  off();
  store.write(3, 4, 0.5, 1000);
  assert.equal(calls, 1);
});

test("a custom interval is honoured, and the running client has one store", () => {
  const store = createPoseStore(500);
  store.write(0, 0, 0, 0);
  store.write(1, 0, 0, 499);
  assert.equal(store.get()!.x, 0);
  store.write(1, 0, 0, 500);
  assert.equal(store.get()!.x, 1);
  assert.equal(typeof playerPose.write, "function");
});

test("the player controller offers its pose every frame, next to the position callback", () => {
  const controller = read("./PlayerController.tsx");
  assert.match(controller, /import \{ playerPose \} from "\.\/poseStore";/);
  assert.match(controller, /playerPose\.write\(g\.position\.x, g\.position\.z, look\.current\.yaw, nowPos\);/);
});
