// Run from app/: node --test src/world/landmarkTrivia.test.ts
// Landmark trivia is content held to the landmarks it is about: every landmark has some, none is
// written for a landmark that does not exist, every fact keeps to what that landmark's plaque says,
// and every riddle points at its own landmark more than at any other without giving its name away.
import test from "node:test";
import assert from "node:assert/strict";
import { LANDMARKS, landmarkById, type Landmark } from "./landmarks.ts";
import { PLAQUE_LORE } from "./plaques.ts";
import { wordCount } from "../ui/handbookModel.ts";
import {
  LANDMARK_TRIVIA,
  RIDDLE_ANSWER_LABEL,
  RIDDLE_LABEL,
  RIDDLE_WORDS,
  TRIVIA_FACTS,
  TRIVIA_LABEL,
  TRIVIA_WORDS,
  riddleFor,
  triviaDay,
  triviaGaps,
  triviaLineFor,
  triviaOf,
  type LandmarkTrivia,
} from "./landmarkTrivia.ts";

const DAY_MS = 86_400_000;
/** Words of five letters or more, accents folded: the words that carry a sentence's meaning. */
const words = (text: string): readonly string[] =>
  text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").match(/[a-z]+/g) ?? [];
const contentWords = (text: string): readonly string[] => [...new Set(words(text).filter((w) => w.length >= 5))];
/** What the plaque card shows for a landmark: its name, its story and its lore. */
const plaqueWords = (id: string): ReadonlySet<string> => {
  const landmark = landmarkById(id);
  assert.ok(landmark, id);
  return new Set(words(`${landmark.name} ${landmark.story} ${PLAQUE_LORE[id] ?? ""}`));
};
const sharedWith = (text: string, id: string): readonly string[] => {
  const source = plaqueWords(id);
  return contentWords(text).filter((w) => source.has(w));
};
const ALL_LINES = LANDMARK_TRIVIA.flatMap((t) => [...t.facts, t.riddle]);
const ids = (list: readonly { id: string }[]) => list.map((x) => x.id);

// --- Coverage -----------------------------------------------------------------

test("every landmark has trivia, and no trivia is written for a landmark that does not exist", () => {
  assert.deepEqual([...ids(LANDMARK_TRIVIA)].sort(), [...ids(LANDMARKS)].sort());
  assert.deepEqual(triviaGaps(LANDMARKS, LANDMARK_TRIVIA), { missing: [], unknown: [], repeated: [] });
  for (const l of LANDMARKS) assert.ok(triviaOf(l.id), `${l.id} has trivia`);
  assert.equal(triviaOf("no-such-landmark"), null);
});

test("the gap check names a landmark left out, an id nobody knows and an id written twice", () => {
  const [first, second] = LANDMARK_TRIVIA;
  const stray: LandmarkTrivia = Object.freeze({ ...first, id: "the-old-mill" });
  const gaps = triviaGaps(LANDMARKS, [first, first, stray]);
  assert.ok(gaps.missing.includes(second.id), "a landmark without trivia is missing");
  assert.equal(gaps.missing.length, LANDMARKS.length - 1);
  assert.deepEqual(gaps.unknown, ["the-old-mill"]);
  assert.deepEqual(gaps.repeated, [first.id]);
  const lessLandmarks: readonly Landmark[] = LANDMARKS.slice(1);
  assert.deepEqual(triviaGaps(lessLandmarks, LANDMARK_TRIVIA).unknown, [LANDMARKS[0].id]);
});

// --- Shape and voice ----------------------------------------------------------

test("each landmark has two or three facts and one riddle, each a tidy sentence of the set length", () => {
  assert.deepEqual(TRIVIA_FACTS, { min: 2, max: 3 });
  for (const t of LANDMARK_TRIVIA) {
    assert.ok(t.facts.length >= TRIVIA_FACTS.min && t.facts.length <= TRIVIA_FACTS.max, `${t.id}: ${t.facts.length} facts`);
    for (const fact of t.facts) {
      const n = wordCount(fact);
      assert.ok(n >= TRIVIA_WORDS.min && n <= TRIVIA_WORDS.max, `${t.id}: ${n} words in "${fact}"`);
      assert.match(fact, /^[A-Z].*\.$/, fact);
    }
    const n = wordCount(t.riddle);
    assert.ok(n >= RIDDLE_WORDS.min && n <= RIDDLE_WORDS.max, `${t.id}: ${n} words in the riddle`);
    assert.match(t.riddle, /^[A-Z][^?]*\?$/, `${t.id}: the riddle ends on its one question`);
  }
  assert.equal(new Set(ALL_LINES).size, ALL_LINES.length, "nothing is said twice");
  for (const line of ALL_LINES) {
    assert.equal(line, line.trim());
    assert.doesNotMatch(line, / {2}|\n|\t|`/, line);
  }
});

test("the trivia and every list in it are frozen", () => {
  assert.ok(Object.isFrozen(LANDMARK_TRIVIA));
  for (const t of LANDMARK_TRIVIA) assert.ok(Object.isFrozen(t) && Object.isFrozen(t.facts), t.id);
  assert.ok(Object.isFrozen(TRIVIA_FACTS) && Object.isFrozen(TRIVIA_WORDS) && Object.isFrozen(RIDDLE_WORDS));
});

test("plain British English: no exclamation marks, nothing to gamble, no price and no merchant named", async () => {
  const text = ALL_LINES.join(" ");
  assert.doesNotMatch(text, /!/);
  assert.doesNotMatch(text, /\b(color|colors|center|centers|traveler|travelers|neighbor\w*|favorite\w*|gray|meter|meters)\b/i);
  assert.doesNotMatch(text, /\b(luck|lucky|coin|coins|bet|bets|betting|wager\w*|stake\w*|gambl\w*|win|wins|winnings|jackpot|prize\w*|reward\w*|money|chips?|odds|pay|price\w*)\b|[$€£]/i);
  assert.doesNotMatch(text, /OpenPlayers|OpenPoker/i, "the casino is only ever the casino");
  const { MERCHANTS } = (await import(new URL("../../../server/seed/fixtures/merchants.mjs", import.meta.url).href)) as { MERCHANTS: readonly (readonly [string, string, string, boolean])[] };
  for (const [, , merchant] of MERCHANTS) assert.ok(!text.includes(merchant), `${merchant} is a fixture merchant`);
  for (const label of [TRIVIA_LABEL, RIDDLE_LABEL, RIDDLE_ANSWER_LABEL]) assert.doesNotMatch(label, /!/);
});

// --- Facts keep to the plaque -------------------------------------------------

/** The share of a fact's meaningful words that its landmark's plaque card already uses. */
const FACT_MIN_SHARE = 0.75;
const FACT_MIN_WORDS = 3;

test("every fact keeps to what its landmark's plaque says", () => {
  for (const t of LANDMARK_TRIVIA) {
    for (const fact of t.facts) {
      const meaningful = contentWords(fact);
      const shared = sharedWith(fact, t.id);
      assert.ok(shared.length >= FACT_MIN_WORDS, `${t.id}: "${fact}" shares only ${shared.length} words with its plaque`);
      assert.ok(shared.length / meaningful.length >= FACT_MIN_SHARE,
        `${t.id}: "${fact}" strays from its plaque: ${meaningful.filter((w) => !shared.includes(w)).join(", ")}`);
    }
  }
});

test("the compass rose's facts leave out the hop for luck, and the fountain's leave out the coins", () => {
  for (const fact of triviaOf("compass-rose")!.facts) assert.doesNotMatch(fact, /luck/i);
  for (const fact of triviaOf("fountain")!.facts) assert.doesNotMatch(fact, /coin/i);
});

// --- Riddles answer to their own landmark -------------------------------------

test("each riddle fits its own landmark better than any other, and never says its name", () => {
  for (const t of LANDMARK_TRIVIA) {
    const own = sharedWith(t.riddle, t.id).length;
    for (const other of LANDMARKS.filter((l) => l.id !== t.id)) {
      const theirs = sharedWith(t.riddle, other.id).length;
      assert.ok(own > theirs, `${t.id}: the riddle fits ${other.id} as well (${theirs} against ${own})`);
    }
    const nameWords = words(landmarkById(t.id)!.name).filter((w) => w.length > 2 && w !== "the");
    for (const w of nameWords) assert.doesNotMatch(words(t.riddle).join(" "), new RegExp(`\\b${w}\\b`), `${t.id}: the riddle gives away "${w}"`);
  }
});

// --- What is shown, and when ---------------------------------------------------

test("a trivia day is a whole UTC day, and an unreadable date is day zero", () => {
  assert.equal(triviaDay(new Date(0)), 0);
  assert.equal(triviaDay(new Date(DAY_MS - 1)), 0);
  assert.equal(triviaDay(new Date(DAY_MS)), 1);
  assert.equal(triviaDay(new Date("2026-12-06T23:59:59Z")), triviaDay(new Date("2026-12-06T00:00:00Z")));
  assert.equal(triviaDay(new Date("not a date")), 0);
});

test("a plaque's trivia line turns over each day through all of its facts, the same for everyone that day", () => {
  const day = triviaDay(new Date("2026-12-06T12:00:00Z"));
  for (const t of LANDMARK_TRIVIA) {
    const run = Array.from({ length: t.facts.length }, (_, i) => triviaLineFor(t.id, day + i));
    assert.deepEqual([...run].sort(), [...t.facts].sort(), `${t.id}: every fact in turn`);
    assert.equal(triviaLineFor(t.id, day), triviaLineFor(t.id, day), "the same all day");
    assert.equal(triviaLineFor(t.id, day + t.facts.length), triviaLineFor(t.id, day));
    assert.ok(t.facts.includes(triviaLineFor(t.id, -3)!), "a day before 1970 still picks a fact");
  }
  assert.equal(triviaLineFor("no-such-landmark", day), null);
});

test("the riddle of the day goes through every landmark before one repeats, and answers with its name", () => {
  const day = triviaDay(new Date("2026-12-06T12:00:00Z"));
  const week = Array.from({ length: LANDMARK_TRIVIA.length }, (_, i) => riddleFor(LANDMARKS, day + i));
  assert.deepEqual(week.map((r) => r?.id).sort(), [...ids(LANDMARKS)].sort());
  for (const r of week) {
    assert.ok(r);
    assert.equal(r.text, triviaOf(r.id)!.riddle);
    assert.equal(r.answer, landmarkById(r.id)!.name);
    assert.ok(Object.isFrozen(r));
  }
  assert.deepEqual(riddleFor(LANDMARKS, day + LANDMARK_TRIVIA.length), week[0]);
  assert.equal(riddleFor([], day), null, "no riddle for a landmark that is not in the town");
});

test("the labels read as the card prints them", () => {
  assert.equal(TRIVIA_LABEL, "Did you know?");
  assert.equal(RIDDLE_LABEL, "A riddle");
  assert.equal(RIDDLE_ANSWER_LABEL, "Answer");
});
