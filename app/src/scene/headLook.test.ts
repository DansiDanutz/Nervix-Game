// Run from app/: node --test src/scene/headLook.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { INITIAL_LOOK, MAX_LOOK_RAD, NOD_S, nodAngle, stepLook, type Look } from "./headLook.ts";

const settle = (offset: number | null, from: Look = INITIAL_LOOK) =>
  Array.from({ length: 180 }).reduce<Look>((look) => stepLook(look, offset, 1 / 60), from);

test("the head turns to the player smoothly and never further than a neck can", () => {
  const first = stepLook(INITIAL_LOOK, 1, 1 / 60);
  assert.ok(first.yaw > 0 && first.yaw < 0.05);
  assert.ok(Math.abs(settle(0.5).yaw - 0.5) < 0.02);
  assert.ok(settle(1.4).yaw <= MAX_LOOK_RAD + 0.02);
});

test("nobody twists the neck to look behind them", () => {
  assert.equal(settle(Math.PI).yaw, 0);
});

test("the head comes back when there is nobody to look at", () => {
  assert.ok(Math.abs(settle(null, settle(0.8)).yaw) < 0.02);
});

test("a nod goes down and comes back up, once", () => {
  assert.equal(nodAngle(0), 0);
  assert.ok(nodAngle(NOD_S / 2) > 0.1);
  assert.equal(nodAngle(NOD_S), 0);
  assert.equal(nodAngle(NOD_S + 1), 0);
});
