// Run from app/: node --test src/world/questErrand.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ERRANDS, ERRAND_LINES, createErrandStore, errandLine, errandOfStep, speaksOfErrand, type Errand } from "./questErrand.ts";
import { QUEST_STEPS } from "./questFlow.ts";
import { landmarkById } from "./landmarks.ts";
import { ERRAND_TOPIC, INITIAL_TOWNSFOLK, TOWNSFOLK_LINES, stepTownsfolk, type ErrandSpeech, type TownsfolkState } from "./townsfolkLines.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const words = (s: string) => s.trim().split(/\s+/).length;

test("every quest step has an errand: the landmark it names, or the guide", () => {
  for (const step of QUEST_STEPS) {
    const errand = errandOfStep(step.id);
    assert.ok(errand, `${step.id} has an errand`);
    assert.equal(errand, step.where ?? "guide", step.id);
    if (step.where) assert.ok(landmarkById(step.where), `${step.where} is a landmark`);
  }
  assert.deepEqual([...new Set(QUEST_STEPS.map((s) => errandOfStep(s.id)))].sort(), [...ERRANDS].sort());
  assert.equal(errandOfStep(null), null);
  assert.equal(errandOfStep("no-such-step"), null);
});

test("each errand has three short spoken directions, none shared with the townsfolk's own lines", () => {
  const own = new Set(TOWNSFOLK_LINES.map((l) => l.text));
  for (const errand of ERRANDS) {
    const lines = ERRAND_LINES[errand];
    assert.equal(lines.length, 3, errand);
    assert.equal(new Set(lines).size, 3, `${errand}: no repeats`);
    for (const line of lines) {
      assert.ok(words(line) >= 6 && words(line) <= 16, `"${line}" is ${words(line)} words`);
      assert.ok(!own.has(line));
      assert.doesNotMatch(line, /\b(win|prize|reward|bet|jackpot|money)\b/i);
    }
  }
});

test("the directions agree with where the landmarks are", () => {
  // The café is south of the fountain, the casino north, the arcade on the south side west of the café.
  assert.ok(ERRAND_LINES.cafe.some((l) => /south/.test(l)));
  assert.ok(ERRAND_LINES.casino.some((l) => /north/i.test(l)));
  assert.ok(ERRAND_LINES.arcade.every((l) => /arcade/.test(l)) && ERRAND_LINES.arcade.some((l) => /south side/.test(l)));
  assert.ok(ERRAND_LINES.fountain.some((l) => /west/.test(l)), "the fountain is west of the arrival street");
  for (const errand of ERRANDS) assert.doesNotMatch(ERRAND_LINES[errand].join(" "), /\beast\b/i, `${errand}: nothing the quest wants lies east`);
});

test("a walker greets first, then every second line is about the errand", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(speaksOfErrand), [false, true, false, true, false, true]);
});

test("a walker's errand line is its own pick and moves on when it is asked again", () => {
  const picks = [1, 3, 5].map((spoken) => errandLine("cafe", 7, spoken));
  assert.equal(new Set(picks).size, 3, "three visits, three different directions");
  assert.equal(errandLine("cafe", 7, 1), errandLine("cafe", 7, 1), "deterministic");
  assert.notEqual(errandLine("cafe", 7, 1), errandLine("cafe", 8, 1), "another walker starts elsewhere");
  for (const errand of ERRANDS) assert.ok(ERRAND_LINES[errand].includes(errandLine(errand, 123456, 9)));
});

/** One walker beside the player, who first walks off the spawn so the townsfolk wake. */
function visits(errand: Errand | null, count: number): TownsfolkState[] {
  const speech: ErrandSpeech | undefined = errand ? (seed, spoken) => (speaksOfErrand(spoken) ? errandLine(errand, seed, spoken) : null) : undefined;
  const speaker = { id: "talk_a", role: "cafe_keeper" as const, x: 10, z: 0 };
  let state = stepTownsfolk(INITIAL_TOWNSFOLK, { nowS: 0, player: { x: 0, z: 0 }, speakers: [speaker] });
  const seen: TownsfolkState[] = [];
  for (let i = 0; i < count; i++) {
    const t = 100 * (i + 1);
    state = stepTownsfolk(state, { nowS: t, player: { x: 9, z: 0 }, speakers: [speaker], errand: speech });
    seen.push(state);
    state = stepTownsfolk(state, { nowS: t + 50, player: { x: 0, z: 0 }, speakers: [speaker], errand: speech });
  }
  return seen;
}

test("with an errand the second bubble points the way; the first is still the walker's own greeting", () => {
  const [first, second, third] = visits("arcade", 3);
  assert.equal(first.bubble?.topic, "greeting");
  assert.equal(second.bubble?.topic, ERRAND_TOPIC);
  assert.ok(ERRAND_LINES.arcade.includes(second.bubble!.text));
  assert.notEqual(third.bubble?.topic, ERRAND_TOPIC, "then a remark of its own again");
});

test("without an errand nothing changes: no bubble is ever about one", () => {
  for (const state of visits(null, 4)) assert.notEqual(state.bubble?.topic, ERRAND_TOPIC);
  assert.deepEqual(visits(null, 2).map((s) => s.bubble?.text), visits(null, 2).map((s) => s.bubble?.text));
});

test("the errand store holds the latest errand and clears", () => {
  const store = createErrandStore();
  assert.equal(store.get(), null);
  store.set("cafe");
  assert.equal(store.get(), "cafe");
  store.set(null);
  assert.equal(store.get(), null);
});

test("the shell sets the errand from the step the quest waits on, and the pedestrians read it when they speak", () => {
  const flow = read("../shell/useQuestFlow.ts");
  assert.match(flow, /questErrand\.set\(errandOfStep\(waitingOn\)\)/);
  assert.match(flow, /return \(\) => questErrand\.set\(null\)/, "cleared when the shell lets go");
  const cast = read("../scene/Pedestrians.tsx");
  assert.match(cast, /const errand = questErrand\.get\(\);/);
  assert.match(cast, /stepTownsfolk\(prev, \{ nowS, player, speakers, errand: errandSpeech \}\)/);
});
