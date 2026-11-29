/**
 * Migration 025 (M4): applied after 026 on an existing database (the
 * out-of-order note in db/migrations/README.md), it backfills stage, slug and
 * the street plots from shared/contracts/house-plots.json; it is re-runnable;
 * merchants.status is derived; stage and published never disagree.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

import { pgAvailable, throwawayDbName, databaseUrl, dropThrowawayDb, migrationFiles, MIGRATIONS_DIR, PG_HOST } from "./helpers/db.mjs";

const available = pgAvailable();
const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);
const M025 = "025_merchant_onboarding.sql";
const contract = JSON.parse(readFileSync(new URL("../../shared/contracts/house-plots.json", import.meta.url), "utf8"));

const apply = (name, file) => execFileSync("psql", ["-h", PG_HOST, "-d", name, "-v", "ON_ERROR_STOP=1", "-q", "-f", join(MIGRATIONS_DIR, file)], { stdio: "pipe" });

let name;
let pool;
const sql = async (text, values) => (await pool.query(text, values)).rows;

test.before(async () => {
  if (!available) return;
  name = throwawayDbName("nervix_world_m4mig");
  execFileSync("createdb", ["-h", PG_HOST, name]);
  // An existing database: everything but 025, then rows, then 025 (it runs last there).
  for (const file of migrationFiles().filter((f) => f !== M025)) apply(name, file);
  pool = new pg.Pool({ connectionString: databaseUrl(name) });
  await sql(`INSERT INTO users (id, email, display_name) VALUES ('u1', 'u1@x.invalid', 'U1'), ('u2', 'u2@x.invalid', 'U2'), ('u3', 'u3@x.invalid', 'U3')`);
  await sql(`INSERT INTO merchants (id, owner_id, business_type, name, verified_at, suspended) VALUES
    ('m1', 'u1', 'merchant', 'Copper Kettle!', now(), false),
    ('m2', 'u2', 'merchant', 'Copper  Kettle', NULL, false),
    ('m3', 'u3', 'merchant', 'Z', now(), true)`);
  await sql(`INSERT INTO plots (id, district, template) VALUES ('p-a', 'merchant-quarter', 'merchant_house'), ('p-b', 'merchant-quarter', 'merchant_house'), ('p-c', 'merchant-quarter', 'merchant_house')`);
  await sql(`INSERT INTO properties (id, owner_id, merchant_id, plot_id, slot_id, district, template, address, published) VALUES
    ('prop1', 'u1', 'm1', 'p-a', 'p-a', 'merchant-quarter', 'merchant_house', 'a', true),
    ('prop2', 'u2', 'm2', 'p-b', 'p-b', 'merchant-quarter', 'merchant_house', 'b', false),
    ('prop3', 'u3', 'm3', 'p-c', 'p-c', 'merchant-quarter', 'merchant_house', 'c', false)`);
  apply(name, M025);
});

test.after(async () => {
  await pool?.end();
  if (name) dropThrowawayDb(name);
});

it("backfills the stage from published and the slug from the merchant name, unique", async () => {
  const rows = await sql("SELECT id, stage, published, slug, published_at IS NOT NULL AS stamped FROM properties ORDER BY id");
  assert.deepEqual(rows.map((r) => [r.id, r.stage, r.published, r.slug, r.stamped]), [
    ["prop1", "open", true, "copper-kettle", true],
    ["prop2", "construction", false, "copper-kettle-2", false],
    ["prop3", "construction", false, "shop-z", false],
  ]);
});

it("is re-runnable: a second apply changes nothing", async () => {
  const before = await sql("SELECT id, stage, slug FROM properties ORDER BY id");
  apply(name, M025);
  assert.deepEqual(await sql("SELECT id, stage, slug FROM properties ORDER BY id"), before);
});

it("street plots are exactly the contract's plots; the salon plot is not one", async () => {
  const street = (await sql("SELECT id FROM plots WHERE street ORDER BY id")).map((r) => r.id);
  assert.deepEqual(street, contract.plots.map((p) => p.id).sort());
  for (const salon of contract.salon_plots) assert.equal(street.includes(salon), false, salon);
  const migration = readFileSync(join(MIGRATIONS_DIR, M025), "utf8");
  for (const { id } of contract.plots) assert.ok(migration.includes(`'${id}'`), id);
});

it("merchants.status is derived from suspension and verification and cannot be written", async () => {
  const rows = await sql("SELECT id, status FROM merchants ORDER BY id");
  assert.deepEqual(rows.map((r) => [r.id, r.status]), [["m1", "verified"], ["m2", "pending"], ["m3", "suspended"]]);
  await sql("UPDATE merchants SET verified_at = now() WHERE id = 'm2'");
  assert.equal((await sql("SELECT status FROM merchants WHERE id = 'm2'"))[0].status, "verified");
  await sql("UPDATE merchants SET verified_at = NULL WHERE id = 'm2'");
  await assert.rejects(sql("UPDATE merchants SET status = 'verified' WHERE id = 'm2'"), /DEFAULT|generated/i);
});

it("stage and published never disagree, whichever one a writer sets", async () => {
  await sql("UPDATE properties SET published = false WHERE id = 'prop1'");
  assert.deepEqual((await sql("SELECT stage, published FROM properties WHERE id = 'prop1'"))[0], { stage: "closed", published: false });
  await sql("UPDATE properties SET stage = 'open' WHERE id = 'prop1'");
  assert.deepEqual((await sql("SELECT stage, published FROM properties WHERE id = 'prop1'"))[0], { stage: "open", published: true });
  await sql("UPDATE properties SET published = true WHERE id = 'prop2'");
  const opened = (await sql("SELECT stage, published_at FROM properties WHERE id = 'prop2'"))[0];
  assert.equal(opened.stage, "open");
  assert.ok(opened.published_at);
  await assert.rejects(sql("UPDATE properties SET stage = 'closed', published = true WHERE id = 'prop3'"), /properties_stage_published/);
  await assert.rejects(sql("UPDATE properties SET slug = 'Bad Slug' WHERE id = 'prop3'"), /properties_slug_check/);
  await assert.rejects(sql("UPDATE properties SET slug = 'copper-kettle' WHERE id = 'prop3'"), /properties_slug_key/);
});

it("plot_holds: one per plot, one per user, the merchant must be the holder's", async () => {
  await sql("INSERT INTO plot_holds (plot_id, user_id, merchant_id, property_id, expires_at) VALUES ('slot-14', 'u2', 'm2', 'prop2', now() + interval '1 hour')");
  await assert.rejects(sql("INSERT INTO plot_holds (plot_id, user_id, merchant_id, property_id, expires_at) VALUES ('slot-15', 'u2', 'm2', 'prop2', now())"), /plot_holds_one_per_user/);
  await assert.rejects(sql("INSERT INTO plot_holds (plot_id, user_id, merchant_id, property_id, expires_at) VALUES ('slot-14', 'u3', 'm3', 'prop3', now())"), /plot_holds_pkey/);
  await assert.rejects(sql("INSERT INTO plot_holds (plot_id, user_id, merchant_id, property_id, expires_at) VALUES ('slot-16', 'u3', 'm1', 'prop3', now())"), /foreign key/);
});

it("new merchants record how they were created; unknown origins are refused", async () => {
  await sql("INSERT INTO users (id, email, display_name) VALUES ('u4', 'u4@x.invalid', 'U4')");
  await sql("INSERT INTO merchants (id, owner_id, business_type, name) VALUES ('m4', 'u4', 'merchant', 'Four')");
  assert.equal((await sql("SELECT created_via FROM merchants WHERE id = 'm4'"))[0].created_via, "provision");
  assert.equal((await sql("SELECT created_via FROM merchants WHERE id = 'm1'"))[0].created_via, "legacy");
  await assert.rejects(sql("UPDATE merchants SET created_via = 'client' WHERE id = 'm4'"), /merchants_created_via_check/);
});
