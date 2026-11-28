/**
 * R2: the H1 code burn must hold when guesses race. verify reads the code row,
 * compares, then consumes; parallel guesses all read the same failed_attempts.
 * A correct guess that read the row at MAX_CODE_ATTEMPTS - 1 misses, but whose
 * consume lands after the last allowed miss burnt the code, must not sign in.
 * Each request gets its own routes object: the in-memory per-email limiter is
 * per process and evictable, so the database row is the cap under test.
 */
import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";

import { applySliceFixtures } from "../seed/slice-fixtures.mjs";
import { createSessionRoutes } from "../src/routes/session.mjs";
import { MAX_CODE_ATTEMPTS, newCodeRecord } from "../src/auth.mjs";
import { PostgresStore } from "../src/store.mjs";
import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";

const EMAIL_ADDRESS = "usr_visitor@fixture.nervix.invalid";
const USER_ID = "usr_visitor";
const GUESSES = 10;
const EMAIL = Object.freeze({ available: true, send: async () => true });
const LOCAL = () => ({ req: { socket: { remoteAddress: "127.0.0.1" }, headers: {} }, res: { setHeader() {} } });
const available = pgAvailable();

let db;
let pool;
let store;

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_r2" });
  pool = new pg.Pool({ connectionString: db.url });
  store = new PostgresStore(db.url);
  await applySliceFixtures(pool);
});

test.after(async () => {
  await store?.close();
  await pool?.end();
  db?.drop();
});

const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};

/**
 * A store whose latestCode answers only once every guess has read the row (so
 * all see the same stale count), and holds the correct guess until a miss has
 * been recorded: the correct guess racing, and losing to, the last allowed miss.
 */
function racingStore(correctCode) {
  let reads = 0;
  const allRead = deferred();
  const missRecorded = deferred();
  return Object.create(store, {
    latestCode: {
      value: async function latestCode(email, code) {
        const row = await store.latestCode(email);
        reads += 1;
        if (reads === GUESSES) allRead.resolve();
        await allRead.promise;
        if (code === correctCode) await missRecorded.promise;
        return row;
      },
    },
    recordFailedCode: {
      value: async function recordFailedCode(id, max) {
        const count = await store.recordFailedCode(id, max);
        missRecorded.resolve();
        return count;
      },
    },
  });
}

it("a correct guess racing the last allowed miss never signs in once the code is burnt", async () => {
  const record = newCodeRecord(EMAIL_ADDRESS);
  const id = await store.createCode(record);
  await pool.query("UPDATE verification_codes SET failed_attempts = $2 WHERE id = $1", [id, MAX_CODE_ATTEMPTS - 1]);
  await pool.query("DELETE FROM sessions WHERE user_id = $1", [USER_ID]);
  const wrong = record.code === "000000" ? "111111" : "000000";
  const codes = [record.code, ...Array.from({ length: GUESSES - 1 }, () => wrong)];

  const shared = racingStore(record.code);
  const results = await Promise.all(codes.map((code) => {
    // Pass the guessed code to latestCode so the fake can hold the correct one back.
    const guessStore = Object.create(shared, { latestCode: { value: (email) => shared.latestCode(email, code) } });
    const routes = createSessionRoutes({ db: { store: guessStore, email: EMAIL }, clock: { now: () => 0 } });
    return routes["POST /auth/verify"]({ email: EMAIL_ADDRESS, code }, LOCAL()).catch((error) => ({ thrown: error.code ?? error.message }));
  }));

  assert.equal(results.filter((r) => r.verified).length, 0, JSON.stringify(results));
  const sessions = await pool.query("SELECT count(*)::int AS n FROM sessions WHERE user_id = $1", [USER_ID]);
  assert.equal(sessions.rows[0].n, 0, "no session was created");
  const row = (await pool.query("SELECT failed_attempts, consumed_at FROM verification_codes WHERE id = $1", [id])).rows[0];
  assert.ok(row.failed_attempts >= MAX_CODE_ATTEMPTS);
  assert.notEqual(row.consumed_at, null, "the code is burnt");
});

it("an uncontested correct guess still signs in and consumes the code once", async () => {
  const record = newCodeRecord(EMAIL_ADDRESS);
  const id = await store.createCode(record);
  await pool.query("UPDATE verification_codes SET failed_attempts = $2 WHERE id = $1", [id, MAX_CODE_ATTEMPTS - 1]);
  const routes = () => createSessionRoutes({ db: { store, email: EMAIL }, clock: { now: () => 0 } });
  const ok = await routes()["POST /auth/verify"]({ email: EMAIL_ADDRESS, code: record.code }, LOCAL());
  assert.equal(ok.verified, true);
  const again = await routes()["POST /auth/verify"]({ email: EMAIL_ADDRESS, code: record.code }, LOCAL());
  assert.equal(again.error, "already_used");
});
