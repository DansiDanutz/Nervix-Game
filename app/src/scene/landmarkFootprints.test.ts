// Run from app/: node --test src/scene/landmarkFootprints.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NO_FOOTPRINTS, createFootprintStore, footprintFromBox } from "./landmarkFootprints.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("the store starts empty, notifies on a new value and not on the same one", () => {
  const store = createFootprintStore();
  let calls = 0;
  const off = store.subscribe(() => { calls += 1; });
  assert.equal(store.get(), NO_FOOTPRINTS);
  const measured = Object.freeze({ cafe_terrace: { minX: -8, maxX: 2.8, minZ: 5.7, maxZ: 9.8 } });
  store.set(measured);
  store.set(measured);
  assert.equal(store.get(), measured);
  assert.equal(calls, 1);
  off();
  store.set(NO_FOOTPRINTS);
  assert.equal(calls, 1);
});

test("a bounding box becomes a frozen ground rectangle, rounded to centimetres", () => {
  const f = footprintFromBox({ x: -8.0041, z: 5.6999 }, { x: 2.8, z: 9.8049 });
  assert.deepEqual(f, { minX: -8, maxX: 2.8, minZ: 5.7, maxZ: 9.8 });
  assert.ok(Object.isFrozen(f));
});

test("the square measures the landmark objects when it loads and clears them when it goes", () => {
  const hook = read("./useLandmarkFootprints.ts");
  assert.match(hook, /for \(const name of LANDMARK_OBJECTS\)/);
  assert.match(hook, /landmarkFootprints\.set\(Object\.freeze\(measured\)\)/);
  assert.match(hook, /return \(\) => landmarkFootprints\.set\(NO_FOOTPRINTS\)/);
  assert.match(read("./ArrivalSquare.tsx"), /useLandmarkFootprints\(root\)/);
});
