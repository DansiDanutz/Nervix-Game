/**
 * Client-supplied integers bound for an int4 column, over HTTP on a throwaway
 * database with the slice fixtures. Every write route that takes one refuses a
 * value Postgres cannot store (above 2,147,483,647), and anything that is not
 * a plain non-negative integer, before it reaches the database: a clean
 * refusal, never a 500, and nothing written. The largest int4 is accepted.
 *
 * The /builders routes answer a refused listing with 200 and `{ error }` (the
 * envelope test/snapshots/route-responses.json pins); every other route
 * answers 400.
 */
import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";

import { applySliceFixtures, SESSIONS, SUBSCRIBERS } from "../seed/slice-fixtures.mjs";
import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";
import { pickTestPort } from "./helpers/ports.mjs";
import { startServer } from "./helpers/server.mjs";

const PORT_SLOT = 25;
const MAX_INT4 = 2147483647;
const BAD_REQUEST = 400;
const OK = 200;
/** JSON text of each refused value; sent raw so 1e400 arrives as Infinity. */
const REFUSED = Object.freeze(["2147483648", "1e15", "1e400", "-1", "1.5", '"500"', "null", "true", "[5]"]);
const SEEDED_PRICE = 750;

const available = pgAvailable();
let db;
let pool;
let server;

/** Sends `json` (already JSON text) as the owner of the test house. */
async function send(method, path, json) {
  const headers = { "content-type": "application/json", authorization: `Bearer ${SESSIONS.test}` };
  const res = await fetch(`${server.base}${path}`, { method, headers, body: json });
  return { status: res.status, body: await res.json() };
}

/** A body as JSON text with `field` set to the raw JSON `value`. */
const bodyWith = (rest, field, value) => JSON.stringify({ ...rest, [field]: "@" }).replace('"@"', String(value));
const scalar = async (sql, args = []) => Object.values((await pool.query(sql, args)).rows[0])[0];
const countOf = (table) => scalar(`SELECT count(*)::int FROM ${table}`);

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_int4" });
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

const seededPrice = () => scalar("SELECT price_minor FROM builder_offerings WHERE id = 'off_test_1'");
const agentConfig = async () => JSON.stringify((await pool.query("SELECT * FROM agent_configs WHERE property_id = 'prop_test'")).rows);

/**
 * Each write route taking a client integer: [label, method, path, body without
 * the field, field, refusal status, refusal error, what must not change].
 */
const ROUTES = Object.freeze([
  ["house listing add", "POST", "/houses/prop_test/listings", { name: "Range" }, "priceMinor", BAD_REQUEST, "invalid_price", () => countOf("builder_offerings")],
  ["house listing edit", "PATCH", "/houses/prop_test/listings/off_test_1", {}, "priceMinor", BAD_REQUEST, "invalid_price", seededPrice],
  ["builder offering add", "POST", "/builders/bld_test/offerings", { name: "Range" }, "priceMinor", OK, "invalid_price", () => countOf("builder_offerings")],
  ["builder offering edit", "PATCH", "/builders/bld_test/offerings/off_test_1", {}, "priceMinor", OK, "invalid_price", seededPrice],
  ["merchant product", "POST", "/merchants/mer_test/products", { sku: "range-m", name: "Range" }, "unitAmountMinor", BAD_REQUEST, "MerchantError", () => countOf("products")],
  ["business product", "POST", "/businesses/prop_test/products", { sku: "range-b", name: "Range" }, "unitAmountMinor", BAD_REQUEST, "MerchantError", () => countOf("products")],
  ["agent request cap", "PATCH", "/merchants/mer_test/agent", { name: "Range", propertyId: "prop_test" }, "monthlyRequestCap", BAD_REQUEST, "MerchantError", agentConfig],
]);

/** A missing cap means "no cap", so null is a valid value for that one field. */
const refusedFor = (field) => (field === "monthlyRequestCap" ? REFUSED.filter((v) => v !== "null") : REFUSED);

for (const [label, method, path, rest, field, status, error, unchanged] of ROUTES) {
  it(`${label}: ${field} outside int4, or not a plain integer, is refused and nothing is written`, async () => {
    const before = await unchanged();
    for (const value of refusedFor(field)) {
      const res = await send(method, path, bodyWith(rest, field, value));
      assert.equal(res.status, status, `${field}=${value}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.error, error, `${field}=${value}`);
      assert.deepEqual(await unchanged(), before, `${field}=${value} wrote something`);
    }
  });
}

it("the largest int4 is accepted as a listing price, a product price and a request cap", async () => {
  const add = await send("POST", "/houses/prop_test/listings", bodyWith({ name: "Max listing" }, "priceMinor", MAX_INT4));
  assert.equal(add.status, OK, JSON.stringify(add.body));
  assert.equal(await scalar("SELECT price_minor FROM builder_offerings WHERE id = $1", [add.body.offering.id]), MAX_INT4);

  const edit = await send("PATCH", `/builders/bld_test/offerings/${add.body.offering.id}`, bodyWith({}, "priceMinor", MAX_INT4));
  assert.equal(edit.status, OK, JSON.stringify(edit.body));
  assert.equal(await scalar("SELECT price_minor FROM builder_offerings WHERE id = $1", [add.body.offering.id]), MAX_INT4);

  const product = await send("POST", "/merchants/mer_test/products", bodyWith({ sku: "max-price", name: "Max product" }, "unitAmountMinor", MAX_INT4));
  assert.equal(product.status, OK, JSON.stringify(product.body));
  assert.equal(await scalar("SELECT unit_amount_minor FROM products WHERE sku = 'max-price'"), MAX_INT4);

  const cap = await send("PATCH", "/merchants/mer_test/agent", bodyWith({ name: "Max cap", propertyId: "prop_test" }, "monthlyRequestCap", MAX_INT4));
  assert.equal(cap.status, OK, JSON.stringify(cap.body));
  assert.equal(await scalar("SELECT monthly_request_cap FROM agent_configs WHERE property_id = 'prop_test'"), MAX_INT4);
});

it("an order whose total would pass int4 is refused with 400 and no order is written", async () => {
  const order = (quantity) => send("POST", "/orders", JSON.stringify({ merchantId: "mer_test", items: [{ sku: "max-price", quantity }] }));
  const before = await countOf("orders");

  const over = await order(2);
  assert.equal(over.status, BAD_REQUEST, JSON.stringify(over.body));
  assert.equal(over.body.error, "TransitionError");
  assert.equal(await countOf("orders"), before, "the refused order was written");

  const fits = await order(1);
  assert.equal(fits.status, OK, JSON.stringify(fits.body));
  assert.equal(fits.body.order.totalMinor, MAX_INT4);
  assert.equal(await countOf("orders"), before + 1);
});
