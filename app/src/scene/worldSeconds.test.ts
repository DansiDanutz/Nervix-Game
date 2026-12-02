// Run from app/: node --test src/scene/worldSeconds.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAX_FRAME_S, advanceSeconds } from "./worldSeconds.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("world time is the sum of the frames drawn", () => {
  const after = [0.016, 0.017, 0.016].reduce(advanceSeconds, 10);
  assert.ok(Math.abs(after - 10.049) < 1e-9);
});

test("a stalled frame or an absent tab does not fast-forward the world", () => {
  assert.equal(advanceSeconds(5, 3), 5 + MAX_FRAME_S);
});

test("time never goes backwards and ignores a broken delta", () => {
  for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(advanceSeconds(7, bad), 7, String(bad));
  }
});

test("the townsfolk and the seals keep their own time, not the fiber clock's", () => {
  // clock.elapsedTime restarts at 0 when the frame loop mode changes (scene/arrivalCompile.ts).
  for (const file of ["./Pedestrians.tsx", "./SealBeacons.tsx"]) {
    const source = read(file);
    assert.match(source, /advanceSeconds\(/, file);
    assert.doesNotMatch(source, /clock\.elapsedTime/, file);
  }
});
