/**
 * The throwaway-database helper waits for sessions to close before it drops (helpers/db.mjs).
 * Without the wait a forced drop raced the pool's closing connections and failed whole test files
 * in CI with "terminating connection due to administrator command" after the test had ended.
 * Sessions here are held by separate psql processes, because the helper waits synchronously and a
 * client in this process could not close while it does.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createThrowawayDb, drainSessions, openSessions, pgAvailable, PG_HOST } from "./helpers/db.mjs";

const available = pgAvailable();
const skip = available ? false : "Postgres not reachable at PGHOST";

/** A psql session on `name` that stays connected for `seconds`, started and confirmed connected. */
async function holdSession(name, seconds) {
  const child = spawn("psql", ["-h", PG_HOST, "-d", name, "-Atc", `SELECT pg_sleep(${Number(seconds)})`], { stdio: "ignore" });
  for (let i = 0; i < 100 && openSessions(name) === 0; i++) await new Promise((r) => setTimeout(r, 20));
  return child;
}

test("a database with nobody connected has no open sessions and drains at once", { skip }, () => {
  const db = createThrowawayDb({ prefix: "nervix_world_drain_a" });
  try {
    assert.equal(openSessions(db.name), 0);
    const startedAt = Date.now();
    assert.equal(drainSessions(db.name), true);
    assert.ok(Date.now() - startedAt < 1000, "no waiting when there is nothing to wait for");
  } finally {
    db.drop();
  }
});

test("draining waits for a session that is about to close, then reports the database empty", { skip }, async () => {
  const db = createThrowawayDb({ prefix: "nervix_world_drain_b" });
  try {
    const session = await holdSession(db.name, 0.4);
    assert.ok(openSessions(db.name) >= 1, "the session is counted while it is connected");
    assert.equal(drainSessions(db.name, { timeoutMs: 5000 }), true);
    assert.equal(openSessions(db.name), 0);
    await once(session, "exit");
  } finally {
    db.drop();
  }
});

test("a session that does not close is given up on at the timeout, and the drop still succeeds", { skip }, async () => {
  const db = createThrowawayDb({ prefix: "nervix_world_drain_c" });
  const session = await holdSession(db.name, 30);
  const startedAt = Date.now();
  assert.equal(drainSessions(db.name, { timeoutMs: 300 }), false);
  assert.ok(Date.now() - startedAt < 3000, "the wait is bounded");
  session.kill();
  await once(session, "exit");
  db.drop();
  assert.equal(openSessions(db.name), 0);
});

test("the session count takes the name as data, never as SQL", { skip }, () => {
  assert.equal(openSessions("no_such_db'; DROP DATABASE postgres; --"), 0);
});
