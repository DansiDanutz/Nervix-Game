// Run from app/: node --test src/scene/walkerManners.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { ATTEND_S, INITIAL_MANNERS, NOTICE_M, REARM_M, blocksWay, stepManners, type Manners, type MannersInput } from "./walkerManners.ts";
import { BUBBLE_LIFETIME_S, REARM_DISTANCE_M, TRIGGER_DISTANCE_M } from "../world/townsfolkLines.ts";

const near: MannersInput = { dtS: 0.1, awake: true, standing: false, distanceM: 2, blocked: false, facingPath: false };
const far: MannersInput = { ...near, distanceM: REARM_M + 1 };
const run = (state: Manners, input: MannersInput, seconds: number) =>
  Array.from({ length: Math.round(seconds / input.dtS) }).reduce<Manners>((s) => stepManners(s, input), state);

test("a walker stops for a player who comes close", () => {
  assert.equal(stepManners(INITIAL_MANNERS, near).phase, "attending");
  assert.equal(stepManners(INITIAL_MANNERS, { ...near, distanceM: NOTICE_M + 0.1 }).phase, "walking");
});

test("nobody reacts before the player has moved, so the first frame is unchanged", () => {
  assert.equal(stepManners(INITIAL_MANNERS, { ...near, awake: false }).phase, "walking");
});

test("a walker turns back to the path before walking on, and does not stop again until the player has left", () => {
  const done = run(INITIAL_MANNERS, near, ATTEND_S + 0.3);
  assert.equal(done.phase, "returning");
  const walking = stepManners(done, { ...near, facingPath: true });
  assert.equal(walking.phase, "walking");
  assert.equal(run(walking, near, 5).phase, "walking");
  assert.equal(stepManners(stepManners(walking, far), near).phase, "attending");
});

test("a walker never walks through a player standing in the way", () => {
  assert.equal(run(INITIAL_MANNERS, { ...near, blocked: true }, ATTEND_S * 3).phase, "attending");
  const walking: Manners = { phase: "walking", armed: false, attendedS: 0 };
  assert.equal(stepManners(walking, { ...near, blocked: true }).phase, "attending");
});

test("someone standing still keeps facing the player until they leave", () => {
  const attending = run(INITIAL_MANNERS, { ...near, standing: true }, ATTEND_S * 3);
  assert.equal(attending.phase, "attending");
  assert.equal(stepManners(attending, { ...far, standing: true }).phase, "returning");
});

test("only a player close by and ahead blocks the way", () => {
  assert.equal(blocksWay(0, { x: 0, z: 0 }, { x: 0, z: 1 }), true);
  assert.equal(blocksWay(0, { x: 0, z: 0 }, { x: 0, z: -1 }), false);
  assert.equal(blocksWay(0, { x: 0, z: 0 }, { x: 0, z: 3 }), false);
});

test("the stop goes with the greeting", () => {
  assert.equal(NOTICE_M, TRIGGER_DISTANCE_M);
  assert.equal(REARM_M, REARM_DISTANCE_M);
  assert.ok(ATTEND_S >= BUBBLE_LIFETIME_S);
});
