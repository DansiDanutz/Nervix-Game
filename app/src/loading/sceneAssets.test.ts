import test from "node:test";
import assert from "node:assert/strict";
import { createSceneAssets } from "./sceneAssets.ts";

test("the scene is idle until a load starts and again once every item is in", () => {
  const assets = createSceneAssets();
  const seen: boolean[] = [];
  assets.subscribe(() => seen.push(assets.idle()));
  assert.equal(assets.idle(), true);
  assets.progress(1, 3);
  assert.equal(assets.idle(), false);
  assets.progress(3, 3);
  assert.equal(assets.idle(), true);
  assert.deepEqual(seen, [false, true]);
});

test("a load error still counts the item as done", () => {
  const assets = createSceneAssets();
  assets.progress(0, 2);
  assets.progress(2, 2);
  assert.equal(assets.idle(), true);
});
