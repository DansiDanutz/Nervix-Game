/**
 * The stored merchant conversation under concurrent writers, on a throwaway
 * Postgres database. Two PostgresStore instances stand for two server
 * processes: they share nothing but the database row.
 *
 * - A save appends its own turns; it never replaces the row with a process's copy.
 * - Writers that find the row busy, or find no row yet, are all kept.
 * - History stays at HISTORY_MAX and support at SUPPORT_MAX, however many arrive at once.
 * - Rows are private per (property, user).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

import { applySliceFixtures } from "../seed/slice-fixtures.mjs";
import { HISTORY_MAX, SUPPORT_MAX } from "../src/conversation.mjs";
import { PostgresStore } from "../src/store.mjs";
import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";

const PROPERTY = "prop_test";
const USER = "usr_visitor";
const OTHER_USER = "usr_sub";
const OVER_HISTORY = 10;
const OVER_SUPPORT = 5;
const BLOCK_POLLS = 200;
const BLOCK_POLL_MS = 10;

const available = pgAvailable();
let db;
let pool;
let processA;
let processB;

const turn = (content) => ({ role: "player", content });
const request = (n, userId = USER) => ({ id: `sup_${n}`, userId, message: `request ${n}` });
const contents = (history) => history.map((t) => t.content);
const storedRow = async (userId = USER) =>
  (await pool.query("SELECT history, support FROM user_conversations WHERE property_id = $1 AND user_id = $2", [PROPERTY, userId])).rows[0];

/** Resolves once `count` saves are waiting on a lock another transaction holds. */
async function blockedSaves(count) {
  for (let poll = 0; poll < BLOCK_POLLS; poll++) {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%INTO user_conversations%'`);
    if (rows[0].n >= count) return;
    await delay(BLOCK_POLL_MS);
  }
  assert.fail(`${count} saves never waited on the held row`);
}

/**
 * Starts `saves` while another transaction holds the conversation row (`hold`),
 * waits until every one of them is blocked on it, then ends that transaction
 * (`end`: COMMIT or ROLLBACK) and returns what the saves resolved to.
 */
async function saveWhileRowIsHeld({ hold, end, saves }) {
  const holder = await pool.connect();
  let holding = false;
  try {
    await holder.query("BEGIN");
    holding = true;
    await holder.query(hold, [PROPERTY, USER]);
    const pending = saves();
    await blockedSaves(pending.length);
    await holder.query(end);
    holding = false;
    return await Promise.all(pending);
  } finally {
    if (holding) await holder.query("ROLLBACK");
    holder.release();
  }
}

const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_conv" });
  pool = new pg.Pool({ connectionString: db.url });
  await applySliceFixtures(pool);
  processA = new PostgresStore(db.url);
  processB = new PostgresStore(db.url);
});

test.beforeEach(async () => {
  if (available) await pool.query("DELETE FROM user_conversations");
});

test.after(async () => {
  await processA?.close();
  await processB?.close();
  await pool?.end();
  db?.drop();
});

it("a save that reaches the database late does not erase a newer turn", async () => {
  // Both requests saw an empty conversation; the one that answered first is written last.
  await processA.saveConversation(PROPERTY, USER, { history: [turn("second")] });
  const stored = await processA.saveConversation(PROPERTY, USER, { history: [turn("first")] });
  assert.deepEqual(contents(stored.history), ["second", "first"]);
  assert.deepEqual(contents((await storedRow()).history), ["second", "first"]);
});

it("a save returns the stored row, with the turns another process saved", async () => {
  await processA.saveConversation(PROPERTY, USER, { history: [turn("from A")] });
  const stored = await processB.saveConversation(PROPERTY, USER, { history: [turn("from B")] });
  assert.deepEqual(contents(stored.history), ["from A", "from B"]);
  assert.deepEqual(stored.support, []);
  assert.deepEqual(contents((await processA.getConversation(PROPERTY, USER)).history), ["from A", "from B"]);
});

it("the first two writers of a conversation are both kept", async () => {
  // Another transaction's uncommitted row makes both writers wait; when it rolls
  // back neither has a row to update, so one inserts and the other must add to it.
  await saveWhileRowIsHeld({
    hold: "INSERT INTO user_conversations (property_id, user_id) VALUES ($1, $2)",
    end: "ROLLBACK",
    saves: () => [
      processA.saveConversation(PROPERTY, USER, { history: [turn("first")] }),
      processB.saveConversation(PROPERTY, USER, { history: [turn("second")] }),
    ],
  });
  assert.deepEqual(contents((await storedRow()).history).sort(), ["first", "second"]);
});

it("two processes writing to a busy row are both kept, after what was there", async () => {
  await processA.saveConversation(PROPERTY, USER, { history: [turn("earlier")] });
  await saveWhileRowIsHeld({
    hold: "SELECT 1 FROM user_conversations WHERE property_id = $1 AND user_id = $2 FOR UPDATE",
    end: "COMMIT",
    saves: () => [
      processA.saveConversation(PROPERTY, USER, { history: [turn("first")] }),
      processB.saveConversation(PROPERTY, USER, { history: [turn("second")] }),
    ],
  });
  const stored = contents((await storedRow()).history);
  assert.equal(stored[0], "earlier");
  assert.deepEqual(stored.slice(1).sort(), ["first", "second"]);
});

it("history keeps the newest HISTORY_MAX turns in the order they arrived", async () => {
  const sent = Array.from({ length: HISTORY_MAX + OVER_HISTORY }, (_, i) => `turn ${i}`);
  let returned;
  for (const content of sent) returned = await processA.saveConversation(PROPERTY, USER, { history: [turn(content)] });
  assert.deepEqual(contents(returned.history), sent.slice(-HISTORY_MAX));
  assert.deepEqual(contents((await storedRow()).history), sent.slice(-HISTORY_MAX));
});

it("one save with more turns than the limit keeps only the newest", async () => {
  const sent = Array.from({ length: HISTORY_MAX + OVER_HISTORY }, (_, i) => `turn ${i}`);
  await processA.saveConversation(PROPERTY, USER, { history: sent.map(turn) });
  assert.deepEqual(contents((await storedRow()).history), sent.slice(-HISTORY_MAX));
  await processA.saveConversation(PROPERTY, USER, { history: sent.map(turn) });
  assert.deepEqual(contents((await storedRow()).history), sent.slice(-HISTORY_MAX));
});

it("history never passes HISTORY_MAX when more turns than that arrive at once", async () => {
  const sent = Array.from({ length: HISTORY_MAX + OVER_HISTORY }, (_, i) => `turn ${i}`);
  await Promise.all(sent.map((content, i) => (i % 2 ? processA : processB).saveConversation(PROPERTY, USER, { history: [turn(content)] })));
  const stored = contents((await storedRow()).history);
  assert.equal(stored.length, HISTORY_MAX);
  assert.equal(new Set(stored).size, HISTORY_MAX, "no turn is stored twice");
  assert.ok(stored.every((content) => sent.includes(content)));
});

it("a support request is refused once the conversation holds SUPPORT_MAX", async () => {
  for (let n = 1; n <= SUPPORT_MAX; n++) {
    const stored = await processA.saveConversation(PROPERTY, USER, { support: [request(n)] });
    assert.equal(stored.support.length, n);
  }
  assert.equal(await processB.saveConversation(PROPERTY, USER, { support: [request(SUPPORT_MAX + 1)] }), null);
  const { support } = await storedRow();
  assert.deepEqual(support.map((r) => r.id), Array.from({ length: SUPPORT_MAX }, (_, i) => `sup_${i + 1}`));
});

it("support never passes SUPPORT_MAX when more requests than that arrive at once", async () => {
  const sent = Array.from({ length: SUPPORT_MAX + OVER_SUPPORT }, (_, i) => request(i + 1));
  const saved = await Promise.all(sent.map((record, i) => (i % 2 ? processA : processB).saveConversation(PROPERTY, USER, { support: [record] })));
  assert.equal(saved.filter((stored) => stored !== null).length, SUPPORT_MAX);
  assert.equal(saved.filter((stored) => stored === null).length, OVER_SUPPORT);
  const { support } = await storedRow();
  assert.equal(support.length, SUPPORT_MAX);
  // Exactly the requests the store said it kept are in the row.
  assert.deepEqual(support.map((r) => r.id).sort(), sent.filter((_, i) => saved[i]).map((r) => r.id).sort());
});

it("more support requests than the limit never open a conversation", async () => {
  const tooMany = Array.from({ length: SUPPORT_MAX + 1 }, (_, i) => request(i + 1));
  assert.equal(await processA.saveConversation(PROPERTY, USER, { support: tooMany }), null);
  assert.equal(await storedRow(), undefined);
});

it("a refused support request stores nothing, and turns are still saved", async () => {
  for (let n = 1; n <= SUPPORT_MAX; n++) await processA.saveConversation(PROPERTY, USER, { support: [request(n)] });
  assert.equal(await processA.saveConversation(PROPERTY, USER, { history: [turn("with it")], support: [request(SUPPORT_MAX + 1)] }), null);
  const full = await storedRow();
  assert.deepEqual(full.history, []);
  assert.equal(full.support.length, SUPPORT_MAX);
  const stored = await processB.saveConversation(PROPERTY, USER, { history: [turn("still talking")] });
  assert.deepEqual(contents(stored.history), ["still talking"]);
  assert.equal(stored.support.length, SUPPORT_MAX);
});

it("turns and support requests are saved without touching each other", async () => {
  await processA.saveConversation(PROPERTY, USER, { history: [turn("help")] });
  await processB.saveConversation(PROPERTY, USER, { support: [request(1)] });
  await processA.saveConversation(PROPERTY, USER, { history: [turn("thanks")] });
  const row = await storedRow();
  assert.deepEqual(contents(row.history), ["help", "thanks"]);
  assert.deepEqual(row.support, [request(1)]);
});

it("one user's saves never reach another user's conversation", async () => {
  await Promise.all([
    processA.saveConversation(PROPERTY, USER, { history: [turn("mine")] }),
    processB.saveConversation(PROPERTY, OTHER_USER, { history: [turn("theirs")] }),
    processA.saveConversation(PROPERTY, OTHER_USER, { support: [request(1, OTHER_USER)] }),
  ]);
  const mine = await storedRow(USER);
  const theirs = await storedRow(OTHER_USER);
  assert.deepEqual(contents(mine.history), ["mine"]);
  assert.deepEqual(mine.support, []);
  assert.deepEqual(contents(theirs.history), ["theirs"]);
  assert.deepEqual(theirs.support, [request(1, OTHER_USER)]);
  assert.equal(await processA.getConversation(PROPERTY, "usr_openplayers"), null);
});
