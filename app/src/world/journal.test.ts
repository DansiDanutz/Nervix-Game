// Run from app/: node --test src/world/journal.test.ts
// W4: the traveller's journal, client model. The server remembers which landmarks were found;
// this joins that list with the landmarks and decides when a landmark is worth recording.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LANDMARKS } from "./landmarks.ts";
import {
  INITIAL_JOURNAL, JOURNAL_COPY, RETRY_BUSY_MS, RETRY_MS,
  countLabel, createJournalStore, failureReason, foundDate, foundFrom, journalCount, journalEntries, journalReducer,
  landmarkToRecord, nextAttemptIn, noticeText, recordedFrom,
  type JournalEvent, type JournalState,
} from "./journal.ts";

const T1 = "2026-12-02T09:15:00.000Z";
const T2 = "2026-12-02T09:16:30.000Z";
const NOW = Date.parse("2026-12-02T10:00:00.000Z");
const run = (events: readonly JournalEvent[], from: JournalState = INITIAL_JOURNAL) => events.reduce(journalReducer, from);
/** A journal that has been read: nothing found unless given. */
const loaded = (found: { id: string; foundAt: string }[] = []) => run([{ type: "load" }, { type: "loaded", epoch: 1, found }]);

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

// --- entries ---------------------------------------------------------------------------------

test("the journal lists every landmark in the game's order, whatever order they were found in", () => {
  const entries = journalEntries(LANDMARKS, [{ id: "fountain", foundAt: T1 }, { id: "compass-rose", foundAt: T2 }]);
  assert.deepEqual(entries.map((e) => e.id), LANDMARKS.map((l) => l.id));
  assert.deepEqual(entries.map((e) => e.found), [true, true, false, false, false, false, false]);
});

test("a found landmark carries its time and its story", () => {
  const fountain = journalEntries(LANDMARKS, [{ id: "fountain", foundAt: T1 }])[1];
  assert.deepEqual(fountain, { id: "fountain", name: "The Fountain", found: true, foundAt: T1, story: LANDMARKS[1].story });
});

test("an unfound landmark is present with its name and hint, and its story is nowhere in the entry", () => {
  const entries = journalEntries(LANDMARKS, [{ id: "fountain", foundAt: T1 }]);
  const cafe = entries[2];
  assert.deepEqual(cafe, { id: "cafe", name: "The Café", found: false, hint: LANDMARKS[2].hint });
  const unfound = JSON.stringify(entries.filter((e) => !e.found));
  for (const l of LANDMARKS) if (l.id !== "fountain") assert.ok(!unfound.includes(l.story.slice(0, 40)), `${l.id} story is hidden`);
});

test("a found id the game does not know is left out, and a repeated id keeps its first time", () => {
  const entries = journalEntries(LANDMARKS, [{ id: "atlantis", foundAt: T1 }, { id: "cafe", foundAt: T1 }, { id: "cafe", foundAt: T2 }]);
  assert.equal(entries.length, LANDMARKS.length);
  assert.deepEqual(entries.filter((e) => e.found).map((e) => [e.id, e.found && e.foundAt]), [["cafe", T1]]);
});

test("the count is of the landmarks listed: \"3 of 7 found\"", () => {
  assert.equal(countLabel(journalCount(LANDMARKS, [])), "0 of 7 found");
  const three = [{ id: "cafe", foundAt: T1 }, { id: "fountain", foundAt: T1 }, { id: "street-arch", foundAt: T2 }];
  assert.deepEqual(journalCount(LANDMARKS, three), { found: 3, total: 7 });
  assert.equal(countLabel(journalCount(LANDMARKS, three)), "3 of 7 found");
  // Never more than the list: an unknown id and a repeat are not counted.
  assert.deepEqual(journalCount(LANDMARKS, [...three, { id: "atlantis", foundAt: T1 }, { id: "cafe", foundAt: T2 }]), { found: 3, total: 7 });
});

// --- the date --------------------------------------------------------------------------------

test("an entry's date reads \"2 December 2026\", in the locale and time zone passed in", () => {
  assert.equal(foundDate(T1, "en-GB", "UTC"), "2 December 2026");
  assert.equal(foundDate(T1, "en-US", "UTC"), "December 2, 2026");
  // The server's time is UTC; the day shown is the reader's.
  assert.equal(foundDate("2026-12-02T23:30:00.000Z", "en-GB", "Asia/Tokyo"), "3 December 2026");
  assert.equal(foundDate("2026-12-02T03:30:00.000Z", "en-GB", "America/New_York"), "1 December 2026");
});

test("a time that is not a date gives no date instead of throwing", () => {
  for (const bad of ["", "yesterday", "2026-13-40T00:00:00Z"]) assert.equal(foundDate(bad, "en-GB", "UTC"), null, JSON.stringify(bad));
  assert.equal(foundDate(T1, "not a locale", "UTC"), null);
  assert.equal(foundDate(T1, "en-GB", "Mars/Olympus"), null);
});

test("the model never reads the clock: every time is passed in", () => {
  const source = readFileSync(new URL("./journal.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /Date\.now|new Date\(\s*\)|performance\.now/);
});

// --- what the server sent ----------------------------------------------------------------------

test("the found list is read from the server's answer in found order", () => {
  const answer = { journal: { found: [{ id: "fountain", foundAt: T1 }, { id: "cafe", foundAt: T2 }], total: 7 } };
  assert.deepEqual(foundFrom(answer), [{ id: "fountain", foundAt: T1 }, { id: "cafe", foundAt: T2 }]);
});

test("a malformed answer is never trusted: bad rows are dropped, a repeat keeps the first, garbage is empty", () => {
  const rows = [
    { id: "fountain", foundAt: T1 }, null, "cafe", { id: 7, foundAt: T1 }, { id: "cafe" }, { id: "", foundAt: T1 }, { id: "arcade", foundAt: 1764666900000 },
    { id: "fountain", foundAt: T2 }, { id: "casino", foundAt: T2, userId: "usr_other" },
  ];
  // Only the two fields the journal uses are kept from a row.
  assert.deepEqual(foundFrom({ journal: { found: rows } }), [{ id: "fountain", foundAt: T1 }, { id: "casino", foundAt: T2 }]);
  for (const garbage of [null, undefined, "ok", 3, [], {}, { journal: null }, { journal: { found: "all" } }]) assert.deepEqual(foundFrom(garbage), []);
});

test("a write's answer counts only when it is the landmark that was asked for", () => {
  assert.deepEqual(recordedFrom({ entry: { id: "cafe", foundAt: T1 }, created: true }, "cafe"), { entry: { id: "cafe", foundAt: T1 }, created: true });
  assert.deepEqual(recordedFrom({ entry: { id: "cafe", foundAt: T1 }, created: false }, "cafe"), { entry: { id: "cafe", foundAt: T1 }, created: false });
  // Only a literal true is a new entry: anything else must not raise the notice.
  assert.equal(recordedFrom({ entry: { id: "cafe", foundAt: T1 }, created: "yes" }, "cafe")?.created, false);
  for (const bad of [null, {}, { entry: null }, { entry: { id: "fountain", foundAt: T1 }, created: true }, { entry: { id: "cafe", foundAt: 1764666900000 }, created: true }]) {
    assert.equal(recordedFrom(bad, "cafe"), null, JSON.stringify(bad));
  }
});

test("a refusal is sorted by its status: signed out, busy, refused for good, or not reached", () => {
  assert.equal(failureReason(401), "signed-out");
  assert.equal(failureReason(429), "busy");
  for (const status of [400, 403, 404, 415]) assert.equal(failureReason(status), "refused", String(status));
  for (const status of [500, 502, 503, null]) assert.equal(failureReason(status), "unreachable", String(status));
});

// --- the state ---------------------------------------------------------------------------------

test("the journal starts signed out with nothing found, nothing in flight and no notice", () => {
  assert.deepEqual(INITIAL_JOURNAL, { status: "signedOut", epoch: 0, found: [], recording: [], failures: [], loadRetryAt: null, newest: null });
});

test("load starts a fresh read; its answer fills the journal", () => {
  const loading = journalReducer(INITIAL_JOURNAL, { type: "load" });
  assert.deepEqual(loading, { ...INITIAL_JOURNAL, status: "loading", epoch: 1 });
  const read = journalReducer(loading, { type: "loaded", epoch: 1, found: [{ id: "fountain", foundAt: T1 }] });
  assert.equal(read.status, "loaded");
  assert.deepEqual(read.found, [{ id: "fountain", foundAt: T1 }]);
});

test("an answer that belongs to an earlier read is ignored", () => {
  const second = run([{ type: "load" }, { type: "load" }]);
  assert.equal(second.epoch, 2);
  assert.equal(journalReducer(second, { type: "loaded", epoch: 1, found: [{ id: "fountain", foundAt: T1 }] }), second);
  assert.equal(journalReducer(second, { type: "load-failed", epoch: 1, at: NOW, reason: "unreachable" }), second);
  // ...and so is an answer that arrives after the player signed out.
  const out = journalReducer(second, { type: "signed-out" });
  assert.equal(journalReducer(out, { type: "loaded", epoch: 2, found: [{ id: "fountain", foundAt: T1 }] }), out);
});

test("a new read forgets the journal it replaces: another player may be signed in", () => {
  const mine = run([{ type: "record", id: "cafe" }], loaded([{ id: "fountain", foundAt: T1 }]));
  const next = journalReducer(mine, { type: "load" });
  assert.deepEqual(next, { ...INITIAL_JOURNAL, status: "loading", epoch: 2 });
});

test("a read that fails waits before the next try: longer when the server is busy, for good when it refuses", () => {
  const loading = journalReducer(INITIAL_JOURNAL, { type: "load" });
  const failed = (reason: "unreachable" | "busy" | "refused") => journalReducer(loading, { type: "load-failed", epoch: 1, at: NOW, reason });
  assert.deepEqual([failed("unreachable").status, failed("unreachable").loadRetryAt], ["failed", NOW + RETRY_MS]);
  assert.equal(failed("busy").loadRetryAt, NOW + RETRY_BUSY_MS);
  assert.equal(failed("refused").loadRetryAt, Number.POSITIVE_INFINITY);
  assert.ok(RETRY_BUSY_MS > RETRY_MS, "429 backs off for longer");
});

test("a read answered \"nobody is signed in\" leaves the journal signed out", () => {
  const out = run([{ type: "load" }, { type: "load-failed", epoch: 1, at: NOW, reason: "signed-out" }]);
  assert.deepEqual(out, { ...INITIAL_JOURNAL, epoch: 1 });
});

test("recording puts a landmark in flight once, and only in a journal that has been read", () => {
  assert.equal(journalReducer(INITIAL_JOURNAL, { type: "record", id: "cafe" }), INITIAL_JOURNAL);
  const loading = journalReducer(INITIAL_JOURNAL, { type: "load" });
  assert.equal(journalReducer(loading, { type: "record", id: "cafe" }), loading);
  const flying = journalReducer(loaded(), { type: "record", id: "cafe" });
  assert.deepEqual(flying.recording, ["cafe"]);
  assert.equal(journalReducer(flying, { type: "record", id: "cafe" }), flying);
  // A landmark the journal already holds is never in flight.
  const held = loaded([{ id: "cafe", foundAt: T1 }]);
  assert.equal(journalReducer(held, { type: "record", id: "cafe" }), held);
});

test("a new entry joins the journal last and becomes the newest, for the notice", () => {
  const before = run([{ type: "record", id: "cafe" }], loaded([{ id: "fountain", foundAt: T1 }]));
  const after = journalReducer(before, { type: "recorded", epoch: 1, entry: { id: "cafe", foundAt: T2 }, created: true });
  assert.deepEqual(after.found, [{ id: "fountain", foundAt: T1 }, { id: "cafe", foundAt: T2 }]);
  assert.deepEqual(after.recording, []);
  assert.deepEqual(after.newest, { id: "cafe", foundAt: T2 });
});

test("an entry the server already held joins the journal without a notice", () => {
  const before = run([{ type: "record", id: "cafe" }], loaded());
  const after = journalReducer(before, { type: "recorded", epoch: 1, entry: { id: "cafe", foundAt: T1 }, created: false });
  assert.deepEqual(after.found, [{ id: "cafe", foundAt: T1 }]);
  assert.equal(after.newest, null);
});

test("a write's answer is ignored when nothing was in flight for it or it belongs to an earlier journal", () => {
  const quiet = loaded();
  assert.equal(journalReducer(quiet, { type: "recorded", epoch: 1, entry: { id: "cafe", foundAt: T1 }, created: true }), quiet);
  // The same landmark is in flight again in the next journal: the old answer still does not count.
  const next = run([{ type: "record", id: "cafe" }, { type: "load" }, { type: "loaded", epoch: 2, found: [] }, { type: "record", id: "cafe" }], loaded());
  assert.equal(journalReducer(next, { type: "recorded", epoch: 1, entry: { id: "cafe", foundAt: T1 }, created: true }), next);
  assert.equal(journalReducer(next, { type: "record-failed", epoch: 1, id: "cafe", at: NOW, reason: "unreachable" }), next);
});

test("a failed write leaves the journal readable and remembers when that landmark may be tried again", () => {
  const before = run([{ type: "record", id: "cafe" }], loaded([{ id: "fountain", foundAt: T1 }]));
  const failed = (reason: "unreachable" | "busy" | "refused") => journalReducer(before, { type: "record-failed", epoch: 1, id: "cafe", at: NOW, reason });
  const unreachable = failed("unreachable");
  assert.equal(unreachable.status, "loaded");
  assert.deepEqual(unreachable.found, [{ id: "fountain", foundAt: T1 }]);
  assert.deepEqual(unreachable.recording, []);
  assert.deepEqual(unreachable.failures, [{ id: "cafe", retryAt: NOW + RETRY_MS }]);
  assert.equal(unreachable.newest, null, "a failure is never announced");
  assert.deepEqual(failed("busy").failures, [{ id: "cafe", retryAt: NOW + RETRY_BUSY_MS }]);
  assert.deepEqual(failed("refused").failures, [{ id: "cafe", retryAt: Number.POSITIVE_INFINITY }]);
});

test("a later failure replaces the earlier one for that landmark, and success clears it", () => {
  const once = run([{ type: "record", id: "cafe" }, { type: "record-failed", epoch: 1, id: "cafe", at: NOW, reason: "unreachable" }], loaded());
  const twice = run([{ type: "record", id: "cafe" }, { type: "record-failed", epoch: 1, id: "cafe", at: NOW + RETRY_MS, reason: "busy" }], once);
  assert.deepEqual(twice.failures, [{ id: "cafe", retryAt: NOW + RETRY_MS + RETRY_BUSY_MS }]);
  const done = run([{ type: "record", id: "cafe" }, { type: "recorded", epoch: 1, entry: { id: "cafe", foundAt: T1 }, created: true }], twice);
  assert.deepEqual(done.failures, []);
});

test("a write answered \"sign in\" signs the journal out: nothing is kept on screen that the server does not hold", () => {
  const before = run([{ type: "record", id: "cafe" }], loaded([{ id: "fountain", foundAt: T1 }]));
  const out = journalReducer(before, { type: "record-failed", epoch: 1, id: "cafe", at: NOW, reason: "signed-out" });
  assert.deepEqual(out, { ...INITIAL_JOURNAL, epoch: 1 });
});

test("the notice is put away only for the entry it showed", () => {
  const shown = run([{ type: "record", id: "cafe" }, { type: "recorded", epoch: 1, entry: { id: "cafe", foundAt: T1 }, created: true }], loaded());
  assert.equal(journalReducer(shown, { type: "notice-done", id: "fountain" }), shown);
  const away = journalReducer(shown, { type: "notice-done", id: "cafe" });
  assert.equal(away.newest, null);
  assert.deepEqual(away.found, [{ id: "cafe", foundAt: T1 }], "the entry stays");
});

test("signing out empties the journal, and doing so twice changes nothing", () => {
  const out = journalReducer(loaded([{ id: "fountain", foundAt: T1 }]), { type: "signed-out" });
  assert.deepEqual(out, { ...INITIAL_JOURNAL, epoch: 1 });
  assert.equal(journalReducer(out, { type: "signed-out" }), out);
  assert.equal(journalReducer(INITIAL_JOURNAL, { type: "signed-out" }), INITIAL_JOURNAL);
});

test("no event mutates the state it is given, and every state is frozen", () => {
  const events: JournalEvent[] = [
    { type: "load" }, { type: "loaded", epoch: 1, found: [{ id: "fountain", foundAt: T1 }] }, { type: "record", id: "cafe" },
    { type: "record-failed", epoch: 1, id: "cafe", at: NOW, reason: "busy" }, { type: "record", id: "cafe" },
    { type: "recorded", epoch: 1, entry: { id: "cafe", foundAt: T2 }, created: true }, { type: "notice-done", id: "cafe" },
    { type: "load" }, { type: "load-failed", epoch: 2, at: NOW, reason: "unreachable" }, { type: "signed-out" },
  ];
  // deepFreeze makes any write throw (ES modules are strict).
  const last = events.reduce((state, event) => {
    const next = journalReducer(deepFreeze(state), deepFreeze(event));
    for (const part of [next, next.found, next.recording, next.failures]) assert.ok(Object.isFrozen(part), event.type);
    return next;
  }, INITIAL_JOURNAL);
  assert.equal(last.status, "signedOut");
});

// --- what to record now ------------------------------------------------------------------------

test("the landmark the player stands at is recorded when the journal is read and does not hold it", () => {
  assert.equal(landmarkToRecord(loaded(), "cafe", LANDMARKS, NOW), "cafe");
  assert.equal(landmarkToRecord(loaded([{ id: "fountain", foundAt: T1 }]), "cafe", LANDMARKS, NOW), "cafe");
});

test("nothing is recorded while standing nowhere, at something that is not a landmark, or at one already found", () => {
  assert.equal(landmarkToRecord(loaded(), null, LANDMARKS, NOW), null);
  assert.equal(landmarkToRecord(loaded(), "atlantis", LANDMARKS, NOW), null);
  assert.equal(landmarkToRecord(loaded(), "toString", LANDMARKS, NOW), null);
  assert.equal(landmarkToRecord(loaded([{ id: "cafe", foundAt: T1 }]), "cafe", LANDMARKS, NOW), null);
});

test("nothing is recorded before the journal has been read, or by a player who is signed out", () => {
  const loading = journalReducer(INITIAL_JOURNAL, { type: "load" });
  const failed = journalReducer(loading, { type: "load-failed", epoch: 1, at: NOW, reason: "unreachable" });
  for (const state of [INITIAL_JOURNAL, loading, failed]) assert.equal(landmarkToRecord(state, "cafe", LANDMARKS, NOW + RETRY_MS * 10), null, state.status);
});

test("a landmark already in flight is not sent again, but another one is", () => {
  const flying = journalReducer(loaded(), { type: "record", id: "cafe" });
  assert.equal(landmarkToRecord(flying, "cafe", LANDMARKS, NOW), null);
  assert.equal(landmarkToRecord(flying, "fountain", LANDMARKS, NOW), "fountain");
});

test("after a failure the landmark waits out its back-off, then is tried again", () => {
  const failed = run([{ type: "record", id: "cafe" }, { type: "record-failed", epoch: 1, id: "cafe", at: NOW, reason: "unreachable" }], loaded());
  assert.equal(landmarkToRecord(failed, "cafe", LANDMARKS, NOW), null);
  assert.equal(landmarkToRecord(failed, "cafe", LANDMARKS, NOW + RETRY_MS - 1), null);
  assert.equal(landmarkToRecord(failed, "cafe", LANDMARKS, NOW + RETRY_MS), "cafe");
  // The back-off is the landmark's own: another one is recorded at once.
  assert.equal(landmarkToRecord(failed, "fountain", LANDMARKS, NOW), "fountain");
});

test("429 waits longer, and a landmark the server refused is not sent again", () => {
  const busy = run([{ type: "record", id: "cafe" }, { type: "record-failed", epoch: 1, id: "cafe", at: NOW, reason: "busy" }], loaded());
  assert.equal(landmarkToRecord(busy, "cafe", LANDMARKS, NOW + RETRY_MS), null);
  assert.equal(landmarkToRecord(busy, "cafe", LANDMARKS, NOW + RETRY_BUSY_MS), "cafe");
  const refused = run([{ type: "record", id: "cafe" }, { type: "record-failed", epoch: 1, id: "cafe", at: NOW, reason: "refused" }], loaded());
  assert.equal(landmarkToRecord(refused, "cafe", LANDMARKS, NOW + RETRY_BUSY_MS * 1000), null);
});

test("the wait until the next try: for a failed read, and for the landmark the player still stands at", () => {
  const unread = run([{ type: "load" }, { type: "load-failed", epoch: 1, at: NOW, reason: "unreachable" }]);
  assert.equal(nextAttemptIn(unread, null, NOW), RETRY_MS);
  assert.equal(nextAttemptIn(unread, null, NOW + 5000), RETRY_MS - 5000);
  assert.equal(nextAttemptIn(unread, null, NOW + RETRY_MS * 2), 0, "never negative");
  const failed = run([{ type: "record", id: "cafe" }, { type: "record-failed", epoch: 1, id: "cafe", at: NOW, reason: "busy" }], loaded());
  assert.equal(nextAttemptIn(failed, "cafe", NOW + 1000), RETRY_BUSY_MS - 1000);
});

test("there is nothing to wait for when nothing failed, the player walked away, or the refusal is for good", () => {
  assert.equal(nextAttemptIn(INITIAL_JOURNAL, "cafe", NOW), null);
  assert.equal(nextAttemptIn(loaded(), "cafe", NOW), null);
  const failed = run([{ type: "record", id: "cafe" }, { type: "record-failed", epoch: 1, id: "cafe", at: NOW, reason: "unreachable" }], loaded());
  assert.equal(nextAttemptIn(failed, null, NOW), null);
  assert.equal(nextAttemptIn(failed, "fountain", NOW), null);
  const refused = run([{ type: "record", id: "cafe" }, { type: "record-failed", epoch: 1, id: "cafe", at: NOW, reason: "refused" }], loaded());
  assert.equal(nextAttemptIn(refused, "cafe", NOW), null);
  const refusedRead = run([{ type: "load" }, { type: "load-failed", epoch: 1, at: NOW, reason: "refused" }]);
  assert.equal(nextAttemptIn(refusedRead, null, NOW), null);
  // The retry is already in flight: its answer, not a timer, moves the journal on.
  const retrying = journalReducer(failed, { type: "record", id: "cafe" });
  assert.equal(nextAttemptIn(retrying, "cafe", NOW), null);
});

// --- the notice and the words --------------------------------------------------------------------

test("the notice names the landmark that was added", () => {
  assert.equal(noticeText(LANDMARKS, { id: "cafe", foundAt: T1 }), "Added to your journal: The Café");
  assert.equal(noticeText(LANDMARKS, null), null);
  assert.equal(noticeText(LANDMARKS, { id: "atlantis", foundAt: T1 }), null);
});

test("the journal's words say how to start and never promise a reward: it is a keepsake", () => {
  assert.match(JOURNAL_COPY.empty, /walk up to a landmark/i);
  assert.match(JOURNAL_COPY.signedOut, /sign in/i);
  assert.equal(JOURNAL_COPY.notFound, "Not found yet");
  for (const [key, text] of Object.entries(JOURNAL_COPY)) {
    assert.doesNotMatch(text, /\b(win|winnings|prize|reward|rewards|unlock|unlocks|earn|points|bonus)\b/i, key);
    assert.doesNotMatch(text, /!/, `${key}: no exclamation marks`);
  }
});

// --- the store -----------------------------------------------------------------------------------

test("the store applies events and tells its listeners only when the state changed", () => {
  const store = createJournalStore();
  let calls = 0;
  const stop = store.subscribe(() => { calls += 1; });
  assert.equal(store.get(), INITIAL_JOURNAL);
  store.dispatch({ type: "signed-out" });
  assert.equal(calls, 0, "nothing changed");
  store.dispatch({ type: "load" });
  assert.equal(calls, 1);
  assert.equal(store.get().status, "loading");
  stop();
  store.dispatch({ type: "loaded", epoch: 1, found: [] });
  assert.equal(calls, 1, "unsubscribed");
  assert.equal(store.get().status, "loaded");
});

test("two stores do not share a journal", () => {
  const a = createJournalStore();
  const b = createJournalStore();
  a.dispatch({ type: "load" });
  assert.equal(b.get(), INITIAL_JOURNAL);
});
