// Run: node --test app/src/world/npcTalk.test.ts (Node type stripping, no deps)
import test from "node:test";
import assert from "node:assert/strict";
import { TALK_ENTER_M, TALK_EXIT_M, TALK_BLEND_RATE, easeTalk, nextTalking, withTalk } from "./npcTalk.ts";

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test("an NPC starts talking when the player comes within reach and stops only well beyond it", () => {
  assert.ok(TALK_EXIT_M > TALK_ENTER_M, "hysteresis: no flicker at the edge");
  assert.equal(nextTalking(false, TALK_ENTER_M + 0.1), false);
  assert.equal(nextTalking(false, TALK_ENTER_M - 0.1), true);
  assert.equal(nextTalking(true, (TALK_ENTER_M + TALK_EXIT_M) / 2), true, "between the thresholds the state holds");
  assert.equal(nextTalking(true, TALK_EXIT_M + 0.1), false);
});

test("no listener (or a broken distance) never talks", () => {
  assert.equal(nextTalking(true, Number.NaN), false);
  assert.equal(nextTalking(false, Number.POSITIVE_INFINITY), false);
});

test("the talk blend eases toward its target without overshoot and snaps on huge steps", () => {
  const up = easeTalk(0, true, 1 / 60);
  close(up, 1 - Math.exp(-TALK_BLEND_RATE / 60));
  assert.ok(up > 0 && up < 1);
  const down = easeTalk(1, false, 1 / 60);
  assert.ok(down < 1 && down > 0);
  assert.equal(easeTalk(0.4, true, 100), 1);
  assert.equal(easeTalk(0.4, false, Number.NaN), 0.4, "an invalid step leaves it unchanged");
});

test("talk takes over the idle share only: walk and run stay, weights still sum to 1", () => {
  const w = withTalk({ idle: 0.8, walk: 0.2, run: 0 }, 0.5);
  assert.deepEqual(w, { idle: 0.4, walk: 0.2, run: 0, talk: 0.4 });
  assert.ok(Object.isFrozen(w));
  assert.deepEqual(withTalk({ idle: 1, walk: 0, run: 0 }, 0), { idle: 1, walk: 0, run: 0, talk: 0 });
  assert.deepEqual(withTalk({ idle: 1, walk: 0, run: 0 }, 2), { idle: 0, walk: 0, run: 0, talk: 1 }, "blend is clamped to [0, 1]");
});
