/**
 * Public demo seed: a populated city with NO sign-in material. Idempotent.
 *
 * It first removes retired fixture rows (fixtures/retired.mjs), then applies
 * the slice districts, plots, fixture users (without the admin),
 * avatars, merchants, houses, directory houses, builders, offerings and the
 * walker characters, but never a session. It then removes what must not exist
 * on a public demo database: every sess_fixture* session (the ids are in this
 * public repository), every admin role, and unused sign-in codes for reserved
 * (.invalid) fixture addresses.
 *
 * It refuses unless DATABASE_URL names a database containing "demo".
 *
 *   DATABASE_URL='postgres:///nervix_world_demo?host=%2Ftmp' node seed/public-demo.mjs
 */

import pg from "pg";
import { applyUserRows, USERS } from "./fixtures/users.mjs";
import { applyDistricts, applyPlots, applyMerchants, applyProperties } from "./fixtures/merchants.mjs";
import { applyBuilders } from "./fixtures/builders.mjs";
import { applyOfferings } from "./fixtures/offerings.mjs";
import { applyDirectoryHouses } from "./fixtures/directory.mjs";
import { applyAvatars } from "./fixtures/avatars.mjs";
import { applyWalkerCharacters } from "./fixtures/walkers.mjs";
import { removeRetiredFixtures } from "./fixtures/retired.mjs";
import { databaseName, DEMO_DB_MARKER, FIXTURE_SESSION_PREFIX } from "../src/public-demo.mjs";

/** Seeded users: every fixture user except the admin. They are never public accounts (no usr_pub_ prefix). */
export const PUBLIC_DEMO_USERS = Object.freeze(USERS.filter(([, , role]) => role !== "admin"));

const applySeedUsers = (q) => applyUserRows(q, PUBLIC_DEMO_USERS);

/** Avatars only for the users this seed creates (avatars.mjs also lists the fixture admin). */
const applySeedAvatars = (q) => applyAvatars(q, new Set(PUBLIC_DEMO_USERS.map(([id]) => id)));

async function removeSignInMaterial(q) {
  await q("DELETE FROM sessions WHERE starts_with(id, $1)", [FIXTURE_SESSION_PREFIX]);
  await q("UPDATE users SET role = 'player' WHERE role = 'admin'");
  await q("DELETE FROM verification_codes WHERE email LIKE '%.invalid' AND consumed_at IS NULL");
}

const STEPS = Object.freeze([
  removeRetiredFixtures, applyDistricts, applyPlots, applySeedUsers, applySeedAvatars, applyMerchants, applyProperties,
  applyDirectoryHouses, applyBuilders, applyOfferings, applyWalkerCharacters, removeSignInMaterial,
]);

/** Throws unless `url` names a demo database. */
export function assertDemoDatabase(url) {
  const name = databaseName(url);
  if (!name || !name.toLowerCase().includes(DEMO_DB_MARKER)) {
    throw new Error(`public demo seed refused: DATABASE_URL must name a database containing "${DEMO_DB_MARKER}"`);
  }
  return name;
}

/** Applies the public demo seed through `pool.query`, in one transaction. */
export async function applyPublicDemoSeed(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const q = (sql, args) => client.query(sql, args);
    for (const step of STEPS) await step(q);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  const name = assertDemoDatabase(url);
  const pool = new pg.Pool({ connectionString: url });
  try {
    await applyPublicDemoSeed(pool);
    console.log(`public demo seed applied to ${name}: no sessions, no admin`);
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(`public demo seed error: ${e.message}`);
    process.exitCode = 1;
  });
}
