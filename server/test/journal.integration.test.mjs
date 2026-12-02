/**
 * The traveller's journal (W4) on a throwaway database that was never seeded: GET and POST
 * /me/journal over HTTP on the real server. The table and the store methods are covered in
 * journal-store.integration.test.mjs.
 *
 * What is proved here: a journal belongs to the session user and to nobody a body names; a
 * landmark is one of the contract's ids or the write is refused and nothing is stored; a replay
 * keeps the first time; a journal holds one row per contract landmark, seven in all; and writes
 * are budgeted per client.
 * What is deliberately not checked anywhere: that the player stood at the landmark.
 *
 * Every test makes its own traveller with its own client address, so no test spends another's
 * write budget or reads another's rows.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import pg from "pg";

import { PostgresStore } from "../src/store.mjs";
import { AccessError } from "../src/entitlement.mjs";
import { JOURNAL_CAP, LANDMARK_IDS } from "../src/journal.mjs";
import { createJournalRoutes, JOURNAL_WRITE_RATE } from "../src/routes/journal.mjs";
import { createRequestHandler } from "../src/routes/dispatch.mjs";
import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";
import { createFakeClock } from "./helpers/fakeClock.mjs";
import { pickTestPort } from "./helpers/ports.mjs";
import { startServer } from "./helpers/server.mjs";

const PORT_SLOT = 14;
const HOUR_MS = 3_600_000;
const MS_PER_SECOND = 1000;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const EMPTY = Object.freeze({ journal: { found: [], total: 7 } });
const available = pgAvailable();
let db;
let pool;
let store;
let server;
let travellers = 0;

/** A new signed-in traveller: a user row, a live session and a client address of their own. */
async function traveller() {
  travellers += 1;
  const id = `usr_journal_${travellers}`;
  await store.ensureUser(id, `Traveller ${travellers}`);
  const token = await store.createSession(id, new Date(Date.now() + HOUR_MS));
  return Object.freeze({ id, token, client: `203.0.113.${travellers}` });
}

/** One request. `who` may carry a session token and the client address the proxy reports. */
async function call(method, path, who, body, extraHeaders = {}) {
  const headers = { "content-type": "application/json", ...extraHeaders };
  if (who?.token) headers.authorization = `Bearer ${who.token}`;
  if (who?.client) headers["x-forwarded-for"] = who.client;
  const res = await fetch(`${server.base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

const find = (who, landmark) => call("POST", "/me/journal", who, { landmark });
const read = (who) => call("GET", "/me/journal", who);
/** A user's rows as stored, in found order; the time as text keeps the database's full precision. */
const rowsOf = async (userId) =>
  (await pool.query("SELECT landmark_id, found_at::text AS found_at FROM journal_entries WHERE user_id = $1 ORDER BY found_at, landmark_id", [userId])).rows;
const idsOf = async (userId) => (await rowsOf(userId)).map((r) => r.landmark_id);
const countAll = async () => (await pool.query("SELECT count(*)::int AS n FROM journal_entries")).rows[0].n;
const insert = (userId, landmarkId) => pool.query("INSERT INTO journal_entries (user_id, landmark_id) VALUES ($1, $2)", [userId, landmarkId]);
const capReached = (error) => error instanceof AccessError && error.code === "cap_reached";

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_journal" });
  pool = new pg.Pool({ connectionString: db.url });
  store = new PostgresStore(db.url);
  server = await startServer({ port: await pickTestPort(PORT_SLOT), env: { DATABASE_URL: db.url } });
});

test.after(async () => {
  server?.stop();
  await store?.close();
  await pool?.end();
  db?.drop();
});

const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);

// ---------- GET and POST /me/journal over HTTP ----------

it("a new traveller's journal is empty: nothing found, out of seven", async () => {
  const a = await traveller();
  const r = await read(a);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, EMPTY);
});

it("finding two landmarks lists them in the order found, each with its time", async () => {
  const a = await traveller();
  // Found against the contract's order (the compass rose is its first id), so the order read back is the order found.
  const first = await find(a, "cafe");
  const second = await find(a, "compass-rose");
  for (const [r, id] of [[first, "cafe"], [second, "compass-rose"]]) {
    assert.equal(r.status, 200, id);
    assert.deepEqual(Object.keys(r.body).sort(), ["created", "entry"]);
    assert.equal(r.body.created, true);
    assert.deepEqual(Object.keys(r.body.entry).sort(), ["foundAt", "id"]);
    assert.equal(r.body.entry.id, id);
    assert.match(r.body.entry.foundAt, ISO);
  }
  assert.ok(Date.parse(first.body.entry.foundAt) <= Date.parse(second.body.entry.foundAt));
  assert.deepEqual((await read(a)).body, { journal: { found: [first.body.entry, second.body.entry], total: 7 } });
  assert.deepEqual(await idsOf(a.id), ["cafe", "compass-rose"]);
});

it("a replay changes nothing: the same entry, the original time, no new row", async () => {
  const a = await traveller();
  const first = await find(a, "fountain");
  const stored = await rowsOf(a.id);
  const again = await find(a, "fountain");
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, { entry: first.body.entry, created: false });
  assert.deepEqual(await rowsOf(a.id), stored);
  assert.deepEqual((await read(a)).body.journal.found, [first.body.entry]);
});

it("five first finds of one landmark at once write one row, and every answer carries its time", async () => {
  const a = await traveller();
  const answers = await Promise.all(Array.from({ length: 5 }, () => find(a, "casino")));
  assert.deepEqual(answers.map((r) => r.status), [200, 200, 200, 200, 200]);
  assert.equal(answers.filter((r) => r.body.created).length, 1);
  assert.equal(new Set(answers.map((r) => r.body.entry.foundAt)).size, 1);
  assert.deepEqual(await idsOf(a.id), ["casino"]);
});

it("another traveller's journal is untouched, and the same landmark is theirs to find separately", async () => {
  const a = await traveller();
  const b = await traveller();
  const mine = await find(a, "arcade");
  assert.deepEqual((await read(b)).body, EMPTY);
  assert.deepEqual(await rowsOf(b.id), []);
  const theirs = await find(b, "arcade");
  assert.equal(theirs.body.created, true);
  assert.deepEqual((await read(a)).body.journal.found, [mine.body.entry]);
  assert.deepEqual((await read(b)).body.journal.found, [theirs.body.entry]);
});

it("an unknown landmark is refused with 400 unknown_landmark and writes nothing", async () => {
  const a = await traveller();
  for (const body of [{ landmark: "harbour" }, { landmark: "Fountain" }, { landmark: "" }, { landmark: 7 }, { landmark: ["fountain"] }, {}]) {
    const r = await call("POST", "/me/journal", a, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.error, "unknown_landmark", JSON.stringify(body));
    assert.equal(typeof r.body.message, "string");
  }
  assert.deepEqual(await rowsOf(a.id), []);
  assert.deepEqual((await read(a)).body, EMPTY);
});

it("a body that is not one landmark is refused with 400 invalid_journal: a client cannot send a time, a list or a reward", async () => {
  const a = await traveller();
  const bodies = [
    { landmark: "fountain", foundAt: "2020-01-01T00:00:00.000Z" },
    { landmark: "fountain", reward: 100 },
    { landmarks: [...LANDMARK_IDS] },
    [...LANDMARK_IDS],
    "fountain",
    null,
  ];
  for (const body of bodies) {
    const r = await call("POST", "/me/journal", a, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.error, "invalid_journal", JSON.stringify(body));
  }
  assert.deepEqual(await rowsOf(a.id), []);
});

it("__proto__ and constructor are refused as a body key and as a landmark, and write nothing", async () => {
  const a = await traveller();
  const asKey = ['{"__proto__":{"landmark":"fountain"}}', '{"landmark":"fountain","__proto__":{"userId":"x"}}', '{"landmark":"fountain","constructor":{"name":"x"}}'];
  for (const json of asKey) {
    const body = JSON.parse(json);
    assert.equal(JSON.stringify(body), json, "the key reaches the server as sent");
    const r = await call("POST", "/me/journal", a, body);
    assert.equal(r.status, 400, json);
    assert.equal(r.body.error, "invalid_journal", json);
  }
  for (const landmark of ["__proto__", "constructor", "prototype"]) {
    const r = await find(a, landmark);
    assert.equal(r.status, 400, landmark);
    assert.equal(r.body.error, "unknown_landmark", landmark);
  }
  assert.deepEqual(await rowsOf(a.id), []);
  assert.deepEqual((await read(a)).body, EMPTY);
});

it("a userId in the body or the query is ignored: the entry is the session user's", async () => {
  const a = await traveller();
  const b = await traveller();
  const r = await call("POST", `/me/journal?userId=${b.id}`, a, { landmark: "merchant-house", userId: b.id });
  assert.equal(r.status, 200);
  assert.equal(r.body.created, true);
  assert.deepEqual(await idsOf(a.id), ["merchant-house"]);
  assert.deepEqual(await rowsOf(b.id), []);
  assert.deepEqual((await call("GET", `/me/journal?userId=${a.id}`, b)).body, EMPTY);
  assert.deepEqual((await call("GET", `/me/journal?userId=${b.id}`, a)).body.journal.found, [r.body.entry]);
});

it("signed out: reading is an empty journal, writing is 401 unauthorized and writes nothing", async () => {
  const a = await traveller();
  await find(a, "fountain");
  const expired = { token: await store.createSession(a.id, new Date(Date.now() - MS_PER_SECOND)), client: a.client };
  const before = await countAll();
  for (const who of [null, { token: "sess_no_such_session", client: a.client }, expired]) {
    const label = JSON.stringify(who?.token ?? null);
    const got = await read(who);
    assert.equal(got.status, 200, label);
    assert.deepEqual(got.body, EMPTY, label);
    const refused = await find(who, "cafe");
    assert.equal(refused.status, 401, label);
    assert.equal(refused.body.error, "unauthorized", label);
  }
  assert.equal(await countAll(), before);
  assert.deepEqual(await idsOf(a.id), ["fountain"]);
});

it("the write guard holds: a body that is not JSON is 415 and a cross-site cookie write is 403; neither writes", async () => {
  const a = await traveller();
  const asText = await call("POST", "/me/journal", a, { landmark: "fountain" }, { "content-type": "text/plain" });
  assert.equal(asText.status, 415);
  const cookie = `nervix_session=${a.token}`;
  const elsewhere = await call("POST", "/me/journal", { client: a.client }, { landmark: "fountain" }, { cookie, origin: "https://elsewhere.example" });
  assert.equal(elsewhere.status, 403);
  assert.equal(elsewhere.body.error, "cross_origin");
  assert.deepEqual(await rowsOf(a.id), []);
  const sameSite = await call("POST", "/me/journal", { client: a.client }, { landmark: "fountain" }, { cookie, origin: server.base });
  assert.equal(sameSite.status, 200);
  assert.deepEqual(await idsOf(a.id), ["fountain"]);
});

it("every landmark can be found; a full journal still answers a replay", async () => {
  const a = await traveller();
  for (const id of LANDMARK_IDS) assert.equal((await find(a, id)).body.created, true, id);
  const full = (await read(a)).body.journal;
  assert.deepEqual(full.found.map((e) => e.id), [...LANDMARK_IDS]);
  assert.equal(full.found.length, full.total);
  const again = await find(a, LANDMARK_IDS[0]);
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, { entry: full.found[0], created: false });
  assert.equal((await rowsOf(a.id)).length, JOURNAL_CAP);
});

it("a stored landmark the contract no longer lists never blocks a valid find: it is hidden and not counted", async () => {
  const a = await traveller();
  await insert(a.id, "retired-landmark");
  for (const id of LANDMARK_IDS) {
    const r = await find(a, id);
    assert.equal(r.status, 200, id);
    assert.equal(r.body.created, true, id);
  }
  const journal = (await read(a)).body.journal;
  assert.deepEqual(journal.found.map((e) => e.id), [...LANDMARK_IDS]);
  assert.equal(journal.total, JOURNAL_CAP);
  assert.equal((await rowsOf(a.id)).length, JOURNAL_CAP + 1);
});

it("a user deleted between the session lookup and the write gets 401 unauthorized, never a database error", async () => {
  const a = await traveller();
  // The real store and dispatcher, with the session answered as it was read just before the user row went away.
  const resolvedBeforeDeletion = Object.assign(Object.create(store), { getSession: async () => ({ id: a.id }) });
  const api = http.createServer(createRequestHandler(createJournalRoutes({ db: { store: resolvedBeforeDeletion } })));
  await new Promise((done) => api.listen(0, "127.0.0.1", done));
  await pool.query("DELETE FROM users WHERE id = $1", [a.id]);
  try {
    const res = await fetch(`http://127.0.0.1:${api.address().port}/me/journal`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${a.token}` },
      body: JSON.stringify({ landmark: "fountain" }),
    });
    const text = await res.text();
    assert.equal(res.status, 401);
    assert.deepEqual(JSON.parse(text), { error: "unauthorized", message: "sign in to keep a journal" });
    assert.doesNotMatch(text, /journal_entries|fkey|constraint|foreign key/i);
    assert.deepEqual(await rowsOf(a.id), []);
  } finally {
    api.closeAllConnections?.();
    await new Promise((done) => api.close(done));
  }
});

// ---------- the write budget ----------

it("writes are budgeted per client: 429 cap_reached past the burst, while another client is still served", async () => {
  const a = await traveller();
  const b = await traveller();
  const answers = [];
  for (let i = 0; i < JOURNAL_WRITE_RATE.burst + 10 && answers.at(-1)?.status !== 429; i += 1) answers.push(await find(a, "fountain"));
  assert.deepEqual(answers.slice(0, JOURNAL_WRITE_RATE.burst).map((r) => r.status), Array(JOURNAL_WRITE_RATE.burst).fill(200));
  const refused = answers.at(-1);
  assert.equal(refused.status, 429);
  assert.equal(refused.body.error, "cap_reached");
  assert.equal((await find(b, "fountain")).status, 200);
});

it("the budget is exact on a fixed clock: a refused write stores nothing, other clients are unaffected, and a token returns", async () => {
  const clock = createFakeClock(HOUR_MS);
  const routes = createJournalRoutes({ db: { store }, clock });
  const a = await traveller();
  const post = (landmark, address = "198.51.100.7") =>
    routes["POST /me/journal"]({ landmark }, { req: { socket: { remoteAddress: address }, headers: { authorization: `Bearer ${a.token}` } } });
  for (let i = 0; i < JOURNAL_WRITE_RATE.burst; i += 1) await post("fountain");
  await assert.rejects(post("cafe"), capReached);
  assert.deepEqual(await idsOf(a.id), ["fountain"]);
  assert.equal((await post("arcade", "198.51.100.8")).created, true);
  clock.advance(MS_PER_SECOND / JOURNAL_WRITE_RATE.perSecond);
  assert.equal((await post("cafe")).created, true);
  await assert.rejects(post("casino"), capReached);
  assert.deepEqual((await idsOf(a.id)).sort(), ["arcade", "cafe", "fountain"]);
});

it("refused requests spend the budget too: the limiter runs before the session lookup and before the body is validated", async () => {
  const routes = createJournalRoutes({ db: { store }, clock: createFakeClock(HOUR_MS) });
  const a = await traveller();
  const from = (headers) => ({ req: { socket: { remoteAddress: "198.51.100.9" }, headers } });
  const unauthorized = (error) => error instanceof AccessError && error.code === "unauthorized";
  const signedIn = from({ authorization: `Bearer ${a.token}` });
  for (let i = 0; i < JOURNAL_WRITE_RATE.burst; i += 1) {
    if (i % 2 === 0) await assert.rejects(routes["POST /me/journal"]({ landmark: "fountain" }, from({})), unauthorized);
    else await assert.rejects(routes["POST /me/journal"]({ landmark: "harbour" }, signedIn), { name: "unknown_landmark" });
  }
  await assert.rejects(routes["POST /me/journal"]({ landmark: "fountain" }, signedIn), capReached);
  assert.deepEqual(await rowsOf(a.id), []);
});

it("a remote client cannot pick its budget with X-Forwarded-For: the key is its socket address", async () => {
  // The shared key function is proved in public-demo.test.mjs (clientAddress); this is the journal's use of it.
  const routes = createJournalRoutes({ db: { store }, clock: createFakeClock(HOUR_MS) });
  const a = await traveller();
  const post = (socketAddress, forwardedFor) =>
    routes["POST /me/journal"]({ landmark: "fountain" }, { req: { socket: { remoteAddress: socketAddress }, headers: { authorization: `Bearer ${a.token}`, "x-forwarded-for": forwardedFor } } });
  for (let i = 0; i < JOURNAL_WRITE_RATE.burst; i += 1) await post("198.51.100.20", `203.0.113.${i}`);
  await assert.rejects(post("198.51.100.20", "203.0.113.250"), capReached);
  assert.equal((await post("198.51.100.21", "203.0.113.0")).created, false);
});
