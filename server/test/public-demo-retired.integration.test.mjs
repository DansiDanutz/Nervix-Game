/**
 * Retired demo fixtures: a demo database seeded before the DanGG -> OpenPlayers
 * rename still holds the *_dangg rows (prop_dangg on slot-11). The public demo
 * seed must remove them before applying the current fixtures.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

import { RETIRED_FIXTURE_IDS } from "../seed/fixtures/retired.mjs";
import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";

const SEED = fileURLToPath(new URL("../seed/public-demo.mjs", import.meta.url));
const BASE_ENV = Object.freeze({ PATH: process.env.PATH, USER: process.env.USER, HOME: process.env.HOME });
const available = pgAvailable();
const it = (name, fn) => test(name, { skip: !available && "no local Postgres" }, fn);

/** The rows the seed wrote before the rename, plus rows that hang off them. */
const LEGACY_ROWS = Object.freeze([
  ["INSERT INTO districts (id, name, slot_count) VALUES ('merchant-quarter', 'Merchant Quarter', 8) ON CONFLICT (id) DO NOTHING"],
  ["INSERT INTO plots (id, district, template, sort_order) VALUES ('slot-11', 'merchant-quarter', 'merchant_house', 900) ON CONFLICT (id) DO NOTHING"],
  [`INSERT INTO users (id, email, display_name, role, email_verified, profile_completed)
    VALUES ('usr_dangg', 'usr_dangg@fixture.nervix.invalid', 'DanGG', 'player', true, true)`],
  ["INSERT INTO avatars (user_id, config, updated_at) VALUES ('usr_dangg', '{\"preset\":\"burgundy\"}', now())"],
  ["INSERT INTO sessions (id, user_id, expires_at) VALUES ('sess_fixture_dangg', 'usr_dangg', now() + interval '7 days')"],
  ["INSERT INTO merchants (id, owner_id, business_type, name, verified_at, suspended) VALUES ('mer_dangg', 'usr_dangg', 'merchant', 'DanGG', now(), false)"],
  [`INSERT INTO properties (id, owner_id, merchant_id, plot_id, slot_id, district, template, address, published, published_by)
    VALUES ('prop_dangg', 'usr_dangg', 'mer_dangg', 'slot-11', 'slot-11', 'merchant-quarter', 'merchant_house', 'slot-11', true, 'usr_dangg')`],
  ["INSERT INTO house_profiles (property_id, welcome, updated_by) VALUES ('prop_dangg', 'Welcome to DanGG', 'usr_dangg')"],
  ["INSERT INTO builders (id, owner_id, name, app_url, merchant_id) VALUES ('bld_dangg', 'usr_dangg', 'DanGG', 'https://dangg.example/', 'mer_dangg')"],
  [`INSERT INTO builder_offerings (id, builder_id, name, description, price_minor, currency, category) VALUES
    ('off_dangg_1', 'bld_dangg', 'DanGG Table Seat', 'Sample seating.', 1750, 'EUR', 'seat'),
    ('off_dangg_2', 'bld_dangg', 'DanGG Starter Bundle', 'Sample bundle.', 3999, 'EUR', 'bundle')`],
  ["INSERT INTO audit_events (actor_id, action) VALUES ('usr_dangg', 'legacy.fixture')"],
  [`INSERT INTO users (id, email, display_name, role, email_verified, profile_completed)
    VALUES ('usr_demo_atlas', 'usr_demo_atlas@fixture.nervix.invalid', 'Atlas Map Room (demo)', 'player', true, true)`],
  ["INSERT INTO plots (id, district, template, sort_order) VALUES ('slot-18', 'merchant-quarter', 'merchant_house', 900) ON CONFLICT (id) DO NOTHING"],
  ["INSERT INTO merchants (id, owner_id, business_type, name, verified_at, suspended) VALUES ('mer_demo_atlas', 'usr_demo_atlas', 'merchant', 'Atlas Map Room (demo)', now(), false)"],
  [`INSERT INTO properties (id, owner_id, merchant_id, plot_id, slot_id, district, template, address, published)
    VALUES ('prop_demo_atlas', 'usr_demo_atlas', 'mer_demo_atlas', 'slot-18', 'slot-18', 'merchant-quarter', 'merchant_house', 'slot-18', true)`],
  [`INSERT INTO users (id, email, display_name, role, email_verified, profile_completed)
    VALUES ('usr_demo_juniper', 'usr_demo_juniper@fixture.nervix.invalid', 'Juniper Florist (demo)', 'player', true, true)`],
  ["INSERT INTO plots (id, district, template, sort_order) VALUES ('slot-17', 'merchant-quarter', 'merchant_house', 900) ON CONFLICT (id) DO NOTHING"],
  ["INSERT INTO merchants (id, owner_id, business_type, name, verified_at, suspended) VALUES ('mer_demo_juniper', 'usr_demo_juniper', 'merchant', 'Juniper Florist (demo)', now(), false)"],
  [`INSERT INTO properties (id, owner_id, merchant_id, plot_id, slot_id, district, template, address, published)
    VALUES ('prop_demo_juniper', 'usr_demo_juniper', 'mer_demo_juniper', 'slot-17', 'slot-17', 'merchant-quarter', 'merchant_house', 'slot-17', true)`],
]);

let db;
let pool;
const sql = async (text, values) => (await pool.query(text, values)).rows;
const ids = async (table, column, values) => (await sql(`SELECT ${column} AS id FROM ${table} WHERE ${column} = ANY($1) ORDER BY 1`, [values])).map((r) => r.id);
const runSeed = () => spawnSync(process.execPath, [SEED], { env: { ...BASE_ENV, DATABASE_URL: db.url }, encoding: "utf8", timeout: 30000 });

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_demo_retired" });
  pool = new pg.Pool({ connectionString: db.url });
  for (const [text] of LEGACY_ROWS) await pool.query(text);
});

test.after(async () => {
  await pool?.end();
  db?.drop();
});

it("the retired ids are a frozen list of the DanGG fixtures and the two replaced demo shops", () => {
  assert.ok(Object.isFrozen(RETIRED_FIXTURE_IDS));
  assert.deepEqual(RETIRED_FIXTURE_IDS.users, ["usr_dangg", "usr_demo_atlas", "usr_demo_juniper"]);
  assert.deepEqual(RETIRED_FIXTURE_IDS.merchants, ["mer_dangg", "mer_demo_atlas", "mer_demo_juniper"]);
  assert.deepEqual(RETIRED_FIXTURE_IDS.properties, ["prop_dangg", "prop_demo_atlas", "prop_demo_juniper"]);
  assert.deepEqual(RETIRED_FIXTURE_IDS.builders, ["bld_dangg"]);
  assert.deepEqual(RETIRED_FIXTURE_IDS.offerings, ["off_dangg_1", "off_dangg_2"]);
  assert.deepEqual(RETIRED_FIXTURE_IDS.sessions, ["sess_fixture_dangg"]);
});

it("the public demo seed drops the retired DanGG rows and applies the OpenPlayers fixtures, idempotently", async () => {
  assert.deepEqual(await ids("properties", "id", ["prop_dangg"]), ["prop_dangg"], "precondition: legacy house on slot-11");

  for (let run = 0; run < 2; run += 1) {
    const out = runSeed();
    assert.doesNotMatch(out.stderr, /duplicate key/);
    assert.equal(out.status, 0, out.stderr);
  }

  const R = RETIRED_FIXTURE_IDS;
  assert.deepEqual(await ids("users", "id", R.users), []);
  assert.deepEqual(await ids("avatars", "user_id", R.users), []);
  assert.deepEqual(await ids("sessions", "id", R.sessions), []);
  assert.deepEqual(await ids("merchants", "id", R.merchants), []);
  assert.deepEqual(await ids("properties", "id", R.properties), []);
  assert.deepEqual(await ids("house_profiles", "property_id", R.properties), []);
  assert.deepEqual(await ids("builders", "id", R.builders), []);
  assert.deepEqual(await ids("builder_offerings", "id", R.offerings), []);
  assert.deepEqual(await sql("SELECT id FROM merchants WHERE name = 'DanGG'"), []);

  assert.deepEqual(await sql("SELECT id, slot_id FROM properties WHERE slot_id = 'slot-11'"), [{ id: "prop_openplayers", slot_id: "slot-11" }]);
  assert.deepEqual(await sql("SELECT id, slot_id FROM properties WHERE slot_id = 'slot-18'"), [{ id: "prop_opengames", slot_id: "slot-18" }]);
  assert.deepEqual(await sql("SELECT id, slot_id FROM properties WHERE slot_id = 'slot-17'"), [{ id: "prop_fakereal", slot_id: "slot-17" }]);
  assert.deepEqual(await sql("SELECT app_url FROM builders WHERE merchant_id = 'mer_fakereal'"), [{ app_url: "https://www.fake-real.live/" }]);
  assert.deepEqual(await ids("users", "id", ["usr_openplayers"]), ["usr_openplayers"]);
  assert.deepEqual(await ids("merchants", "id", ["mer_openplayers"]), ["mer_openplayers"]);
  assert.deepEqual(await ids("builders", "id", ["bld_openplayers"]), ["bld_openplayers"]);
  assert.deepEqual(await ids("builder_offerings", "id", ["off_openplayers_1", "off_openplayers_2"]), ["off_openplayers_1", "off_openplayers_2"]);
});
