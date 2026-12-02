// Run: node --test app/src/world/townGuide.test.ts (Node type stripping, no deps)
import test from "node:test";
import assert from "node:assert/strict";
import {
  GUIDE_ENTER_M,
  GUIDE_EXIT_M,
  GUIDE_GREETINGS,
  GUIDE_NAME,
  GUIDE_TIPS,
  INITIAL_GUIDE,
  QUEST_TIPS,
  createGuideStore,
  greetingFor,
  guideAnnouncement,
  nextGuideTip,
  stepGuide,
  tipFor,
  type GuideState,
} from "./townGuide.ts";
import { ERRANDS } from "./questErrand.ts";
import { TALK_ENTER_M, TALK_EXIT_M } from "./npcTalk.ts";
import { plainText } from "../ui/handbookModel.ts";

const NEAR = GUIDE_ENTER_M - 0.5;
const BETWEEN = (GUIDE_ENTER_M + GUIDE_EXIT_M) / 2;
const FAR = GUIDE_EXIT_M + 0.5;
const ROUND = GUIDE_TIPS.length + 1;

const approach = (state: GuideState, errand: Parameters<typeof tipFor>[1] = null) => stepGuide(state, { distanceM: NEAR, errand });
const leave = (state: GuideState) => stepGuide(state, { distanceM: FAR, errand: null });

test("the guide is approached like a merchant: the same reach, with hysteresis", () => {
  assert.equal(GUIDE_ENTER_M, TALK_ENTER_M);
  assert.equal(GUIDE_EXIT_M, TALK_EXIT_M);
  assert.ok(GUIDE_EXIT_M > GUIDE_ENTER_M);
});

test("a round is the quest tip, then every tip once in order, then the quest tip again", () => {
  assert.equal(tipFor(0, "cafe"), QUEST_TIPS.cafe);
  GUIDE_TIPS.forEach((tip, i) => assert.equal(tipFor(i + 1, "cafe"), tip));
  assert.equal(tipFor(ROUND, "casino"), QUEST_TIPS.casino, "the next round opens with the quest as it stands now");
  assert.equal(tipFor(ROUND + 1, null), GUIDE_TIPS[0]);
});

test("the first tip depends on the quest: one for each errand, and one when nothing is waiting", () => {
  for (const errand of ERRANDS) assert.ok(QUEST_TIPS[errand], errand);
  assert.equal(tipFor(0, null), QUEST_TIPS.none);
  assert.deepEqual(Object.keys(QUEST_TIPS).sort(), [...ERRANDS, "none"].sort());
  const texts = Object.values(QUEST_TIPS).map((t) => t.text);
  assert.equal(new Set(texts).size, texts.length, "each says something different");
});

test("a tip count that is not a whole number from 0 is refused", () => {
  for (const bad of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) assert.throws(() => tipFor(bad, null), RangeError, String(bad));
});

test("nothing is said until the player walks up; then the guide greets and gives the quest tip", () => {
  assert.deepEqual({ ...INITIAL_GUIDE }, { talking: false, visits: 0, told: 0, tip: null });
  const far = stepGuide(INITIAL_GUIDE, { distanceM: FAR, errand: "fountain" });
  assert.equal(far, INITIAL_GUIDE, "an unchanged state is the same object: no listener is woken");
  const near = approach(INITIAL_GUIDE, "fountain");
  assert.deepEqual({ ...near }, { talking: true, visits: 1, told: 1, tip: QUEST_TIPS.fountain });
  assert.ok(Object.isFrozen(near));
  assert.deepEqual({ ...INITIAL_GUIDE }, { talking: false, visits: 0, told: 0, tip: null }, "the earlier state is untouched");
});

test("standing at the edge never flickers, and walking away puts the tip away", () => {
  const near = approach(INITIAL_GUIDE);
  assert.equal(stepGuide(near, { distanceM: BETWEEN, errand: null }), near);
  assert.equal(stepGuide(INITIAL_GUIDE, { distanceM: BETWEEN, errand: null }), INITIAL_GUIDE, "not close enough to start");
  const gone = leave(near);
  assert.deepEqual({ ...gone }, { talking: false, visits: 1, told: 1, tip: null });
});

test("each approach brings the next tip, never the one just heard", () => {
  let state = INITIAL_GUIDE;
  const heard: string[] = [];
  for (let visit = 1; visit <= ROUND + 2; visit++) {
    state = approach(state, "guide");
    assert.equal(state.visits, visit);
    heard.push(state.tip!.id);
    state = leave(state);
  }
  assert.deepEqual(heard.slice(0, ROUND), [QUEST_TIPS.guide.id, ...GUIDE_TIPS.map((t) => t.id)]);
  heard.slice(1).forEach((id, i) => assert.notEqual(id, heard[i], "no tip twice in a row"));
});

test("asking for the next tip moves on only while the guide is talking", () => {
  assert.equal(nextGuideTip(INITIAL_GUIDE, null), INITIAL_GUIDE);
  const near = approach(INITIAL_GUIDE, "arcade");
  const second = nextGuideTip(near, "arcade");
  assert.deepEqual({ ...second }, { talking: true, visits: 1, told: 2, tip: GUIDE_TIPS[0] });
  assert.ok(Object.isFrozen(second));
  assert.equal(nextGuideTip(second, "arcade").tip, GUIDE_TIPS[1]);
  assert.equal(nextGuideTip(leave(second), "arcade").tip, null);
});

test("a broken distance is nobody in reach", () => {
  const near = approach(INITIAL_GUIDE);
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(stepGuide(INITIAL_GUIDE, { distanceM: bad, errand: null }), INITIAL_GUIDE);
    assert.equal(stepGuide(near, { distanceM: bad, errand: null }).talking, false);
  }
});

test("the greeting changes between visits", () => {
  assert.ok(GUIDE_GREETINGS.length >= 2);
  assert.equal(greetingFor(1), GUIDE_GREETINGS[0]);
  assert.notEqual(greetingFor(2), greetingFor(1));
  assert.equal(greetingFor(GUIDE_GREETINGS.length + 1), GUIDE_GREETINGS[0]);
  assert.equal(greetingFor(0), GUIDE_GREETINGS[0], "before any visit it is the first");
});

test("a screen reader hears the greeting with the first tip, then each new tip once, and nothing on leaving", () => {
  assert.equal(GUIDE_NAME, "Town guide");
  const near = approach(INITIAL_GUIDE, "guide");
  assert.equal(guideAnnouncement(INITIAL_GUIDE, near), `Town guide: ${GUIDE_GREETINGS[0]} ${plainText(QUEST_TIPS.guide.text)}`);
  assert.doesNotMatch(guideAnnouncement(INITIAL_GUIDE, near) ?? "", /`/, "key marks are not read out");
  assert.equal(guideAnnouncement(near, near), null);
  const second = nextGuideTip(near, "guide");
  assert.equal(guideAnnouncement(near, second), `Town guide: ${plainText(GUIDE_TIPS[0].text)}`);
  assert.equal(guideAnnouncement(second, leave(second)), null);
});

test("the store tells its listeners only when the state changes", () => {
  const store = createGuideStore();
  let calls = 0;
  const unsubscribe = store.subscribe(() => { calls += 1; });
  assert.equal(store.get(), INITIAL_GUIDE);
  store.set(INITIAL_GUIDE);
  assert.equal(calls, 0);
  const near = approach(INITIAL_GUIDE);
  store.set(near);
  assert.equal(calls, 1);
  assert.equal(store.get(), near);
  unsubscribe();
  store.set(leave(near));
  assert.equal(calls, 1);
});
