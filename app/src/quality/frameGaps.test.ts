// Run from app/: node --test src/quality/frameGaps.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { FRAME_GAP_FLOOR_MS, longestGap } from "./frameGaps.ts";

test("returns the longest gap inside the window", () => {
  const gaps = [{ at: 1000, ms: 180 }, { at: 2000, ms: 5200 }, { at: 3000, ms: 240 }];
  assert.deepEqual(longestGap(gaps, 500, 3500), { at: 2000, ms: 5200 });
});

test("ignores gaps that ended before the window or began after it", () => {
  const gaps = [{ at: 400, ms: 9000 }, { at: 1000, ms: 180 }, { at: 9000, ms: 5000 }];
  assert.deepEqual(longestGap(gaps, 500, 3500), { at: 1000, ms: 180 });
});

test("counts a freeze that began inside the window and ended after it", () => {
  // The first real frame after the precompile: it starts at the window's last second and runs past it.
  const gaps = [{ at: 1000, ms: 180 }, { at: 4600, ms: 1150 }];
  assert.deepEqual(longestGap(gaps, 500, 3500), { at: 4600, ms: 1150 });
});

test("counts a freeze that began before the window and ended inside it", () => {
  assert.deepEqual(longestGap([{ at: 600, ms: 3000 }], 500, 3500), { at: 600, ms: 3000 });
});

test("the window bounds are inclusive", () => {
  assert.deepEqual(longestGap([{ at: 500, ms: 150 }], 500, 3500), { at: 500, ms: 150 });
  assert.deepEqual(longestGap([{ at: 3700, ms: 200 }], 500, 3500), { at: 3700, ms: 200 }, "began exactly at the end");
  assert.equal(longestGap([{ at: 3701, ms: 200 }], 500, 3500), null);
});

test("no gap in the window is null, and the input is not changed", () => {
  const gaps = Object.freeze([Object.freeze({ at: 100, ms: 300 })]);
  assert.equal(longestGap(gaps, 500, 3500), null);
  assert.equal(longestGap([], 0, 1), null);
});

test("the floor keeps ordinary dropped frames out of the record", () => {
  assert.ok(FRAME_GAP_FLOOR_MS >= 50 && FRAME_GAP_FLOOR_MS <= 200);
});
