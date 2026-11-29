/**
 * The E2E-only deed fixture (M4) is a real merchant member with no house yet:
 * build access from a membership row, an unverified merchant whose Business
 * passport waits in the admin queue (ready), and one listing as the offer.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

import { applySliceFixtures } from "../seed/slice-fixtures.mjs";
import { DEED_E2E } from "../seed/fixtures/deed-e2e.mjs";
import { PostgresStore } from "../src/store.mjs";
import { resolveLevel, LEVELS } from "../src/entitlement.mjs";
import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";

const CLI = fileURLToPath(new URL("../seed/deed-e2e-fixtures.mjs", import.meta.url));
const it = (name, fn) => test(name, { skip: pgAvailable() ? false : "Postgres not reachable at PGHOST" }, fn);

it("the deed E2E fixture applies idempotently: a houseless member, an unverified merchant and a ready passport", async () => {
  const db = createThrowawayDb({ prefix: "nervix_world_deedfix" });
  const pool = new pg.Pool({ connectionString: db.url });
  const store = new PostgresStore(db.url);
  try {
    await applySliceFixtures(pool);
    for (let run = 0; run < 2; run++) execFileSync(process.execPath, [CLI], { env: { ...process.env, DATABASE_URL: db.url }, stdio: "pipe" });
    const user = { ...(await store.getSession(DEED_E2E.session)), memberships: await store.listMembershipRows(DEED_E2E.user) };
    assert.equal(resolveLevel({ user }), LEVELS.BUILD);
    const merchant = await store.getMerchant(DEED_E2E.merchant);
    assert.deepEqual([merchant.ownerId, merchant.verified, merchant.suspended], [DEED_E2E.user, false, false]);
    const houses = await pool.query("SELECT id FROM properties WHERE owner_id = $1", [DEED_E2E.user]);
    assert.equal(houses.rowCount, 0, "the wizard creates the house when the member holds a plot");
    const passport = (await pool.query("SELECT status, offer_listing_id FROM business_passports WHERE merchant_id = $1", [DEED_E2E.merchant])).rows[0];
    assert.deepEqual(passport, { status: "ready", offer_listing_id: DEED_E2E.listing.id });
    const free = await pool.query("SELECT 1 FROM plots WHERE id = $1 AND street AND id NOT IN (SELECT plot_id FROM properties WHERE plot_id IS NOT NULL)", [DEED_E2E.plot]);
    assert.equal(free.rowCount, 1, "the plot the E2E holds is a free street plot");
    const journey = await pool.query("SELECT 1 FROM plots WHERE id = $1 AND street AND id NOT IN (SELECT plot_id FROM properties WHERE plot_id IS NOT NULL) AND id NOT IN (SELECT slot_id FROM properties)", [DEED_E2E.journeyPlot]);
    assert.equal(journey.rowCount, 1, "the starting-journey E2E's plot is a free street plot too");
    const moved = (await pool.query("SELECT plot_id, owner_id FROM properties WHERE id = $1", [DEED_E2E.journeyPlotHouse])).rows[0];
    assert.deepEqual(moved, { plot_id: null, owner_id: "usr_unverified" }, "the hidden house stays, off the street");

    // A previous run's leftovers (its closed shop on the plot, a hold, a cooldown) are cleared on the next apply (retry-safe).
    await pool.query(`INSERT INTO properties (id, owner_id, merchant_id, plot_id, slot_id, district, template, address, published, stage, slug, published_at)
      VALUES ('prop_deed_old', $1, $2, $3, $3, 'merchant-quarter', 'merchant_house', 'x', false, 'closed', 'deed-lamp-shop', now())`,
      [DEED_E2E.user, DEED_E2E.merchant, DEED_E2E.plot]);
    await pool.query("INSERT INTO house_profiles (property_id, welcome, decor, display) VALUES ('prop_deed_old', 'old', '{}', '{}')");
    await pool.query("INSERT INTO plot_hold_cooldowns (plot_id, user_id, until) VALUES ($1, $2, now() + interval '1 day')", [DEED_E2E.plot, DEED_E2E.user]);
    execFileSync(process.execPath, [CLI], { env: { ...process.env, DATABASE_URL: db.url }, stdio: "pipe" });
    for (const table of ["properties WHERE owner_id = $1", "plot_hold_cooldowns WHERE user_id = $1", "plot_holds WHERE user_id = $1"]) {
      assert.equal((await pool.query(`SELECT 1 FROM ${table}`, [DEED_E2E.user])).rowCount, 0, table);
    }
  } finally {
    await store.close();
    await pool.end();
    db.drop();
  }
});
