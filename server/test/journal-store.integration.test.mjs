/**
 * The traveller's journal table and its store methods (W4) on a throwaway database that was
 * never seeded: migration 034 keeps one row per (user, landmark) with the time it was first
 * found, and the store writes a row once and never updates it.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { PostgresStore } from "../src/store.mjs";
import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";

const HOUR_MS = 3_600_000;
const available = pgAvailable();
let db;
let store;
let users = 0;

/** A new user row with nothing in its journal. */
async function newUser() {
  users += 1;
  const id = `usr_journal_store_${users}`;
  await store.ensureUser(id, `Traveller ${users}`);
  return id;
}

const insert = (userId, landmarkId) => store.pool.query("INSERT INTO journal_entries (user_id, landmark_id) VALUES ($1, $2)", [userId, landmarkId]);
/** A user's rows as stored; the time as text keeps the database's full precision. */
const rowsOf = async (userId) =>
  (await store.pool.query("SELECT landmark_id, found_at::text AS found_at FROM journal_entries WHERE user_id = $1 ORDER BY found_at, landmark_id", [userId])).rows;

test.before(() => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_journal_store" });
  store = new PostgresStore(db.url);
});

test.after(async () => {
  await store?.close();
  db?.drop();
});

const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);

it("migration 034: one row per user and landmark, the time defaults to now, and the rows go with the user", async () => {
  const userId = await newUser();
  await insert(userId, "fountain");
  const { rows } = await store.pool.query("SELECT found_at FROM journal_entries WHERE user_id = $1", [userId]);
  assert.ok(rows[0].found_at instanceof Date && Math.abs(Date.now() - rows[0].found_at.getTime()) < HOUR_MS);
  await assert.rejects(insert(userId, "fountain"), /journal_entries_pkey/);
  await assert.rejects(insert("usr_nobody", "fountain"), /journal_entries_user_id_fkey/);
  await store.pool.query("DELETE FROM users WHERE id = $1", [userId]);
  assert.deepEqual(await rowsOf(userId), []);
});

it("migration 034: the table refuses a landmark id that is not a short lower-case id", async () => {
  const userId = await newUser();
  for (const malformed of ["", "Fountain", "two words", "1st", "café", "fountain\n", "x".repeat(65)]) {
    await assert.rejects(insert(userId, malformed), /journal_entries_landmark_id_check/, JSON.stringify(malformed));
  }
  await insert(userId, "x".repeat(64));
  assert.equal((await rowsOf(userId)).length, 1);
});

it("the store lists nothing for a new user or for no user", async () => {
  assert.deepEqual(await store.listJournalEntries(await newUser()), []);
  assert.deepEqual(await store.listJournalEntries(null), []);
  assert.deepEqual(await store.listJournalEntries(undefined), []);
});

it("the store adds an entry once and answers the first time on a repeat, writing nothing", async () => {
  const userId = await newUser();
  const first = await store.addJournalEntry(userId, "street-arch");
  assert.equal(first.created, true);
  assert.equal(first.landmarkId, "street-arch");
  assert.ok(first.foundAt instanceof Date && Object.isFrozen(first));
  const stored = await rowsOf(userId);
  const repeat = await store.addJournalEntry(userId, "street-arch");
  assert.equal(repeat.created, false);
  assert.equal(repeat.foundAt.getTime(), first.foundAt.getTime());
  assert.deepEqual(await rowsOf(userId), stored);
});

it("the store lists a user's own entries in the order found, as frozen rows", async () => {
  const userId = await newUser();
  const other = await newUser();
  await store.addJournalEntry(userId, "street-arch");
  await store.addJournalEntry(other, "fountain");
  await store.addJournalEntry(userId, "arcade");
  const listed = await store.listJournalEntries(userId);
  assert.deepEqual(listed.map((r) => r.landmarkId), ["street-arch", "arcade"]);
  assert.ok(Object.isFrozen(listed) && listed.every(Object.isFrozen));
  assert.ok(listed.every((r) => r.foundAt instanceof Date));
  assert.deepEqual((await store.listJournalEntries(other)).map((r) => r.landmarkId), ["fountain"]);
});

it("eight adds of one entry at once write one row; every call answers that row's time", async () => {
  const userId = await newUser();
  const answers = await Promise.all(Array.from({ length: 8 }, () => store.addJournalEntry(userId, "casino")));
  assert.equal(answers.filter((a) => a.created).length, 1);
  assert.equal(new Set(answers.map((a) => a.foundAt.getTime())).size, 1);
  assert.equal((await rowsOf(userId)).length, 1);
});

it("adding for a user whose row is gone answers null and writes nothing: no database error reaches the caller", async () => {
  assert.equal(await store.addJournalEntry("usr_nobody", "fountain"), null);
  const userId = await newUser();
  await store.pool.query("DELETE FROM users WHERE id = $1", [userId]);
  assert.equal(await store.addJournalEntry(userId, "fountain"), null);
  assert.deepEqual(await rowsOf(userId), []);
  assert.deepEqual(await rowsOf("usr_nobody"), []);
});

it("any other database error still surfaces from the store", async () => {
  const userId = await newUser();
  await assert.rejects(store.addJournalEntry(userId, "Not An Id"), /journal_entries_landmark_id_check/);
});
