// Run from app/: node --test src/world/walkingTourLeaflets.test.ts
// The walking tours' words, held to the town's content rules (the model is in walkingTours.test.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { LANDMARKS } from "./landmarks.ts";
import { PLAQUE_LORE } from "./plaques.ts";
import { WALKING_TOURS, type WalkingTour } from "./walkingTourLeaflets.ts";
import { TOUR_PASSAGE_WORDS, tourById } from "./walkingTours.ts";

const words = (s: string) => s.trim().split(/\s+/);

/** Everything a person wrote for a tour: what the content rules are held to. */
const written = (t: WalkingTour) => [t.title, t.blurb, t.closing, ...t.stops.flatMap((s) => [s.passage, s.walkOn ?? ""])].filter(Boolean);
const ALL_WRITTEN = WALKING_TOURS.flatMap((t) => written(t).map((text) => ({ tour: t.id, text })));

// ---------------------------------------------------------------------------------------------
// The words: a leaflet, in the town's voice.
// ---------------------------------------------------------------------------------------------

test("every passage is a leaflet's length and speaks to the walker in the present", () => {
  assert.deepEqual(TOUR_PASSAGE_WORDS, { min: 35, max: 60 });
  for (const t of WALKING_TOURS) {
    for (const s of t.stops) {
      const n = words(s.passage).length;
      assert.ok(n >= TOUR_PASSAGE_WORDS.min && n <= TOUR_PASSAGE_WORDS.max, `${t.id}/${s.landmark} is ${n} words`);
      assert.match(s.passage, /\b(you|your)\b/i, `${t.id}/${s.landmark} speaks to the walker`);
      assert.match(s.passage, /\b(look|stand|find|read|count|notice|watch|stop|step|turn|sit|listen|run)\b/i, `${t.id}/${s.landmark} gives something to do or look at`);
      assert.doesNotMatch(s.passage, /\b(was|were) (once )?(here|there)\b|\byou (walked|saw|stood|will)\b/i, `${t.id}/${s.landmark}: present tense`);
    }
    assert.ok(words(t.blurb).length >= 8 && words(t.blurb).length <= 20, `${t.id} blurb is one line`);
    assert.ok(words(t.closing).length >= 10 && words(t.closing).length <= 35, `${t.id} closing`);
  }
  assert.equal(new Set(WALKING_TOURS.flatMap((t) => t.stops.map((s) => s.passage))).size, WALKING_TOURS.reduce((n, t) => n + t.stops.length, 0), "no passage is used twice");
});

test("the writing is plain: no exclamation marks, doubled spaces, placeholders or stray braces", () => {
  for (const { tour, text } of ALL_WRITTEN) {
    assert.doesNotMatch(text, /!/, `${tour}: "${text}"`);
    assert.doesNotMatch(text, /\s{2,}|^\s|\s$/, `${tour}: "${text}"`);
    assert.doesNotMatch(text.replace("{wind}", "").replace("{next}", ""), /[{}<>]/, `${tour}: "${text}"`);
    assert.doesNotMatch(text, /\b(todo|tbd|lorem)\b/i, `${tour}: "${text}"`);
  }
});

/** The content rules of world/townsfolkLines.test.ts, held to the tours too. */
const BANNED: ReadonlyArray<readonly [string, RegExp]> = [
  ["a price or a payment", /[£$€]|\b(price[sd]?|pricing|cost(s|ly)?|cheap(er|est)?|discount(s|ed)?|bargains?|free|pay(s|ing|ment|ments)?|paid|buy(s|ing)?|sell(s|ing|ers?)?|sale|coins?|money|cash|credits?|tokens?)\b/i],
  ["a reward or winnings", /\b(rewards?|prizes?|win(s|ning|nings|ner|ners)?|won|jackpots?|bonus(es)?|earn(s|ed|ing|ings)?|profits?)\b/i],
  ["gambling language", /\b(bet(s|ting)?|wager(s|ed)?|gambl(e|es|ed|ing|er|ers)|luck(y|ier)?|fortunes?|odds|stakes?|dice|roulette|poker|casinos?|try your)\b/i],
  ["a promise about features", /\b(soon|coming|upcoming|will be|one day|updates?|features?|release[sd]?|beta|launch(es|ed|ing)?)\b/i],
  ["a digit, a link or a handle", /\d|https?:|www\.|@/],
  ["American spelling", /\b(colors?|colored|centers?|travelers?|neighbors?|favorites?|honors?|gray|theaters?|harbors?|jewelry|practiced|meters?)\b/i],
  ["a fixture or house name", /openplayers|openpoker|test builder|nervix/i],
];

test("no tour talks about prices, rewards, winnings or gambling, promises a feature, uses a digit or spells the American way", () => {
  for (const { tour, text } of ALL_WRITTEN) {
    for (const [what, pattern] of BANNED) assert.doesNotMatch(text, pattern, `${what} in ${tour}: "${text}"`);
  }
});

/** The only capitalised words allowed away from the start of a sentence: "I" and the square's own name. */
const PROPER_WORDS = new Set(["I", "Fountain", "Square"]);

test("the only names in the tours are the square's own: no company, merchant or person is named", () => {
  const titles = new Set(WALKING_TOURS.map((t) => t.title));
  for (const { tour, text } of ALL_WRITTEN.filter((w) => !titles.has(w.text))) {
    for (const sentence of text.split(/(?<=[.!?:])\s+/)) {
      for (const word of words(sentence).slice(1)) {
        const bare = word.replace(/^[^A-Za-zÀ-ÿ]+/, "").replace(/['’].*$/, "").replace(/[^A-Za-zÀ-ÿ]+$/, "");
        if (/^[A-Z]/.test(bare)) assert.ok(PROPER_WORDS.has(bare), `"${bare}" in ${tour}: "${text}"`);
      }
    }
  }
  for (const t of WALKING_TOURS) {
    for (const word of words(t.title)) assert.match(word, /^[A-Z][a-z]*('s)?$|^[a-z]+$/, `${t.id} title word "${word}"`);
  }
});

test("the fixture names never appear in the client's source", () => {
  const dir = new URL("./", import.meta.url);
  for (const file of readdirSync(dir).filter((f) => /^walkingTour.*\.ts$/.test(f) && !f.endsWith(".test.ts"))) {
    assert.doesNotMatch(readFileSync(new URL(file, dir), "utf8"), /OpenPlayers|Test Builder/, file);
  }
});

/** What the landmark stories and plaques establish: a passage that mentions one of these must sit at the right stop or say the right thing. */
test("the tours keep to the canon of the stories and plaques", () => {
  const passage = (tour: string, landmark: string) => tourById(WALKING_TOURS, tour)!.stops.find((s) => s.landmark === landmark)!.passage;
  const story = (id: string) => `${LANDMARKS.find((l) => l.id === id)!.story} ${PLAQUE_LORE[id]}`;
  for (const t of WALKING_TOURS) {
    for (const s of t.stops) {
      const p = s.passage;
      // Sides of the square: the café and the arcade keep the south side, the steps the north.
      if (/\bsouth side\b/i.test(p)) assert.ok(["cafe", "arcade"].includes(s.landmark), `${t.id}/${s.landmark}: only the café and the arcade are on the south side`);
      if (/\bnorth side\b/i.test(p)) assert.equal(s.landmark, "casino", `${t.id}/${s.landmark}`);
      assert.doesNotMatch(p, /\b(two|four|five|six) (stone )?tiers\b/i, "the fountain has three tiers");
      assert.doesNotMatch(p, /\b(four|five|six|seven|nine|ten|twelve)-pointed\b/i, "the star has eight points");
      assert.doesNotMatch(p, /\b(red|blue|green|striped|yellow) awning\b/i, "the café's awning is teal");
      // Things told at one landmark only are looked at from that landmark.
      for (const [thing, home] of [[/\bpergola\b/i, "cafe"], [/\baqueduct\b/i, "street-arch"], [/\bswallows\b/i, "street-arch"], [/\bdoorstep\b/i, "merchant-house"], [/\bcooper\b/i, "arcade"], [/\bbrass disc\b/i, "compass-rose"]] as const) {
        if (thing.test(p)) assert.equal(s.landmark, home, `${t.id}/${s.landmark} mentions ${thing}`);
      }
    }
  }
  // The details the tours lean on are in the source they came from.
  assert.match(story("fountain"), /three tiers/);
  assert.match(passage("stonecutters-eye", "fountain"), /three/);
  assert.match(story("fountain"), /lowest tier was cut wide/);
  assert.match(story("cafe"), /single cutting/);
  assert.match(passage("waters-way", "cafe"), /single cutting/);
  assert.match(story("cafe"), /teal awning/);
  assert.match(story("street-arch"), /aqueduct/);
  assert.match(passage("waters-way", "street-arch"), /aqueduct/);
  assert.match(story("arcade"), /a cooper, a lamp maker/);
  assert.match(story("merchant-house"), /blank on purpose/);
  assert.match(passage("traders-round", "merchant-house"), /blank on purpose/);
  assert.match(story("compass-rose"), /long point of the star aims at the fountain/);
  assert.match(passage("stonecutters-eye", "compass-rose"), /long point aims at the fountain/);
  assert.match(story("casino"), /older than the doors above it/);
  assert.match(story("street-arch"), /masons left their marks/);
});
