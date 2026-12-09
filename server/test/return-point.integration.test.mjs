/**
 * world_return_points on a throwaway database: the row belongs to the session
 * user, a repeat replaces it, and a deleted user cannot keep one.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { PostgresStore } from "../src/store.mjs";
import { returnPoseForSeat } from "../src/casino-seats.mjs";
import { createThrowawayDb, dropThrowawayDb, pgAvailable } from "./helpers/db.mjs";

const available = pgAvailable();
const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);

let db;
let store;

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_return" });
  store = new PostgresStore(db.url);
  await store.ensureUser("usr_ret_a", "A");
  await store.ensureUser("usr_ret_b", "B");
});

test.after(async () => {
  if (store) await store.close();
  if (db) dropThrowawayDb(db.name);
});

it("saves the server pose for that user only, and a second save replaces it", async () => {
  const first = returnPoseForSeat("t1_s30");
  const saved = await store.saveReturnPoint("usr_ret_a", first);
  assert.equal(saved.seatId, "t1_s30");
  assert.equal(saved.x, first.x);
  assert.equal((await store.getReturnPoint("usr_ret_b")), null);
  const next = returnPoseForSeat("t2_s90");
  const again = await store.saveReturnPoint("usr_ret_a", next);
  assert.equal(again.seatId, "t2_s90");
  assert.equal((await store.getReturnPoint("usr_ret_a")).seatId, "t2_s90");
  const { rows } = await store.pool.query("SELECT count(*)::int AS n FROM world_return_points");
  assert.equal(rows[0].n, 1);
});

it("a missing user saves nothing", async () => {
  assert.equal(await store.saveReturnPoint("usr_missing", returnPoseForSeat("t1_s30")), null);
});
