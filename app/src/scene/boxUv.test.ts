// Run from app/: node --test src/scene/boxUv.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { boxProjectUv } from "./boxUv.ts";

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const near = (a: ArrayLike<number>, b: readonly number[]) =>
  assert.deepEqual(Array.from(a, (x) => Math.round(x * 1e6) / 1e6), b.map((x) => Math.round(x * 1e6) / 1e6));

test("a floor takes its UVs from x and z (Blender x and y), one repeat per metresPerRepeat", () => {
  const uv = boxProjectUv([0, 0, 0, 1.2, 0, 0, 0, 0, -0.6], [0, 1, 0, 0, 1, 0, 0, 1, 0], IDENTITY, 0.6);
  near(uv, [0, 1, 2, 1, 0, 0]);
});

test("a wall facing the entrance (+z) takes x and height; a side wall (+x) takes -z and height", () => {
  near(boxProjectUv([0.6, 1.2, 0], [0, 0, 1], IDENTITY, 0.6), [1, -1]);
  near(boxProjectUv([5, 0.6, -1.2], [-1, 0, 0], IDENTITY, 0.6), [2, 0]);
});

test("the matrix places the vertex in the world, so neighbouring objects line up", () => {
  const moved = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.6, 0, 0, 1]; // translate x by 0.6
  near(boxProjectUv([0, 0, 0], [0, 1, 0], moved, 0.6), [1, 1]);
  // A quarter turn about y turns a +x face into a -z face (Blender +y), projected on x and height.
  const turned = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1];
  near(boxProjectUv([0, 0.6, 0.6], [1, 0, 0], turned, 0.6), [1, 0]);
});

test("rejects mismatched buffers and a non-positive repeat", () => {
  assert.throws(() => boxProjectUv([0, 0, 0], [0, 1], IDENTITY, 1), RangeError);
  assert.throws(() => boxProjectUv([0, 0, 0], [0, 1, 0], IDENTITY, 0), RangeError);
});
