/**
 * CLI for the E2E-only Deed fixture (seed/fixtures/deed-e2e.mjs).
 * The E2E prepare runs it after slice-fixtures.mjs on its throwaway database.
 *
 *   DATABASE_URL=postgres:///nervix_world_slice_e2e node seed/deed-e2e-fixtures.mjs
 */

import pg from "pg";
import { applyDeedE2eFixtures } from "./fixtures/deed-e2e.mjs";

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }
  const pool = new pg.Pool({ connectionString: url });
  applyDeedE2eFixtures(pool)
    .then(() => console.log("deed E2E fixture applied"))
    .catch((e) => {
      console.error("deed fixture error:", e.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
