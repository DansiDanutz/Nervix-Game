/**
 * CLI for the E2E-only Business Passport fixture (seed/fixtures/passport-e2e.mjs).
 * The E2E prepare runs it after slice-fixtures.mjs on its throwaway database.
 *
 *   DATABASE_URL=postgres:///nervix_world_slice_e2e node seed/passport-e2e-fixtures.mjs
 */

import pg from "pg";
import { applyPassportE2eFixtures } from "./fixtures/passport-e2e.mjs";

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }
  const pool = new pg.Pool({ connectionString: url });
  applyPassportE2eFixtures(pool)
    .then(() => console.log("passport E2E fixture applied"))
    .catch((e) => {
      console.error("passport fixture error:", e.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
