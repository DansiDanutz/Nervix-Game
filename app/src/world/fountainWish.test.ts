// Run from app/: node --test src/world/fountainWish.test.ts (Node type stripping, no deps)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LANDMARKS } from "./landmarks.ts";
import { dayKey } from "./noticeBoard.ts";
import { PLAQUE_LORE } from "./plaques.ts";
import {
  WISH_COPY, WISH_LANDMARK_ID, WISH_REPLIES, WISH_REPLY_WORDS, WISH_SEED_MAX, WISH_STORAGE_KEY,
  makeWish, parseWishRecord, serializeWishRecord, todaysWish, wishAnnouncement, wishDayKey, wishOffered, wishReply, wishReplyIndex,
  type WishRecord,
} from "./fountainWish.ts";

const utc = (y: number, m: number, d: number, h = 12, min = 0) => new Date(Date.UTC(y, m - 1, d, h, min));
const words = (text: string) => text.trim().split(/\s+/);
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------------------------
// Content: what the town answers.
// ---------------------------------------------------------------------------------------------

const MIN_REPLIES = 28;

test("there are at least 28 replies, every one distinct, and the list cannot be changed", () => {
  assert.ok(WISH_REPLIES.length >= MIN_REPLIES, `only ${WISH_REPLIES.length} replies`);
  const texts = WISH_REPLIES.map((t) => t.toLowerCase());
  assert.equal(new Set(texts).size, texts.length, "a reply is repeated");
  assert.ok(Object.isFrozen(WISH_REPLIES));
  assert.ok(Object.isFrozen(WISH_COPY));
});

test("every reply is 15 to 35 words of tidy, whole sentences", () => {
  assert.deepEqual(WISH_REPLY_WORDS, { min: 15, max: 35 });
  for (const text of WISH_REPLIES) {
    const count = words(text).length;
    assert.ok(count >= WISH_REPLY_WORDS.min && count <= WISH_REPLY_WORDS.max, `${count} words: "${text}"`);
    assert.equal(text, text.trim(), `stray whitespace: "${text}"`);
    assert.doesNotMatch(text, /\s{2,}|\n/, `double space or line break: "${text}"`);
    assert.match(text, /^[A-Z]/, `starts lower case: "${text}"`);
    assert.match(text, /[.!?]$/, `no closing punctuation: "${text}"`);
  }
});

/**
 * The approach of townsfolkLines.test.ts and noticeBoard.test.ts. One difference, on purpose: the
 * word "coin" is allowed, because the fountain's plaque already speaks of coins left in the basin.
 * It is only ever a figure of speech: every other word of money, buying and paying stays banned.
 */
const BANNED: ReadonlyArray<readonly [string, RegExp]> = [
  ["a price or a payment", /[£$€]|\b(price[sd]?|pricing|cost(s|ly)?|cheap(er|est)?|discount(s|ed)?|bargains?|free|pay(s|ing|ment|ments)?|paid|buy(s|ing)?|bought|sell(s|ing)?|sold|sale|spend(s|ing)?|spent|purchase[sd]?|money|cash|credits?|tokens?|wallets?|purses?|gold|silver|pennies|penny|currency|balance)\b/i],
  ["a reward or winnings", /\b(rewards?|prizes?|win(s|ning|nings|ner|ners)?|won|jackpots?|bonus(es)?|earn(s|ed|ing|ings)?|profits?|gifts?|treasures?|unlock(s|ed)?)\b/i],
  ["gambling or luck", /\b(bet(s|ting)?|wager(s|ed)?|gambl(e|es|ed|ing|er|ers)|luck(y|ier|ily)?|fortunes?|fortunate(ly)?|odds|chances?|stakes?|dice|roulette|poker|cards?|tables?|try your)\b/i],
  ["a promise that the wish comes true or changes anything", /\b(comes?\s+true|came\s+true|coming\s+true|grant(s|ed|ing)?|guarantee[sd]?|promis(e|es|ed|ing)|fulfil(s|led|ment)?|answered\s+prayers?|will\s+(happen|come|get|have|receive|find|bring|change)|shall\s+(have|be|come)|in\s+return|magic(al)?|spells?|charms?|blessings?|bless(ed|es)?)\b/i],
  ["a promise about features", /\b(soon|coming|upcoming|will be|updates?|features?|release[sd]?|beta|launch(es|ed|ing)?)\b/i],
  ["a digit, a link or a handle", /\d|https?:|www\.|@/],
  ["a date that goes stale", /\b(mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(january|february|march|april|june|july|august|september|october|november|december)\b|\b(tomorrow|yesterday|next (week|month|year))\b/i],
  ["American spelling", /\b(colors?|centers?|travelers?|neighbors?|favorites?|favors?|honors?|gray|theaters?|harbors?|jewelry|practiced|plow|toward|realiz(e|es|ed)|apologiz(e|es|ed)|recogniz(e|es|ed))\b/i],
  ["a fixture name", /open\s?players|open\s?poker|test\s?builder|nervix/i],
];

test("no reply promises anything, talks of prices, rewards, luck or gambling, promises a feature, or spells the American way", () => {
  for (const text of [...WISH_REPLIES, ...Object.values(WISH_COPY)]) {
    for (const [what, pattern] of BANNED) assert.doesNotMatch(text, pattern, `${what}: "${text}"`);
  }
});

test("the banned patterns catch what they are for", () => {
  const caught = (text: string) => BANNED.some(([, pattern]) => pattern.test(text));
  for (const bad of [
    "Your wish will come true by evening.", "The fountain grants it.", "You feel lucky.", "A prize waits for you.", "It costs nothing.",
    "Buy a second wish at the arcade.", "The water turns a pale color.", "Three coins for 3 wishes.", "A new street is coming.", "Good fortune follows.",
  ]) assert.ok(caught(bad), `not caught: "${bad}"`);
  assert.ok(!caught("Your coin, if you had one, would have joined the others."));
});

/** The only capitalised words allowed away from the start of a sentence: "I" and the game's own place names. */
const PROPER_WORDS = new Set(["I", "Fountain", "Square", "Lost", "Seals", "City"]);

test("the only names in the replies are the game's own places: no brand, company, merchant or person is named", () => {
  for (const text of WISH_REPLIES) {
    for (const sentence of text.split(/(?<=[.!?])\s+/)) {
      for (const word of words(sentence).slice(1)) {
        const bare = word.replace(/^[^A-Za-zÀ-ÿ]+/, "").replace(/['’].*$/, "").replace(/[^A-Za-zÀ-ÿ]+$/, "");
        if (/^[A-Z]/.test(bare)) assert.ok(PROPER_WORDS.has(bare), `"${bare}" in "${text}"`);
      }
    }
  }
  assert.doesNotMatch(readFileSync(new URL("./fountainWish.ts", import.meta.url), "utf8"), /OpenPlayers|Test Builder/i);
});

test("the replies give away nothing of the Lost Seals, and repeat neither the plaque nor the landmark's story", () => {
  const fountain = LANDMARKS.find((l) => l.id === WISH_LANDMARK_ID);
  assert.ok(fountain, "the wish belongs to a landmark that exists");
  for (const text of WISH_REPLIES) {
    assert.doesNotMatch(text, /\bseals?\b/i, text);
    assert.notEqual(text, fountain.story);
    assert.notEqual(text, PLAQUE_LORE[WISH_LANDMARK_ID]);
  }
});

test("the card's own words are the ones asked for", () => {
  assert.equal(WISH_COPY.button, "Make a wish");
  assert.equal(WISH_COPY.kept, "The fountain keeps one wish a day");
  assert.equal(WISH_STORAGE_KEY, "nervix.wish.v1");
});

// ---------------------------------------------------------------------------------------------
// Where a wish can be made.
// ---------------------------------------------------------------------------------------------

test("only the fountain's plaque offers a wish", () => {
  assert.equal(WISH_LANDMARK_ID, "fountain");
  assert.equal(wishOffered("fountain"), true);
  for (const l of LANDMARKS) assert.equal(wishOffered(l.id), l.id === "fountain", l.id);
  for (const other of ["", "Fountain", "fountain ", "toString", "__proto__"]) assert.equal(wishOffered(other), false, other);
});

// ---------------------------------------------------------------------------------------------
// The day and the choice of reply.
// ---------------------------------------------------------------------------------------------

test("the day is the calendar date in UTC, the same day the notice board turns over on", () => {
  assert.equal(wishDayKey(utc(2026, 12, 2)), "2026-12-02");
  assert.equal(wishDayKey(utc(2026, 12, 2, 23, 59)), "2026-12-02");
  assert.equal(wishDayKey(utc(2026, 12, 3, 0, 0)), "2026-12-03");
  for (const date of [utc(2026, 12, 2), utc(2027, 1, 1, 0, 0), utc(2028, 2, 29, 23, 59), new Date(NaN)]) {
    assert.equal(wishDayKey(date), dayKey(date));
  }
});

test("the reply is chosen from the day and the browser's seed, never by chance", () => {
  for (const seed of [0, 1, 7, 123_456, WISH_SEED_MAX]) {
    for (let d = 0; d < 60; d++) {
      const day = wishDayKey(new Date(utc(2026, 1, 1).getTime() + d * DAY_MS));
      const index = wishReplyIndex(seed, day);
      assert.ok(Number.isInteger(index) && index >= 0 && index < WISH_REPLIES.length, `index ${index}`);
      assert.equal(wishReplyIndex(seed, day), index, "the same answer all day");
      assert.equal(wishReply({ seed, day }), WISH_REPLIES[index]);
    }
  }
});

test("over a year one browser hears nearly every reply, and two browsers do not hear the same ones", () => {
  const year = Array.from({ length: 365 }, (_, d) => wishDayKey(new Date(utc(2026, 1, 1).getTime() + d * DAY_MS)));
  const heard = new Set(year.map((day) => wishReplyIndex(42, day)));
  assert.ok(heard.size >= WISH_REPLIES.length - 2, `only ${heard.size} of ${WISH_REPLIES.length} replies in a year`);
  const same = year.filter((day) => wishReplyIndex(42, day) === wishReplyIndex(43, day)).length;
  assert.ok(same < year.length / 4, `${same} days alike for two seeds`);
  const repeats = year.filter((day, i) => i > 0 && wishReplyIndex(42, day) === wishReplyIndex(42, year[i - 1])).length;
  assert.ok(repeats < year.length / 8, `${repeats} days repeat the day before`);
});

// ---------------------------------------------------------------------------------------------
// One wish a day.
// ---------------------------------------------------------------------------------------------

test("before a wish there is no reply; after one, today's reply shows all day and is gone the next", () => {
  const noon = utc(2026, 12, 2);
  assert.equal(todaysWish(null, noon), null);
  const record = makeWish(null, noon, 99);
  assert.deepEqual(record, { seed: 99, day: "2026-12-02" });
  assert.ok(Object.isFrozen(record));
  const reply = todaysWish(record, noon);
  assert.ok(reply !== null && WISH_REPLIES.includes(reply));
  assert.equal(todaysWish(record, utc(2026, 12, 2, 23, 59)), reply);
  assert.equal(todaysWish(record, utc(2026, 12, 3, 0, 0)), null, "a new day, a new wish");
  assert.equal(todaysWish(record, utc(2026, 12, 1)), null, "a clock set back shows no reply from a day that has not come");
});

test("a second wish on the same day changes nothing, and the next day's wish keeps the browser's seed", () => {
  const noon = utc(2026, 12, 2);
  const first = makeWish(null, noon, 99);
  const again = makeWish(first, utc(2026, 12, 2, 18), 5);
  assert.equal(again, first, "the same record: nothing to write");
  const next = makeWish(first, utc(2026, 12, 3), 5);
  assert.deepEqual(next, { seed: 99, day: "2026-12-03" });
  assert.deepEqual(first, { seed: 99, day: "2026-12-02" }, "the earlier record is untouched");
});

test("a seed that is no whole number in range is replaced by zero, so a wish is always answered", () => {
  for (const bad of [NaN, Infinity, -1, 1.5, WISH_SEED_MAX + 1]) {
    const record = makeWish(null, utc(2026, 12, 2), bad);
    assert.equal(record.seed, 0, String(bad));
    assert.ok(WISH_REPLIES.includes(wishReply(record)));
  }
  assert.equal(makeWish(null, utc(2026, 12, 2), WISH_SEED_MAX).seed, WISH_SEED_MAX);
});

test("the announcement is the reply itself, said after the words that a wish was made", () => {
  const text = wishAnnouncement(WISH_REPLIES[0]);
  assert.ok(text.endsWith(WISH_REPLIES[0]));
  assert.match(text, /^Wish made\. /);
});

// ---------------------------------------------------------------------------------------------
// The stored record is untrusted input.
// ---------------------------------------------------------------------------------------------

test("a record written by the game reads back as it was", () => {
  const record: WishRecord = makeWish(null, utc(2026, 12, 2), 4_000_000_000);
  const raw = serializeWishRecord(record);
  assert.equal(raw, '{"seed":4000000000,"day":"2026-12-02"}');
  assert.deepEqual(parseWishRecord(raw), record);
  assert.ok(Object.isFrozen(parseWishRecord(raw)));
});

test("anything else in storage counts as no wish at all", () => {
  const bad: readonly unknown[] = [
    null, undefined, "", "   ", "2026-12-02", "null", "true", "7", "[]", "{}", "{", "not json",
    '{"seed":1}', '{"day":"2026-12-02"}',
    '{"seed":"1","day":"2026-12-02"}', '{"seed":-1,"day":"2026-12-02"}', '{"seed":1.5,"day":"2026-12-02"}',
    '{"seed":4294967296,"day":"2026-12-02"}', '{"seed":1e400,"day":"2026-12-02"}', '{"seed":null,"day":"2026-12-02"}',
    '{"seed":1,"day":20261202}', '{"seed":1,"day":"2026-13-01"}', '{"seed":1,"day":"2026-02-30"}', '{"seed":1,"day":"2026-12-2"}',
    '{"seed":1,"day":"2026-12-02T00:00:00Z"}', '{"seed":1,"day":" 2026-12-02"}', '{"seed":1,"day":null}', '{"seed":1,"day":["2026-12-02"]}',
    '[{"seed":1,"day":"2026-12-02"}]',
    `{"seed":1,"day":"2026-12-02","pad":"${"x".repeat(400)}"}`,
    42, {}, { seed: 1, day: "2026-12-02" },
  ];
  for (const raw of bad) assert.equal(parseWishRecord(raw), null, String(raw));
});

test("a stored record keeps only its two fields, and a forged reply or count in it is ignored", () => {
  const parsed = parseWishRecord('{"seed":3,"day":"2026-12-02","reply":"You are owed a wish.","index":2,"__proto__":{"seed":9}}');
  assert.deepEqual(parsed, { seed: 3, day: "2026-12-02" });
  assert.deepEqual(Object.keys(parsed ?? {}), ["seed", "day"]);
  assert.equal(todaysWish(parsed, utc(2026, 12, 2)), WISH_REPLIES[wishReplyIndex(3, "2026-12-02")]);
});

test("a stored day from the future is no wish today, and wishing then writes today's date", () => {
  const future = parseWishRecord('{"seed":3,"day":"2999-01-01"}');
  assert.ok(future);
  assert.equal(todaysWish(future, utc(2026, 12, 2)), null);
  assert.deepEqual(makeWish(future, utc(2026, 12, 2), 8), { seed: 3, day: "2026-12-02" });
});
