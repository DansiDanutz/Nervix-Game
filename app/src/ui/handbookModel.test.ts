import test from "node:test";
import assert from "node:assert/strict";
import type { Handbook } from "./handbookContent.ts";
import { HANDBOOK } from "./handbookContent.ts";
import {
  QUERY_MAX_CHARS, cleanQuery, foldText, handbookText, handbookWordCount, keysIn, plainText, resultSummary, searchHandbook, segmentsOf, wordCount,
} from "./handbookModel.ts";

/** A tiny handbook with known words, so every search rule is pinned without leaning on the real text. */
const SAMPLE: Handbook = Object.freeze({
  title: "Sample Handbook",
  sections: Object.freeze([
    Object.freeze({
      id: "moving", title: "Moving", intro: "How to walk about.",
      entries: Object.freeze([
        Object.freeze({ id: "moving-walk", title: "Walking", body: "Hold `W` to walk and `Shift` to run." }),
        Object.freeze({ id: "moving-leave", title: "Leaving", body: "Press `Esc` to go back to the plaza." }),
      ]),
    }),
    Object.freeze({
      id: "places", title: "Places", intro: null,
      entries: Object.freeze([
        Object.freeze({ id: "places-cafe", title: "The café", body: "A teal awning over the terrace." }),
        Object.freeze({ id: "places-square", title: "Fountain Square", body: "Where you arrive." }),
      ]),
    }),
  ]),
});

const ids = (handbook: Handbook, query: string) =>
  searchHandbook(handbook, query).sections.map((s) => [s.id, s.entries.map((e) => e.id)]);

test("an empty or blank query shows the whole handbook, untouched", () => {
  for (const query of ["", "   ", "\n\t"]) {
    const view = searchHandbook(SAMPLE, query);
    assert.equal(view.filtered, false);
    assert.equal(view.empty, false);
    assert.equal(view.query, "");
    assert.equal(view.sections, SAMPLE.sections, "the same frozen sections, not a copy");
    assert.equal(view.entryCount, 4);
  }
});

test("the query is trimmed, single-spaced and capped", () => {
  assert.equal(cleanQuery("  fountain   square \n"), "fountain square");
  assert.equal(cleanQuery("x".repeat(QUERY_MAX_CHARS + 20)).length, QUERY_MAX_CHARS);
  assert.equal(cleanQuery(undefined as unknown as string), "", "a non-string is an empty query");
});

test("search is a case-insensitive substring match", () => {
  assert.deepEqual(ids(SAMPLE, "TEAL"), [["places", ["places-cafe"]]]);
  assert.deepEqual(ids(SAMPLE, "teal"), ids(SAMPLE, "TeAl"));
  assert.deepEqual(ids(SAMPLE, "rriv"), [["places", ["places-square"]]], "a substring inside a word matches");
});

test("search reads entry titles as well as bodies", () => {
  assert.deepEqual(ids(SAMPLE, "walking"), [["moving", ["moving-walk"]]], "title only");
  assert.deepEqual(ids(SAMPLE, "plaza"), [["moving", ["moving-leave"]]], "body only");
});

test("a match on a section's title or intro keeps the whole section", () => {
  assert.deepEqual(ids(SAMPLE, "places"), [["places", ["places-cafe", "places-square"]]]);
  assert.deepEqual(ids(SAMPLE, "walk about"), [["moving", ["moving-walk", "moving-leave"]]], "intro");
});

test("sections with no match are dropped and the rest keep their order", () => {
  assert.deepEqual(ids(SAMPLE, "to"), [["moving", ["moving-walk", "moving-leave"]]]);
  assert.deepEqual(ids(SAMPLE, "a"), [
    ["moving", ["moving-walk", "moving-leave"]],
    ["places", ["places-cafe", "places-square"]],
  ]);
});

test("accents and key marks never get in the way of a match", () => {
  assert.deepEqual(ids(SAMPLE, "cafe"), [["places", ["places-cafe"]]], "cafe finds café");
  assert.deepEqual(ids(SAMPLE, "CAFÉ"), [["places", ["places-cafe"]]]);
  assert.deepEqual(ids(SAMPLE, "hold w to"), [["moving", ["moving-walk"]]], "the key mark is not part of the text");
  assert.deepEqual(ids(SAMPLE, "`"), [], "the mark itself is never matched");
  assert.equal(foldText("Café `Esc`"), "cafe esc");
  assert.equal(foldText("merchant’s"), "merchant's", "a curly apostrophe matches a typed one");
});

test("nothing found is its own state", () => {
  const view = searchHandbook(SAMPLE, "  zzqx  ");
  assert.equal(view.empty, true);
  assert.equal(view.filtered, true);
  assert.equal(view.query, "zzqx");
  assert.deepEqual(view.sections, []);
  assert.equal(view.entryCount, 0);
  assert.equal(resultSummary(view), "Nothing found for “zzqx”.");
});

test("the summary counts what is shown", () => {
  assert.equal(resultSummary(searchHandbook(SAMPLE, "")), "All 2 sections.");
  assert.equal(resultSummary(searchHandbook(SAMPLE, "teal")), "1 entry in 1 section.");
  assert.equal(resultSummary(searchHandbook(SAMPLE, "a")), "4 entries in 2 sections.");
});

test("search never mutates the handbook and returns frozen views", () => {
  const before = JSON.stringify(SAMPLE);
  const view = searchHandbook(SAMPLE, "teal");
  assert.equal(JSON.stringify(SAMPLE), before);
  assert.ok(Object.isFrozen(view));
  assert.ok(Object.isFrozen(view.sections));
  assert.ok(view.sections.every((s) => Object.isFrozen(s) && Object.isFrozen(s.entries)));
  assert.notEqual(view.sections[0], SAMPLE.sections[1], "a narrowed section is a new object");
  assert.equal(view.sections[0].entries[0], SAMPLE.sections[1].entries[0], "entries are shared, never copied or changed");
  assert.throws(() => (view.sections as unknown as unknown[]).push({}), TypeError);
  assert.deepEqual(searchHandbook(SAMPLE, "teal"), view, "the same question gives the same answer");
});

test("a section kept whole reuses the handbook's own frozen entry list", () => {
  const view = searchHandbook(SAMPLE, "places");
  assert.equal(view.sections[0].entries, SAMPLE.sections[1].entries);
});

test("key marks split a text into plain and key segments", () => {
  assert.deepEqual(segmentsOf("Hold `W` to walk and `Shift` to run."), [
    { text: "Hold ", key: false }, { text: "W", key: true }, { text: " to walk and ", key: false },
    { text: "Shift", key: true }, { text: " to run.", key: false },
  ]);
  assert.deepEqual(segmentsOf("No keys here."), [{ text: "No keys here.", key: false }]);
  assert.deepEqual(segmentsOf("`G` first"), [{ text: "G", key: true }, { text: " first", key: false }]);
  assert.deepEqual(segmentsOf(""), []);
  assert.ok(Object.isFrozen(segmentsOf("Hold `W`.")));
});

test("an unpaired key mark is plain text, never a swallowed sentence", () => {
  assert.deepEqual(segmentsOf("Press `E to enter"), [{ text: "Press `E to enter", key: false }]);
  assert.deepEqual(keysIn("Press `E to enter"), []);
});

test("plain text and key lists come from the same marks", () => {
  assert.equal(plainText("Hold `W` to walk and `Shift` to run."), "Hold W to walk and Shift to run.");
  assert.deepEqual(keysIn("Hold `W` to walk, `Shift` to run, `W` again."), ["W", "Shift", "W"]);
});

test("words are counted without marks or bare punctuation", () => {
  assert.equal(wordCount("Hold `W` to walk."), 4);
  assert.equal(wordCount("  one   two\nthree "), 3);
  assert.equal(wordCount("AGPL-3.0 is one word; 140 is another"), 7);
  assert.equal(wordCount(" - "), 0);
  assert.equal(wordCount(""), 0);
});

test("the handbook's text is every title, intro and body, in reading order", () => {
  assert.deepEqual(handbookText(SAMPLE), [
    "Sample Handbook",
    "Moving", "How to walk about.", "Walking", "Hold `W` to walk and `Shift` to run.", "Leaving", "Press `Esc` to go back to the plaza.",
    "Places", "The café", "A teal awning over the terrace.", "Fountain Square", "Where you arrive.",
  ]);
  assert.equal(handbookWordCount(SAMPLE), 2 + 1 + 4 + 1 + 8 + 1 + 8 + 1 + 2 + 6 + 2 + 3);
});

test("searching the real handbook narrows it and finds a known answer", () => {
  const all = searchHandbook(HANDBOOK, "");
  const wallet = searchHandbook(HANDBOOK, "wallet");
  assert.equal(wallet.empty, false);
  assert.ok(wallet.sections.length < all.sections.length);
  assert.ok(wallet.entryCount < all.entryCount);
  assert.ok(wallet.sections.some((s) => s.id === "questions"));
  assert.equal(searchHandbook(HANDBOOK, "zzqx-not-a-word").empty, true);
});

test("every section of the real handbook can be found by its own title", () => {
  for (const section of HANDBOOK.sections) {
    const found = searchHandbook(HANDBOOK, section.title).sections.find((s) => s.id === section.id);
    assert.equal(found?.entries, section.entries, section.title);
  }
});
