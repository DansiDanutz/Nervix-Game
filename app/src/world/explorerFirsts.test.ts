// Run from app/: node --test src/world/explorerFirsts.test.ts
// Explorer firsts: the first time this browser did each small thing in the town. A keepsake kept
// in localStorage, so the store reads untrusted text; every case of that is tried here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EMPTY_FIRSTS, EXPLORER_FIRSTS, FIRSTS_COPY, FIRSTS_STORAGE_KEY,
  firstEntries, firstToastText, firstsCount, firstsCountLabel, firstsFrom, hasFirst, isFirstId, mergeFirsts,
  recordFirst, serialiseFirsts,
  type ExplorerFirstsState,
} from "./explorerFirsts.ts";

const T1 = "2026-12-02T09:15:00.000Z";
const T2 = "2026-12-02T09:16:30.000Z";
const T3 = "2026-12-03T18:00:00.000Z";
const IDS = EXPLORER_FIRSTS.map((f) => f.id);
const record = (pairs: readonly (readonly [string, string])[], from: ExplorerFirstsState = EMPTY_FIRSTS) =>
  pairs.reduce((state, [id, at]) => recordFirst(state, id, at), from);
const words = (text: string) => text.trim().split(/\s+/).length;

// --- the catalogue ----------------------------------------------------------------------------

test("the catalogue is a dozen firsts, frozen, with unique ids", () => {
  assert.equal(EXPLORER_FIRSTS.length, 12);
  assert.equal(new Set(IDS).size, IDS.length);
  assert.ok(Object.isFrozen(EXPLORER_FIRSTS));
  for (const first of EXPLORER_FIRSTS) assert.ok(Object.isFrozen(first), first.id);
  for (const id of IDS) assert.match(id, /^[a-z][a-z-]*$/);
});

test("the catalogue names the firsts the town can actually notice, in a fixed order", () => {
  assert.deepEqual(IDS, ["wave", "bow", "cheer", "thanks", "wish", "map", "walk", "notices", "photo", "postcard", "door", "chat"]);
});

test("every first has a short warm title, a line or two, and a hint", () => {
  for (const { id, title, line, hint } of EXPLORER_FIRSTS) {
    assert.ok(words(title) >= 2 && words(title) <= 5, `${id}: title of 2 to 5 words`);
    assert.doesNotMatch(title, /^a first\b/i, `${id}: the toast already says "A first"`);
    const sentences = line.split(/(?<=[.?])\s+/).filter(Boolean).length;
    assert.ok(sentences >= 1 && sentences <= 2, `${id}: one or two sentences`);
    assert.match(line, /[.]$/, id);
    assert.match(hint, /[.]$/, id);
    assert.notEqual(hint, line, id);
  }
  assert.equal(new Set(EXPLORER_FIRSTS.map((f) => f.title)).size, EXPLORER_FIRSTS.length, "titles are distinct");
});

test("hints nudge without naming keys or buttons: they read the same on a phone and a keyboard", () => {
  for (const { id, hint } of EXPLORER_FIRSTS) {
    assert.doesNotMatch(hint, /\b(press|click|tap|key|button|[A-Z]\))\b|\(\w\)/i, id);
  }
});

test("the words never promise a reward: the firsts are a keepsake", () => {
  const texts = [...EXPLORER_FIRSTS.flatMap((f) => [f.title, f.line, f.hint]), ...Object.values(FIRSTS_COPY)];
  for (const text of texts) {
    assert.doesNotMatch(text, /\b(win|winnings|prize|reward|rewards|unlock|unlocks|unlocked|earn|earned|points|bonus|coins?|level up|achievement)\b/i, text);
    assert.doesNotMatch(text, /!/, `${text}: no exclamation marks`);
  }
  assert.ok(Object.isFrozen(FIRSTS_COPY));
});

test("the storage key is versioned and names the feature", () => {
  assert.equal(FIRSTS_STORAGE_KEY, "nervix.explorerFirsts.v1");
});

test("only the catalogue's ids are firsts", () => {
  assert.equal(isFirstId("map"), true);
  for (const value of ["", "Map", "landmark", "__proto__", "constructor", 1, null, undefined, {}]) assert.equal(isFirstId(value), false, String(value));
});

// --- recording ------------------------------------------------------------------------------

test("nothing is found at the start", () => {
  assert.deepEqual(EMPTY_FIRSTS, { found: [] });
  assert.ok(Object.isFrozen(EMPTY_FIRSTS) && Object.isFrozen(EMPTY_FIRSTS.found));
  assert.deepEqual(firstsCount(EMPTY_FIRSTS), { found: 0, total: 12 });
});

test("recording a first returns a new frozen state and leaves the old one as it was", () => {
  const before = EMPTY_FIRSTS;
  const after = recordFirst(before, "map", T1);
  assert.notEqual(after, before);
  assert.deepEqual(before, { found: [] });
  assert.deepEqual(after.found, [{ id: "map", at: T1 }]);
  assert.ok(Object.isFrozen(after) && Object.isFrozen(after.found) && Object.isFrozen(after.found[0]));
  assert.equal(hasFirst(after, "map"), true);
  assert.equal(hasFirst(after, "wave"), false);
});

test("a repeat keeps the first time and returns the same state", () => {
  const once = recordFirst(EMPTY_FIRSTS, "wish", T1);
  const twice = recordFirst(once, "wish", T2);
  assert.equal(twice, once);
  assert.equal(twice.found[0].at, T1);
});

test("an id the catalogue does not know is a no-op", () => {
  const once = recordFirst(EMPTY_FIRSTS, "map", T1);
  for (const id of ["atlantis", "", "MAP", "__proto__"]) assert.equal(recordFirst(once, id, T2), once, id);
});

test("a time that is not an ISO instant is a no-op: a first always has its date", () => {
  for (const at of ["", "yesterday", "2026-12-02", "2026-13-40T99:00:00.000Z", "2026-12-02T09:15:00+01:00"]) {
    assert.equal(recordFirst(EMPTY_FIRSTS, "map", at), EMPTY_FIRSTS, at);
  }
  assert.deepEqual(recordFirst(EMPTY_FIRSTS, "map", "2026-12-02T09:15:00Z").found, [{ id: "map", at: "2026-12-02T09:15:00Z" }]);
});

test("the found list is kept in the catalogue's order, whatever order things were done in", () => {
  const state = record([["chat", T1], ["wave", T2], ["map", T3]]);
  assert.deepEqual(state.found.map((f) => f.id), ["wave", "map", "chat"]);
});

// --- the panel's rows -------------------------------------------------------------------------

test("the rows follow the catalogue: found ones carry title, line and time; locked ones only the hint", () => {
  const entries = firstEntries(record([["door", T2], ["wave", T1]]));
  assert.deepEqual(entries.map((e) => e.id), IDS);
  const wave = EXPLORER_FIRSTS[0];
  assert.deepEqual(entries[0], { id: "wave", found: true, title: wave.title, line: wave.line, at: T1 });
  const bow = EXPLORER_FIRSTS[1];
  assert.deepEqual(entries[1], { id: "bow", found: false, hint: bow.hint });
  assert.equal(entries.filter((e) => e.found).length, 2);
  assert.ok(Object.isFrozen(entries) && entries.every((e) => Object.isFrozen(e)));
});

test("the count and its label say how many of the dozen are found", () => {
  const state = record([["wave", T1], ["map", T1], ["wish", T2], ["chat", T3]]);
  assert.deepEqual(firstsCount(state), { found: 4, total: 12 });
  assert.equal(firstsCountLabel(firstsCount(state)), "4 of 12 found");
  assert.equal(firstsCountLabel(firstsCount(EMPTY_FIRSTS)), "0 of 12 found");
});

test("the toast names the first by its title, and nothing for an unknown id", () => {
  const map = EXPLORER_FIRSTS.find((f) => f.id === "map");
  assert.equal(firstToastText("map"), `A first: ${map?.title}`);
  assert.equal(firstToastText("atlantis"), null);
});

// --- what the browser kept: never trusted as typed --------------------------------------------

test("a state survives being written and read back", () => {
  const state = record([["wave", T1], ["postcard", T2], ["chat", T3]]);
  const raw = serialiseFirsts(state);
  assert.deepEqual(JSON.parse(raw), { found: [{ id: "wave", at: T1 }, { id: "postcard", at: T2 }, { id: "chat", at: T3 }] });
  assert.deepEqual(firstsFrom(raw), state);
  assert.ok(Object.isFrozen(firstsFrom(raw)));
});

test("nothing kept, corrupt text or something that is not a firsts record is an empty state", () => {
  const foreign = [
    null, "", "{", "not json", "null", "42", "\"map\"", "[]", "[{\"id\":\"map\",\"at\":\"2026-12-02T09:15:00.000Z\"}]",
    "{}", "{\"found\":\"map\"}", "{\"found\":{\"id\":\"map\"}}", "{\"found\":null}", "{\"plaques\":[\"fountain\"]}",
  ];
  for (const raw of foreign) assert.deepEqual(firstsFrom(raw), EMPTY_FIRSTS, String(raw));
});

test("a kept string far longer than any real record is not parsed", () => {
  const padded = JSON.stringify({ found: [{ id: "map", at: T1 }], padding: "x".repeat(5000) });
  assert.deepEqual(firstsFrom(padded), EMPTY_FIRSTS);
});

test("only known ids with a real time are read back; the rest are dropped and a repeat keeps its first time", () => {
  const raw = JSON.stringify({
    found: [
      { id: "chat", at: T3 }, { id: "atlantis", at: T1 }, { id: "map", at: "soon" }, { id: "map" }, "wave",
      { id: "wave", at: T2 }, { id: "wave", at: T1 }, { id: 7, at: T1 }, null, { id: "__proto__", at: T1 },
    ],
  });
  assert.deepEqual(firstsFrom(raw).found, [{ id: "wave", at: T2 }, { id: "chat", at: T3 }]);
});

test("extra fields on a kept entry are not carried into the state", () => {
  const raw = JSON.stringify({ found: [{ id: "map", at: T1, granted: "everything" }] });
  assert.deepEqual(firstsFrom(raw).found, [{ id: "map", at: T1 }]);
});

// --- two tabs, one browser --------------------------------------------------------------------

test("merging keeps everything found in either copy, each at its earlier time", () => {
  const mine = record([["map", T2], ["wave", T1]]);
  const theirs = record([["map", T1], ["chat", T3]]);
  const merged = mergeFirsts(mine, theirs);
  assert.deepEqual(merged.found, [{ id: "wave", at: T1 }, { id: "map", at: T1 }, { id: "chat", at: T3 }]);
  assert.deepEqual(mergeFirsts(theirs, mine), merged, "the same answer in either order");
});

test("merging with nothing new returns the same state", () => {
  const mine = record([["map", T1], ["wave", T1]]);
  assert.equal(mergeFirsts(mine, EMPTY_FIRSTS), mine);
  assert.equal(mergeFirsts(mine, record([["map", T2]])), mine);
});

// --- purity -------------------------------------------------------------------------------------

test("the model never reads the clock or the browser: every time and every string is passed in", () => {
  const source = readFileSync(new URL("./explorerFirsts.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /Date\.now|new Date\(|performance\.now|localStorage|window\.|document\./);
  assert.doesNotMatch(source, /^import (?!type )/m, "types only, if anything");
});
