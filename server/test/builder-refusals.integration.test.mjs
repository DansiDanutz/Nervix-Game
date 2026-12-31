/**
 * The /builders write routes over HTTP on a throwaway database with the slice
 * fixtures: a refused catalogue or listing input answers 400 with the refusal
 * code as `error` (never 200 with an `{ error }` body) and writes nothing.
 */
import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";

import { applySliceFixtures, SESSIONS, SUBSCRIBERS } from "../seed/slice-fixtures.mjs";
import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";
import { pickTestPort } from "./helpers/ports.mjs";
import { startServer } from "./helpers/server.mjs";

const PORT_SLOT = 31;
const BAD_REQUEST = 400;
const UNSAFE_URL = "javascript:alert(1)";

const available = pgAvailable();
let db;
let pool;
let server;

async function call(method, path, key, body) {
  const headers = { "content-type": "application/json" };
  if (key) headers.authorization = `Bearer ${SESSIONS[key]}`;
  const res = await fetch(`${server.base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
}

const rows = async (text) => (await pool.query(text)).rows;
const builders = () => rows("SELECT * FROM builders ORDER BY id");
const offerings = () => rows("SELECT * FROM builder_offerings ORDER BY id");

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_bref" });
  pool = new pg.Pool({ connectionString: db.url });
  await applySliceFixtures(pool);
  server = await startServer({ port: await pickTestPort(PORT_SLOT), env: { DATABASE_URL: db.url, NERVIX_WORLD_TEST_SUBSCRIBER: SUBSCRIBERS.join(",") } });
});

test.after(async () => {
  server?.stop();
  await pool?.end();
  db?.drop();
});

const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);

function assertRefused(res, code, label) {
  assert.equal(res.status, BAD_REQUEST, `${label}: ${JSON.stringify(res.body)}`);
  assert.equal(res.body.error, code, label);
  assert.equal(res.body.builder, undefined, label);
  assert.equal(res.body.offering, undefined, label);
}

it("POST /builders with an unsafe app url answers 400 unsafe_app_url and creates no catalogue", async () => {
  const before = await builders();
  const res = await call("POST", "/builders", "openplayers", { name: "Bad Studio", appUrl: UNSAFE_URL });
  assertRefused(res, "unsafe_app_url", "POST /builders");
  const checkout = await call("POST", "/builders", "openplayers", { name: "Bad Studio", appUrl: "https://nervixpay.live/l/abc" });
  assertRefused(checkout, "unsafe_app_url", "a house's app is never a NervixPay address");
  assert.deepEqual(await builders(), before);
});

const NEW_OFFERING_REFUSALS = Object.freeze([
  [{ name: "Bad url", priceMinor: 1, appUrl: UNSAFE_URL }, "unsafe_app_url"],
  [{ name: "", priceMinor: 1 }, "name_required"],
  [{ name: "Bad category", priceMinor: 1, category: "weapon" }, "invalid_category"],
  [{ name: "Bad price", priceMinor: -5 }, "invalid_price"],
]);

it("POST /builders/:id/offerings answers each refused listing with 400 and its code, adding nothing", async () => {
  const before = await offerings();
  for (const [body, code] of NEW_OFFERING_REFUSALS) {
    const res = await call("POST", "/builders/bld_test/offerings", "test", body);
    assertRefused(res, code, JSON.stringify(body));
  }
  assert.deepEqual(await offerings(), before);
});

const PATCH_REFUSALS = Object.freeze([
  [{ appUrl: UNSAFE_URL }, "unsafe_app_url"],
  [{ slot: 32 }, "invalid_slot"],
  [{ priceMinor: -1 }, "invalid_price"],
]);

it("PATCH /builders/:id/offerings/:offeringId answers each refused edit with 400 and its code, changing nothing", async () => {
  const before = await offerings();
  for (const [body, code] of PATCH_REFUSALS) {
    const res = await call("PATCH", "/builders/bld_test/offerings/off_test_1", "test", body);
    assertRefused(res, code, JSON.stringify(body));
  }
  assert.deepEqual(await offerings(), before);
});

it("a valid listing on the same routes still answers 200", async () => {
  const add = await call("POST", "/builders/bld_test/offerings", "test", { name: "Fine seat", priceMinor: 100, currency: "EUR" });
  assert.equal(add.status, 200, JSON.stringify(add.body));
  assert.equal(add.body.offering.name, "Fine seat");
  const edit = await call("PATCH", `/builders/bld_test/offerings/${add.body.offering.id}`, "test", { priceMinor: 120 });
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  assert.equal(edit.body.offering.id, add.body.offering.id);
  const [stored] = (await pool.query("SELECT price_minor FROM builder_offerings WHERE id = $1", [add.body.offering.id])).rows;
  assert.equal(stored.price_minor, 120);
});
