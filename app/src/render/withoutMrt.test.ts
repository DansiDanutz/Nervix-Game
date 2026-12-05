// Run from app/: node --test src/render/withoutMrt.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { withoutMrt } from "./withoutMrt.ts";

function fakeRenderer(initial: unknown) {
  let mrt = initial;
  const seen: unknown[] = [];
  return {
    getMRT: () => mrt,
    setMRT: (next: unknown) => {
      mrt = next;
    },
    seen,
    draw: () => {
      seen.push(mrt);
      return "drawn";
    },
  };
}

test("draws with no MRT while a pass's MRT is set, then restores it", () => {
  const passMrt = { outputs: ["output", "normal"] };
  const r = fakeRenderer(passMrt);
  assert.equal(withoutMrt(r, r.draw), "drawn");
  assert.deepEqual(r.seen, [null]);
  assert.equal(r.getMRT(), passMrt);
});

test("restores the MRT even when the draw throws", () => {
  const passMrt = { outputs: ["output"] };
  const r = fakeRenderer(passMrt);
  assert.throws(() => withoutMrt(r, () => {
    throw new Error("boom");
  }), /boom/);
  assert.equal(r.getMRT(), passMrt);
});

test("a renderer without MRT state (WebGL) just draws", () => {
  let drawn = 0;
  assert.equal(withoutMrt({}, () => ++drawn), 1);
});
