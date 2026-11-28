/**
 * The E2E-only passport fixture is a real pending merchant member: build
 * access from a membership row (not the test subscriber list), an unverified
 * merchant, an unpublished house and one listing that qualifies as the offer.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

import { applySliceFixtures } from "../seed/slice-fixtures.mjs";
import { PASSPORT_E2E } from "../seed/fixtures/passport-e2e.mjs";
import { PostgresStore } from "../src/store.mjs";
import { resolveLevel, LEVELS } from "../src/entitlement.mjs";
import { offerQualifies } from "../src/passport-checks.mjs";
import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";

const CLI = fileURLToPath(new URL("../seed/passport-e2e-fixtures.mjs", import.meta.url));
const it = (name, fn) => test(name, { skip: pgAvailable() ? false : "Postgres not reachable at PGHOST" }, fn);

it("the passport E2E fixture applies idempotently and starts as an unverified merchant member with a draft house", async () => {
  const db = createThrowawayDb({ prefix: "nervix_world_ppfix" });
  const pool = new pg.Pool({ connectionString: db.url });
  const store = new PostgresStore(db.url);
  try {
    await applySliceFixtures(pool);
    for (let run = 0; run < 2; run++) execFileSync(process.execPath, [CLI], { env: { ...process.env, DATABASE_URL: db.url }, stdio: "pipe" });
    const user = { ...(await store.getSession(PASSPORT_E2E.session)), memberships: await store.listMembershipRows(PASSPORT_E2E.user) };
    assert.equal(resolveLevel({ user }), LEVELS.BUILD, "build access from the membership row");
    assert.equal(user.memberships.length, 1);
    const merchant = await store.getMerchant(PASSPORT_E2E.merchant);
    assert.deepEqual([merchant.ownerId, merchant.verified, merchant.suspended], [PASSPORT_E2E.user, false, false]);
    const house = (await pool.query("SELECT published, merchant_id FROM properties WHERE id = $1", [PASSPORT_E2E.property])).rows[0];
    assert.deepEqual(house, { published: false, merchant_id: PASSPORT_E2E.merchant });
    assert.equal(offerQualifies(await store.getMerchantOffer(PASSPORT_E2E.merchant, PASSPORT_E2E.listing.id)).ok, true);
  } finally {
    await store.close();
    await pool.end();
    db.drop();
  }
});
