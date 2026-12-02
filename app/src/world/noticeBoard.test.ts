import test from "node:test";
import assert from "node:assert/strict";
import { whereFrom } from "./bearing.ts";
import { QUEST_DONE_LINE, QUEST_STEPS, questRows } from "./questFlow.ts";
import {
  HOUSE_NAME_MAX_CHARS,
  MAX_OPEN_HOUSES,
  NOTICES,
  NOTICE_COPY,
  NOTICE_STORAGE_KEY,
  NOTICE_WORDS,
  dayKey,
  errandLine,
  isUnread,
  noticeFor,
  openHouseRows,
  readMark,
  type BoardDoor,
} from "./noticeBoard.ts";

const DAY_MS = 86_400_000;
const utc = (y: number, m: number, d: number, h = 0, min = 0) => new Date(Date.UTC(y, m - 1, d, h, min));
const words = (text: string) => text.trim().split(/\s+/);

// ---------------------------------------------------------------------------------------------
// Content: what the clerk pins to the board.
// ---------------------------------------------------------------------------------------------

test("there are 31 notices, every one distinct and frozen", () => {
  assert.equal(NOTICES.length, 31);
  assert.equal(new Set(NOTICES.map((n) => n.toLowerCase())).size, NOTICES.length, "a notice is repeated");
  assert.ok(Object.isFrozen(NOTICES));
});

test("every notice is a short note: 20 to 45 words in tidy sentences", () => {
  assert.deepEqual(NOTICE_WORDS, { min: 20, max: 45 });
  for (const text of NOTICES) {
    const count = words(text).length;
    assert.ok(count >= NOTICE_WORDS.min && count <= NOTICE_WORDS.max, `${count} words: "${text}"`);
    assert.equal(text, text.trim(), `stray whitespace: "${text}"`);
    assert.doesNotMatch(text, /\s{2,}/, `double space: "${text}"`);
    assert.match(text, /^[A-Z]/, `starts lower case: "${text}"`);
    assert.match(text, /[.!?]$/, `no closing punctuation: "${text}"`);
  }
});

test("every notice is about one of the square's own places", () => {
  const place = /fountain|café|awning|casino steps|aqueduct|merchant houses?|compass rose|arcade|street arch/i;
  for (const text of NOTICES) assert.match(text, place, `names no place: "${text}"`);
  // Between them the notices cover the whole square.
  for (const each of [/fountain/i, /café/i, /teal awning/i, /casino steps/i, /aqueduct/i, /merchant house/i, /compass rose/i, /arcade/i]) {
    assert.ok(NOTICES.some((n) => each.test(n)), `no notice mentions ${each}`);
  }
});

const BANNED: ReadonlyArray<readonly [string, RegExp]> = [
  ["a price or a payment", /[£$€]|\b(price[sd]?|pricing|cost(s|ly)?|cheap(er|est)?|discount(s|ed)?|bargains?|free|pay(s|ing|ment|ments)?|paid|buy(s|ing)?|sell(s|ing)?|sale|coins?|money|cash|credits?|tokens?)\b/i],
  ["a reward or winnings", /\b(rewards?|prizes?|win(s|ning|nings|ner|ners)?|won|jackpots?|bonus(es)?|earn(s|ed|ing|ings)?|profits?)\b/i],
  ["gambling encouragement", /\b(bet(s|ting)?|wager(s|ed)?|gambl(e|es|ed|ing|er|ers)|luck(y|ier)?|fortunes?|odds|stakes?|dice|roulette|poker|cards?|tables?\s+are|try your)\b/i],
  ["a promise about features", /\b(soon|coming|upcoming|will be|updates?|features?|release[sd]?|beta|launch(es|ed|ing)?)\b/i],
  ["a digit, a link or a handle", /\d|https?:|www\.|@/],
  ["a date that goes stale", /\b(mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(january|february|march|april|june|july|august|september|october|november|december)\b|\b(tomorrow|yesterday|next (week|month|year))\b/i],
  ["American spelling", /\b(colors?|centers?|travelers?|neighbors?|favorites?|honors?|gray|theaters?|harbors?|jewelry|polishing center|practiced|plow)\b/i],
  ["a fixture name", /open\s?players|test\s?builder/i],
];

test("no notice talks about prices, rewards, winnings or gambling, promises a feature, dates itself, or spells the American way", () => {
  for (const text of NOTICES) {
    for (const [what, pattern] of BANNED) assert.doesNotMatch(text, pattern, `${what}: "${text}"`);
  }
});

/** The only capitalised words allowed away from the start of a sentence: "I" and the game's own place names. */
const PROPER_WORDS = new Set(["I", "Fountain", "Square", "Lost", "Seals", "City"]);

test("the only names in the notices are the game's own places: no brand, company, merchant or person is named", () => {
  for (const text of NOTICES) {
    for (const sentence of text.split(/(?<=[.!?])\s+/)) {
      for (const word of words(sentence).slice(1)) {
        const bare = word.replace(/^[^A-Za-zÀ-ÿ]+/, "").replace(/['’].*$/, "").replace(/[^A-Za-zÀ-ÿ]+$/, "");
        if (/^[A-Z]/.test(bare)) assert.ok(PROPER_WORDS.has(bare), `"${bare}" in "${text}"`);
      }
    }
  }
});

test("the panel's own lines keep the same rules", () => {
  assert.ok(Object.isFrozen(NOTICE_COPY));
  for (const text of Object.values(NOTICE_COPY)) {
    for (const [what, pattern] of BANNED) assert.doesNotMatch(text, pattern, `${what}: "${text}"`);
  }
});

// ---------------------------------------------------------------------------------------------
// Which notice is up today.
// ---------------------------------------------------------------------------------------------

test("the day is the calendar date in UTC, so everyone reads the same board at the same moment", () => {
  assert.equal(dayKey(utc(2026, 12, 2)), "2026-12-02");
  assert.equal(dayKey(utc(2026, 12, 2, 23, 59)), "2026-12-02");
  assert.equal(dayKey(utc(2026, 12, 3, 0, 0)), "2026-12-03");
  assert.equal(dayKey(utc(2027, 1, 1)), "2027-01-01");
  // An offset in the date string changes nothing: it is the same instant.
  assert.equal(dayKey(new Date("2026-12-02T23:30:00-05:00")), "2026-12-03");
});

test("the same date always shows the same notice, whatever the hour", () => {
  const morning = noticeFor(utc(2026, 12, 2, 6));
  const night = noticeFor(utc(2026, 12, 2, 23, 59));
  assert.deepEqual(morning, night);
  assert.equal(morning.day, "2026-12-02");
  assert.equal(morning.text, NOTICES[morning.index]);
  assert.ok(Object.isFrozen(morning));
  assert.deepEqual(noticeFor(utc(2026, 12, 2, 6)), morning, "pure: asking twice changes nothing");
});

test("each new day turns to the next notice, and all 31 come up before one repeats", () => {
  const start = utc(2026, 12, 2).getTime();
  const run = Array.from({ length: 62 }, (_, i) => noticeFor(new Date(start + i * DAY_MS)).index);
  for (let i = 1; i < run.length; i++) assert.equal(run[i], (run[i - 1] + 1) % NOTICES.length);
  assert.equal(new Set(run.slice(0, 31)).size, 31);
  assert.deepEqual(run.slice(31), run.slice(0, 31));
});

test("a date before the epoch or no date at all still yields a real notice", () => {
  for (const date of [utc(1969, 12, 31), utc(1900, 1, 1), new Date(Number.NaN)]) {
    const notice = noticeFor(date);
    assert.ok(Number.isInteger(notice.index) && notice.index >= 0 && notice.index < NOTICES.length, String(date));
    assert.equal(notice.text, NOTICES[notice.index]);
    assert.match(notice.day, /^\d{4}-\d{2}-\d{2}$/);
  }
});

// ---------------------------------------------------------------------------------------------
// The unread dot.
// ---------------------------------------------------------------------------------------------

test("the storage key is namespaced and versioned like the client's other keys", () => {
  assert.equal(NOTICE_STORAGE_KEY, "nervix.notices.v1");
});

test("today's notice is unread until it has been opened once today", () => {
  const today = utc(2026, 12, 2, 9);
  assert.equal(isUnread(null, today), true, "never opened");
  const mark = readMark(today);
  assert.equal(mark, "2026-12-02");
  assert.equal(isUnread(mark, today), false);
  assert.equal(isUnread(mark, utc(2026, 12, 2, 23, 59)), false, "still read later the same day");
  assert.equal(isUnread(mark, utc(2026, 12, 3, 0, 1)), true, "a new day pins a new notice");
});

test("anything else found in storage counts as unread, never as an error", () => {
  const today = utc(2026, 12, 2);
  for (const stored of ["", "true", "2026-12-01", "2026-12-02 ", "{\"day\":\"2026-12-02\"}", "__proto__"]) {
    assert.equal(isUnread(stored, today), true, JSON.stringify(stored));
  }
});

// ---------------------------------------------------------------------------------------------
// Open houses.
// ---------------------------------------------------------------------------------------------

const TOOLS = { whereFrom };
const door = (id: string, label: string, x: number, z: number): BoardDoor => Object.freeze({ id, label, position: Object.freeze([x, 0, z] as const) });
const ORIGIN = Object.freeze({ x: 0, z: 0 });

test("each open house is listed by its runtime name with a bearing and distance from the player", () => {
  const rows = openHouseRows({ doors: [door("slot-1", "Runtime Bakery", 0, -20), door("slot-2", "Runtime Tailor", 10, 0)], position: ORIGIN }, TOOLS);
  assert.deepEqual(rows, [
    { id: "slot-2", name: "Runtime Tailor", where: "10 m east" },
    { id: "slot-1", name: "Runtime Bakery", where: "20 m north" },
  ]);
  assert.ok(Object.isFrozen(rows) && rows.every(Object.isFrozen));
});

test("the bearings follow the player, the nearest door comes first, and a door underfoot is here", () => {
  const doors = [door("a", "Alpha", 0, -20), door("b", "Beta", 10, 0)];
  const moved = openHouseRows({ doors, position: { x: 0, z: -19 } }, TOOLS);
  assert.deepEqual(moved.map((r) => [r.id, r.where]), [["a", "here"], ["b", "20 m south-east"]]);
});

test("no open house gives no rows, and the inputs are never changed", () => {
  assert.deepEqual(openHouseRows({ doors: [], position: ORIGIN }, TOOLS), []);
  const doors = Object.freeze([door("far", "Far", 0, 50), door("near", "Near", 0, 5)]);
  const before = JSON.stringify(doors);
  openHouseRows({ doors, position: ORIGIN }, TOOLS);
  assert.equal(JSON.stringify(doors), before);
});

test("names are shown as the directory gave them, tidied: no blank row, no double entry, no endless name", () => {
  const long = "N".repeat(HOUSE_NAME_MAX_CHARS + 40);
  const rows = openHouseRows({
    doors: [door("a", "  Spaced   Out  ", 0, 4), door("b", "   ", 0, 5), door("a", "Again", 0, 6), door("c", long, 0, 7)],
    position: ORIGIN,
  }, TOOLS);
  assert.deepEqual(rows.map((r) => r.id), ["a", "c"]);
  assert.equal(rows[0].name, "Spaced Out");
  assert.equal(rows[1].name.length, HOUSE_NAME_MAX_CHARS);
  assert.match(rows[1].name, /…$/);
});

test("a long street lists only its nearest houses", () => {
  const doors = Array.from({ length: MAX_OPEN_HOUSES + 5 }, (_, i) => door(`d${i}`, `House ${i}`, 0, 100 - i));
  const rows = openHouseRows({ doors, position: ORIGIN }, TOOLS);
  assert.equal(rows.length, MAX_OPEN_HOUSES);
  assert.equal(rows[0].id, `d${MAX_OPEN_HOUSES + 4}`, "the nearest is first");
});

test("the board names no merchant itself: every name comes from the runtime directory", () => {
  for (const text of [...NOTICES, ...Object.values(NOTICE_COPY)]) assert.doesNotMatch(text, /Runtime|Alpha|Beta/);
  const rows = openHouseRows({ doors: [door("x", "Only From Runtime", 3, 4)], position: ORIGIN }, TOOLS);
  assert.deepEqual(rows.map((r) => r.name), ["Only From Runtime"]);
});

// ---------------------------------------------------------------------------------------------
// Your errand.
// ---------------------------------------------------------------------------------------------

const ERRAND_TOOLS = { questRows, doneLine: QUEST_DONE_LINE };

test("the errand is the Lost Seals quest's next step, in one line", () => {
  assert.equal(errandLine({ stepIndex: 0, seals: [], completed: false }, ERRAND_TOOLS), QUEST_STEPS[0].text);
  assert.equal(errandLine({ stepIndex: 2, seals: [], completed: false }, ERRAND_TOOLS), QUEST_STEPS[2].text);
  assert.equal(errandLine({ stepIndex: 3, seals: ["seal-court"], completed: false }, ERRAND_TOOLS), QUEST_STEPS[3].text);
});

test("a finished quest reads as finished, and an unreadable one is left off the board", () => {
  assert.equal(errandLine({ stepIndex: 5, seals: ["seal-court", "seal-cafe", "seal-venue"], completed: true }, ERRAND_TOOLS), QUEST_DONE_LINE);
  assert.equal(errandLine(null, ERRAND_TOOLS), null);
  // Nothing current and not completed: say nothing rather than guess.
  assert.equal(errandLine({ stepIndex: 0, seals: [], completed: false }, { questRows: () => [], doneLine: QUEST_DONE_LINE }), null);
});
