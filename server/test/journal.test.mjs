/**
 * The traveller's journal (W4), pure rules: landmark ids come from the shared contract, a body
 * names one of them and nothing else, the response shape is fixed, and a journal never holds more
 * entries than there are landmarks. No database or port needed.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  LANDMARK_IDS, JOURNAL_CAP, JournalError, isLandmarkId, parseJournalInput, entryView, journalView, foundEntry, assertRoom,
} from "../src/journal.mjs";

const CONTRACT = JSON.parse(readFileSync(new URL("../../shared/contracts/landmarks.json", import.meta.url), "utf8"));
const at = (second) => new Date(Date.UTC(2026, 11, 2, 10, 0, second));
const row = (landmarkId, second = 0) => Object.freeze({ landmarkId, foundAt: at(second) });
const refusal = (code) => (error) => error instanceof JournalError && error.name === code;

test("LANDMARK_IDS is the contract's list, in its order, and frozen", () => {
  assert.deepEqual([...LANDMARK_IDS], CONTRACT.landmarks.map((l) => l.id));
  assert.ok(Object.isFrozen(LANDMARK_IDS));
});

test("the cap is the number of landmarks", () => {
  assert.equal(JOURNAL_CAP, CONTRACT.landmarks.length);
  assert.equal(JOURNAL_CAP, 7);
});

test("isLandmarkId accepts contract ids only, exactly as written", () => {
  for (const id of LANDMARK_IDS) assert.equal(isLandmarkId(id), true, id);
  for (const value of ["Fountain", " fountain", "fountain ", "fountains", "", "constructor", "__proto__", "length", "0", 0, null, undefined, ["fountain"], { id: "fountain" }]) {
    assert.equal(isLandmarkId(value), false, JSON.stringify(value));
  }
});

test("parseJournalInput returns the landmark id of a well-formed body", () => {
  for (const id of LANDMARK_IDS) assert.equal(parseJournalInput({ landmark: id }), id);
});

test("a userId in the body is tolerated and never read: identity is the session", () => {
  assert.equal(parseJournalInput({ landmark: "cafe", userId: "usr_someone_else" }), "cafe");
});

test("an unknown, missing or mistyped landmark is refused as unknown_landmark", () => {
  for (const body of [{}, { landmark: "harbour" }, { landmark: "" }, { landmark: "Fountain" }, { landmark: 3 }, { landmark: null }, { landmark: ["fountain"] }, { landmark: { id: "fountain" } }, { landmark: "__proto__" }]) {
    assert.throws(() => parseJournalInput(body), refusal("unknown_landmark"), JSON.stringify(body));
  }
});

test("a body that is not an object, or carries any other field, is refused as invalid_journal", () => {
  for (const body of [null, undefined, "fountain", 7, true, ["fountain"], [{ landmark: "fountain" }]]) {
    assert.throws(() => parseJournalInput(body), refusal("invalid_journal"), JSON.stringify(body));
  }
  for (const extra of ["foundAt", "found", "total", "reward", "landmarks", "x"]) {
    assert.throws(() => parseJournalInput({ landmark: "fountain", [extra]: 1 }), refusal("invalid_journal"), extra);
  }
});

test("__proto__ and constructor are refused as a body key and as a landmark, as JSON delivers them", () => {
  const asKey = ['{"__proto__":{"landmark":"fountain"}}', '{"landmark":"fountain","__proto__":{"userId":"x"}}', '{"landmark":"fountain","constructor":{"name":"x"}}', '{"constructor":{"prototype":{"landmark":"fountain"}}}'];
  for (const json of asKey) assert.throws(() => parseJournalInput(JSON.parse(json)), refusal("invalid_journal"), json);
  for (const landmark of ["__proto__", "constructor", "prototype", "toString", "hasOwnProperty"]) {
    assert.throws(() => parseJournalInput({ landmark }), refusal("unknown_landmark"), landmark);
  }
  assert.equal({}.landmark, undefined);
});

test("a refusal never repeats what the client sent", () => {
  const sent = "z".repeat(5000);
  for (const body of [{ landmark: sent }, { landmark: "fountain", [sent]: 1 }]) {
    assert.throws(() => parseJournalInput(body), (error) => error instanceof JournalError && !error.message.includes("zzzz") && error.message.length < 300);
  }
});

test("entryView is the public entry: the landmark id and the time it was first found, as an ISO string", () => {
  const view = entryView(row("fountain", 5));
  assert.deepEqual(view, { id: "fountain", foundAt: "2026-12-02T10:00:05.000Z" });
  assert.ok(Object.isFrozen(view));
});

test("journalView lists the entries in the order given, with the number of landmarks as the total", () => {
  const view = journalView([row("cafe", 1), row("compass-rose", 2)]);
  assert.deepEqual(view, {
    found: [{ id: "cafe", foundAt: "2026-12-02T10:00:01.000Z" }, { id: "compass-rose", foundAt: "2026-12-02T10:00:02.000Z" }],
    total: 7,
  });
  assert.ok(Object.isFrozen(view) && Object.isFrozen(view.found));
});

test("an empty journal is no entries out of seven", () => {
  assert.deepEqual(journalView([]), { found: [], total: 7 });
});

test("journalView hides a stored id the contract does not list, and never shows more than the cap", () => {
  assert.deepEqual(journalView([row("old-landmark", 1), row("arcade", 2)]).found.map((e) => e.id), ["arcade"]);
  const twice = [...LANDMARK_IDS, ...LANDMARK_IDS].map((id, i) => row(id, i));
  assert.equal(journalView(twice).found.length, JOURNAL_CAP);
});

test("foundEntry is the stored row of a landmark already in the journal, else null", () => {
  const rows = [row("cafe", 1), row("arcade", 2)];
  assert.equal(foundEntry(rows, "arcade"), rows[1]);
  assert.equal(foundEntry(rows, "fountain"), null);
  assert.equal(foundEntry([], "fountain"), null);
});

test("assertRoom counts only landmarks the contract lists, and refuses once all of them are held", () => {
  const all = LANDMARK_IDS.map((id, i) => row(id, i));
  assert.doesNotThrow(() => assertRoom([]));
  assert.doesNotThrow(() => assertRoom(all.slice(0, JOURNAL_CAP - 1)));
  assert.throws(() => assertRoom(all), refusal("journal_full"));
  assert.throws(() => assertRoom([...all, ...all]), refusal("journal_full"));
});

test("a stored id the contract no longer lists never fills a journal", () => {
  const stale = (n) => Array.from({ length: n }, (_, i) => row(`old-${i}`, i));
  const all = LANDMARK_IDS.map((id, i) => row(id, i));
  assert.doesNotThrow(() => assertRoom(stale(JOURNAL_CAP)));
  assert.doesNotThrow(() => assertRoom(stale(JOURNAL_CAP + 3)));
  assert.doesNotThrow(() => assertRoom([...stale(1), ...all.slice(0, JOURNAL_CAP - 1)]));
  assert.throws(() => assertRoom([...stale(2), ...all]), refusal("journal_full"));
});
