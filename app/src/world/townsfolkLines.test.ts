import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PLAZA_WALKERS } from "../scene/plazaWalkers.ts";
import {
  BUBBLE_LIFETIME_S,
  INITIAL_TOWNSFOLK,
  LINE_TOPICS,
  REARM_DISTANCE_M,
  ROLE_LABELS,
  TOWNSFOLK_LINES,
  TOWNSFOLK_ROLES,
  TRIGGER_DISTANCE_M,
  WAKE_DISTANCE_M,
  WALKER_COOLDOWN_S,
  lineFor,
  roleOfHero,
  spokenAnnouncement,
  stepTownsfolk,
  type Speaker,
  type TownsfolkRole,
  type TownsfolkState,
} from "./townsfolkLines.ts";

// ---------------------------------------------------------------------------------------------
// Content: what the townsfolk say.
// ---------------------------------------------------------------------------------------------

const MIN_LINES = 128;
const MIN_WORDS = 4;
const MAX_WORDS = 16;
const MIN_LINES_PER_ROLE = 32;
const MIN_LINES_PER_TOPIC = 4;
const words = (text: string) => text.trim().split(/\s+/);
const linesOf = (role: TownsfolkRole) => TOWNSFOLK_LINES.filter((l) => l.role === role);

test("there are at least 128 lines, every one distinct", () => {
  assert.ok(TOWNSFOLK_LINES.length >= MIN_LINES, `only ${TOWNSFOLK_LINES.length} lines`);
  const texts = TOWNSFOLK_LINES.map((l) => l.text.toLowerCase());
  assert.equal(new Set(texts).size, texts.length, "a line is repeated");
});

test("every line is a short caption: 4 to 16 words, one tidy sentence or two", () => {
  for (const { text } of TOWNSFOLK_LINES) {
    const count = words(text).length;
    assert.ok(count >= MIN_WORDS && count <= MAX_WORDS, `${count} words: "${text}"`);
    assert.equal(text, text.trim(), `stray whitespace: "${text}"`);
    assert.doesNotMatch(text, /\s{2,}/, `double space: "${text}"`);
    assert.match(text, /^[A-Z]/, `starts lower case: "${text}"`);
    assert.match(text, /[.!?]$/, `no closing punctuation: "${text}"`);
  }
});

test("the lines are grouped by speaker role and by topic, with no gap in the grid", () => {
  assert.deepEqual([...TOWNSFOLK_ROLES].sort(), ["artisan", "cafe_keeper", "merchant", "traveller"]);
  for (const topic of ["greeting", "fountain", "cafe", "casino_steps", "aqueduct", "merchant_houses", "lost_seals", "local_colour"]) {
    assert.ok((LINE_TOPICS as readonly string[]).includes(topic), `topic ${topic}`);
  }
  for (const role of TOWNSFOLK_ROLES) {
    assert.ok(linesOf(role).length >= MIN_LINES_PER_ROLE, `${role} has ${linesOf(role).length} lines`);
    for (const topic of LINE_TOPICS) {
      assert.ok(TOWNSFOLK_LINES.some((l) => l.role === role && l.topic === topic), `${role} says nothing about ${topic}`);
    }
    assert.match(ROLE_LABELS[role], /^[A-Z]\S/, `${role} has no label`);
  }
  for (const line of TOWNSFOLK_LINES) {
    assert.ok(TOWNSFOLK_ROLES.includes(line.role) && LINE_TOPICS.includes(line.topic));
    assert.ok(Object.isFrozen(line));
  }
  assert.ok(Object.isFrozen(TOWNSFOLK_LINES));
});

test("every role has at least four lines on every topic, so a walker's rounds do not sound alike", () => {
  for (const role of TOWNSFOLK_ROLES) {
    for (const topic of LINE_TOPICS) {
      const count = linesOf(role).filter((l) => l.topic === topic).length;
      assert.ok(count >= MIN_LINES_PER_TOPIC, `${role} has ${count} lines about ${topic}`);
    }
  }
});

test("a line about a place names that place", () => {
  const mentions: Readonly<Record<string, RegExp>> = {
    fountain: /fountain/i,
    cafe: /café|awning/i,
    casino_steps: /casino steps/i,
    aqueduct: /aqueduct|hillside/i,
    merchant_houses: /merchant houses?/i,
    lost_seals: /seals/i,
  };
  for (const line of TOWNSFOLK_LINES) {
    const expected = mentions[line.topic];
    if (expected) assert.match(line.text, expected, `${line.topic}: "${line.text}"`);
  }
});

const BANNED: ReadonlyArray<readonly [string, RegExp]> = [
  ["a price or a payment", /[£$€]|\b(price[sd]?|pricing|cost(s|ly)?|cheap(er|est)?|discount(s|ed)?|bargains?|free|pay(s|ing|ment|ments)?|paid|buy(s|ing)?|sell(s|ing)?|sale|coins?|money|cash|credits?|tokens?)\b/i],
  ["a reward or winnings", /\b(rewards?|prizes?|win(s|ning|nings|ner|ners)?|won|jackpots?|bonus(es)?|earn(s|ed|ing|ings)?|profits?)\b/i],
  ["gambling encouragement", /\b(bet(s|ting)?|wager(s|ed)?|gambl(e|es|ed|ing|er|ers)|luck(y|ier)?|fortunes?|odds|stakes?|dice|roulette|poker|try your)\b/i],
  ["a promise about features", /\b(soon|coming|upcoming|will be|updates?|features?|release[sd]?|beta|launch(es|ed|ing)?)\b/i],
  ["a digit, a link or a handle", /\d|https?:|www\.|@/],
  ["American spelling", /\b(colors?|centers?|travelers?|neighbors?|favorites?|honors?|gray|theaters?|harbors?|jewelry)\b/i],
];

test("no line talks about prices, rewards, winnings or gambling, promises a feature, or spells the American way", () => {
  for (const { text } of TOWNSFOLK_LINES) {
    for (const [what, pattern] of BANNED) assert.doesNotMatch(text, pattern, `${what}: "${text}"`);
  }
});

/** The only capitalised words allowed away from the start of a sentence: "I" and the game's own place names. */
const PROPER_WORDS = new Set(["I", "Fountain", "Square", "Lost", "Seals", "City"]);

test("the only names in the lines are the game's own places: no company, merchant or person is named", () => {
  for (const { text } of TOWNSFOLK_LINES) {
    for (const sentence of text.split(/(?<=[.!?])\s+/)) {
      for (const word of words(sentence).slice(1)) {
        const bare = word.replace(/^[^A-Za-zÀ-ÿ]+/, "").replace(/['’].*$/, "").replace(/[^A-Za-zÀ-ÿ]+$/, "");
        if (/^[A-Z]/.test(bare)) assert.ok(PROPER_WORDS.has(bare), `"${bare}" in "${text}"`);
      }
    }
  }
});

// ---------------------------------------------------------------------------------------------
// Who says what: roles and the seeded line choice.
// ---------------------------------------------------------------------------------------------

const roleOfWalker = (id: string): TownsfolkRole => {
  const plan = PLAZA_WALKERS.find((w) => w.id === id);
  const role = plan ? roleOfHero(plan.hero) : null;
  assert.ok(role, `walker ${id} has no role`);
  return role;
};
const spokenBy = (id: string, turns: number) => Array.from({ length: turns }, (_, n) => lineFor(id, roleOfWalker(id), n));

test("every walker on the square has a role that matches the body it wears, and all four roles are cast", () => {
  assert.equal(roleOfHero("a13_merchant"), "merchant");
  assert.equal(roleOfHero("a14_cafe_keeper"), "cafe_keeper");
  assert.equal(roleOfHero("a15_traveler"), "traveller");
  assert.equal(roleOfHero("ref3_artisan"), "artisan");
  assert.equal(roleOfHero("someone_else"), null, "an unknown body stays mute");
  assert.equal(roleOfHero("toString"), null);
  const cast = PLAZA_WALKERS.map((w) => roleOfWalker(w.id));
  assert.deepEqual([...new Set(cast)].sort(), [...TOWNSFOLK_ROLES].sort());
});

test("the line choice is seeded by the walker and how often they have spoken, never by chance", () => {
  for (const w of PLAZA_WALKERS) {
    const role = roleOfWalker(w.id);
    for (let n = 0; n < 40; n++) {
      const line = lineFor(w.id, role, n);
      assert.equal(line, lineFor(w.id, role, n), "the same walker and count give the same line");
      assert.equal(line.role, role, `${w.id} speaks out of role`);
    }
  }
  const model = readFileSync(new URL("./townsfolkLines.ts", import.meta.url), "utf8");
  assert.doesNotMatch(model, /Math\.random|Date\.now|performance\.now|crypto\./);
  assert.doesNotMatch(model, /^import (?!type )/m, "pure: type-only imports");
});

test("a walker greets first, then never repeats a line or a topic straight away", () => {
  for (const w of PLAZA_WALKERS) {
    const role = roleOfWalker(w.id);
    const said = spokenBy(w.id, linesOf(role).length * 3);
    assert.equal(said[0].topic, "greeting", `${w.id} opens with a greeting`);
    for (let n = 1; n < said.length; n++) {
      assert.notEqual(said[n].text, said[n - 1].text, `${w.id} repeats itself at ${n}`);
      assert.notEqual(said[n].topic, said[n - 1].topic, `${w.id} stays on ${said[n].topic} at ${n}`);
    }
  }
});

test("between two greetings a walker says every remark of its role once", () => {
  for (const w of PLAZA_WALKERS) {
    const role = roleOfWalker(w.id);
    const remarks = linesOf(role).filter((l) => l.topic !== "greeting");
    const round = spokenBy(w.id, remarks.length + 2);
    assert.equal(round[remarks.length + 1].topic, "greeting", "the next round opens with a greeting again");
    const between = round.slice(1, remarks.length + 1).map((l) => l.text);
    assert.deepEqual([...between].sort(), remarks.map((l) => l.text).sort());
  }
});

test("two walkers in the same role do not speak in unison", () => {
  const sameRole = PLAZA_WALKERS.filter((w) => roleOfWalker(w.id) === "artisan").map((w) => w.id);
  assert.equal(sameRole.length, 2, "the cast has two artisans");
  const [a, b] = sameRole.map((id) => spokenBy(id, 6).map((l) => l.text));
  assert.notEqual(a[1], b[1], "their first remarks differ");
  assert.notDeepEqual(a, b);
});

test("a spoken count that is not a whole number from zero up is refused", () => {
  assert.throws(() => lineFor("street_north", "merchant", -1), RangeError);
  assert.throws(() => lineFor("street_north", "merchant", 1.5), RangeError);
  assert.throws(() => lineFor("street_north", "merchant", Number.NaN), RangeError);
});

// ---------------------------------------------------------------------------------------------
// When they speak: the wake gate, trigger and re-arm distances, cooldown, one bubble, lifetime.
// ---------------------------------------------------------------------------------------------

const SPAWN = Object.freeze({ x: -20, z: 0 });
const PLAYER = Object.freeze({ x: 0, z: 0 });
const NEAR_M = TRIGGER_DISTANCE_M - 0.5;
const BETWEEN_M = (TRIGGER_DISTANCE_M + REARM_DISTANCE_M) / 2;
const FAR_M = REARM_DISTANCE_M + 0.5;

const speaker = (id: string, distanceM: number, role: TownsfolkRole = "merchant"): Speaker => Object.freeze({ id, role, x: distanceM, z: 0 });
const step = (state: TownsfolkState, nowS: number, speakers: readonly Speaker[], player = PLAYER) =>
  stepTownsfolk(state, { nowS, player, speakers });
/** A player first seen at the spawn who has since walked to PLAYER, with nobody around. */
const awake = () => step(step(INITIAL_TOWNSFOLK, 0, [], SPAWN), 0, []);
const snapshot = (state: TownsfolkState) => JSON.stringify({ ...state, voices: [...state.voices] });

test("the trigger sits a few metres out, the re-arm ring beyond it, and a bubble lasts about five seconds", () => {
  assert.ok(TRIGGER_DISTANCE_M >= 3 && TRIGGER_DISTANCE_M <= 5);
  assert.ok(REARM_DISTANCE_M >= TRIGGER_DISTANCE_M + 1 && REARM_DISTANCE_M <= 8);
  assert.ok(BUBBLE_LIFETIME_S >= 4 && BUBBLE_LIFETIME_S <= 6);
  assert.ok(WALKER_COOLDOWN_S > BUBBLE_LIFETIME_S);
  assert.ok(WAKE_DISTANCE_M >= 1, "the arrival shot (1 m off the spawn) is over before anyone speaks");
});

test("nobody speaks while the player stands on the spawn, however close and however long", () => {
  let state = INITIAL_TOWNSFOLK;
  for (const nowS of [0, 0.1, 5, 60, 600]) {
    state = stepTownsfolk(state, { nowS, player: SPAWN, speakers: [speaker("a", SPAWN.x + 1)] });
    assert.equal(state.bubble, null, `a bubble at ${nowS} s`);
    assert.equal(state.awake, false);
  }
});

test("the square wakes only once the player is past the wake distance from where they were first seen", () => {
  const beside = (dx: number) => Object.freeze({ x: SPAWN.x + dx, z: 0 });
  const neighbour = [speaker("a", SPAWN.x + 2)];
  const first = stepTownsfolk(INITIAL_TOWNSFOLK, { nowS: 0, player: SPAWN, speakers: neighbour });
  const shuffled = stepTownsfolk(first, { nowS: 1, player: beside(-WAKE_DISTANCE_M * 0.9), speakers: neighbour });
  assert.equal(shuffled.awake, false);
  assert.equal(shuffled.bubble, null);
  const walked = stepTownsfolk(shuffled, { nowS: 2, player: beside(-WAKE_DISTANCE_M * 1.1), speakers: neighbour });
  assert.equal(walked.awake, true);
  assert.equal(walked.bubble?.walkerId, "a", "the neighbour speaks as soon as the player has walked off");
  const back = stepTownsfolk(walked, { nowS: 3, player: SPAWN, speakers: [] });
  assert.equal(back.awake, true, "walking back onto the spawn does not put the square to sleep again");
});

test("a walker speaks when the player comes within the trigger distance, with its seeded first line", () => {
  const start = awake();
  const outside = step(start, 1, [speaker("street_north", TRIGGER_DISTANCE_M + 0.1)]);
  assert.equal(outside.bubble, null);
  const inside = step(outside, 2, [speaker("street_north", TRIGGER_DISTANCE_M - 0.1)]);
  assert.deepEqual(inside.bubble, {
    walkerId: "street_north",
    role: "merchant",
    topic: "greeting",
    text: lineFor("street_north", "merchant", 0).text,
    seq: 1,
    untilS: 2 + BUBBLE_LIFETIME_S,
  });
  assert.ok(Object.isFrozen(inside.bubble));
});

test("a bubble stays for its lifetime and then goes", () => {
  const spoke = step(awake(), 10, [speaker("a", NEAR_M)]);
  const during = step(spoke, 10 + BUBBLE_LIFETIME_S - 0.05, [speaker("a", NEAR_M)]);
  assert.equal(during.bubble, spoke.bubble, "the same bubble, not a new one");
  const after = step(during, 10 + BUBBLE_LIFETIME_S, [speaker("a", NEAR_M)]);
  assert.equal(after.bubble, null);
});

test("hysteresis: a walker who has spoken stays quiet until the player has left past the re-arm distance", () => {
  const spoke = step(awake(), 0, [speaker("a", NEAR_M)]);
  const later = WALKER_COOLDOWN_S + BUBBLE_LIFETIME_S + 1;
  const lingered = step(spoke, later, [speaker("a", NEAR_M)]);
  assert.equal(lingered.bubble, null, "still beside them: nothing more to say");
  const edge = step(lingered, later + 1, [speaker("a", BETWEEN_M)]);
  const backIn = step(edge, later + 2, [speaker("a", NEAR_M)]);
  assert.equal(backIn.bubble, null, "stepping to the edge and back is not leaving");
  const left = step(backIn, later + 3, [speaker("a", FAR_M)]);
  assert.equal(left.bubble, null, "nobody calls after a player who is walking away");
  const returned = step(left, later + 4, [speaker("a", NEAR_M)]);
  assert.equal(returned.bubble?.walkerId, "a");
  assert.equal(returned.bubble?.text, lineFor("a", "merchant", 1).text, "the second visit hears the next line");
  assert.notEqual(returned.bubble?.text, spoke.bubble?.text);
  assert.equal(returned.bubble?.seq, 2);
});

test("cooldown: a walker who spoke a moment ago does not speak again yet, even to a returning player", () => {
  const spoke = step(awake(), 100, [speaker("a", NEAR_M)]);
  const left = step(spoke, 101, [speaker("a", FAR_M)]);
  const tooSoon = step(left, 100 + WALKER_COOLDOWN_S - 0.1, [speaker("a", NEAR_M)]);
  assert.equal(tooSoon.bubble, null);
  const ready = step(tooSoon, 100 + WALKER_COOLDOWN_S, [speaker("a", NEAR_M)]);
  assert.equal(ready.bubble?.walkerId, "a");
});

test("the cooldown is per walker: another one nearby is free to speak", () => {
  const spoke = step(awake(), 0, [speaker("a", NEAR_M), speaker("b", FAR_M)]);
  const left = step(spoke, 1, [speaker("a", FAR_M), speaker("b", FAR_M)]);
  const other = step(left, 2, [speaker("a", FAR_M), speaker("b", NEAR_M)]);
  assert.equal(other.bubble?.walkerId, "b");
});

test("only one bubble shows at a time, and the nearest speaker wins", () => {
  const crowd = [speaker("far", NEAR_M), speaker("near", 1.5, "artisan"), speaker("mid", 2.5, "traveller")];
  const first = step(awake(), 0, crowd);
  assert.equal(first.bubble?.walkerId, "near");
  assert.equal(first.bubble?.role, "artisan");
  const waiting = step(first, BUBBLE_LIFETIME_S / 2, crowd);
  assert.equal(waiting.bubble, first.bubble, "the others wait their turn");
  const second = step(waiting, BUBBLE_LIFETIME_S, crowd);
  assert.equal(second.bubble?.walkerId, "mid", "then the next nearest");
  const third = step(second, BUBBLE_LIFETIME_S * 2, crowd);
  assert.equal(third.bubble?.walkerId, "far");
  const done = step(third, BUBBLE_LIFETIME_S * 3, crowd);
  assert.equal(done.bubble, null, "everyone has had their say");
  assert.deepEqual([first, second, third].map((s) => s.bubble?.seq), [1, 2, 3]);
});

test("a bubble in progress is not cut off by a speaker who comes nearer", () => {
  const first = step(awake(), 0, [speaker("a", NEAR_M)]);
  const crowded = step(first, 1, [speaker("a", NEAR_M), speaker("b", 0.5)]);
  assert.equal(crowded.bubble, first.bubble);
});

test("two speakers at the same distance are settled by id, not by chance", () => {
  const forwards = step(awake(), 0, [speaker("b", NEAR_M), speaker("a", NEAR_M)]);
  const backwards = step(awake(), 0, [speaker("a", NEAR_M), speaker("b", NEAR_M)]);
  assert.equal(forwards.bubble?.walkerId, "a");
  assert.equal(backwards.bubble?.walkerId, "a");
});

test("the bubble goes as soon as the player leaves, and leaving does not beat the cooldown", () => {
  const spoke = step(awake(), 0, [speaker("a", NEAR_M)]);
  const edge = step(spoke, 1, [speaker("a", BETWEEN_M)]);
  assert.equal(edge.bubble, spoke.bubble, "still in earshot at the edge");
  const left = step(edge, 2, [speaker("a", FAR_M)]);
  assert.equal(left.bubble, null);
  const returned = step(left, 3, [speaker("a", NEAR_M)]);
  assert.equal(returned.bubble, null);
});

test("the bubble goes when its speaker is no longer on the square", () => {
  const spoke = step(awake(), 0, [speaker("a", NEAR_M)]);
  assert.equal(step(spoke, 1, []).bubble, null);
  assert.equal(step(spoke, 1, [{ id: "a", role: "merchant", x: Number.NaN, z: 0 }]).bubble, null);
});

test("every step returns a new frozen state and leaves the one it was given untouched", () => {
  const start = awake();
  const before = snapshot(start);
  const spoke = step(start, 0, [speaker("a", NEAR_M)]);
  assert.notEqual(spoke, start);
  assert.equal(snapshot(start), before, "the previous state was mutated");
  assert.equal(start.voices.has("a"), false);
  const spokeBefore = snapshot(spoke);
  const idle = step(spoke, 0.1, [speaker("a", NEAR_M)]);
  assert.notEqual(idle, spoke, "an idle step is still a new object");
  assert.equal(snapshot(idle), spokeBefore);
  assert.equal(snapshot(spoke), spokeBefore);
  for (const state of [INITIAL_TOWNSFOLK, start, spoke, idle]) assert.ok(Object.isFrozen(state));
  assert.ok(Object.isFrozen(spoke.voices.get("a")));
  assert.equal(snapshot(INITIAL_TOWNSFOLK), snapshot(stepTownsfolk(INITIAL_TOWNSFOLK, { nowS: Number.NaN, player: SPAWN, speakers: [] })));
});

test("a step with a broken clock or player position changes nothing", () => {
  const spoke = step(awake(), 0, [speaker("a", NEAR_M)]);
  const broken = [
    { nowS: Number.NaN, player: PLAYER },
    { nowS: Number.POSITIVE_INFINITY, player: PLAYER },
    { nowS: 1, player: { x: Number.NaN, z: 0 } },
    { nowS: 1, player: { x: 0, z: Number.NEGATIVE_INFINITY } },
  ];
  for (const input of broken) {
    const next = stepTownsfolk(spoke, { ...input, speakers: [speaker("b", 0.5)] });
    assert.equal(snapshot(next), snapshot(spoke), JSON.stringify(input));
  }
  const unseen = stepTownsfolk(INITIAL_TOWNSFOLK, { nowS: 0, player: { x: Number.NaN, z: 0 }, speakers: [] });
  assert.equal(unseen.origin, null, "a broken first reading is not taken for the spawn");
});

test("a speaker with a broken position is passed over", () => {
  const next = step(awake(), 0, [{ id: "ghost", role: "merchant", x: Number.NaN, z: 0 }, speaker("real", NEAR_M)]);
  assert.equal(next.bubble?.walkerId, "real");
  assert.equal(next.voices.has("ghost"), false);
});

// ---------------------------------------------------------------------------------------------
// Accessibility: what the live region reads.
// ---------------------------------------------------------------------------------------------

test("a spoken line is announced once, when its bubble appears", () => {
  const start = awake();
  const spoke = step(start, 0, [speaker("a", NEAR_M, "cafe_keeper")]);
  assert.equal(spokenAnnouncement(start, spoke), `${ROLE_LABELS.cafe_keeper}: ${spoke.bubble?.text}`);
  const same = step(spoke, 1, [speaker("a", NEAR_M, "cafe_keeper")]);
  assert.equal(spokenAnnouncement(spoke, same), null, "the same bubble is not read again");
  const gone = step(same, BUBBLE_LIFETIME_S, [speaker("a", NEAR_M, "cafe_keeper")]);
  assert.equal(spokenAnnouncement(same, gone), null, "a bubble closing is silent");
  assert.equal(spokenAnnouncement(start, start), null);
});

test("when one bubble follows another in the same step, the new one is announced", () => {
  const crowd = [speaker("near", 1), speaker("far", 3, "traveller")];
  const first = step(awake(), 0, crowd);
  const second = step(first, BUBBLE_LIFETIME_S, crowd);
  assert.equal(second.bubble?.walkerId, "far");
  assert.equal(spokenAnnouncement(first, second), `${ROLE_LABELS.traveller}: ${second.bubble?.text}`);
});
