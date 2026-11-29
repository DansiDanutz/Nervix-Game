// Fixtures domain of the E2E prepare: the server's slice seeder (users,
// merchants, builders, offerings, sessions live in server/seed/fixtures/*).
import { join } from "node:path";
import { databaseUrl } from "./database.mjs";

const seedCommand = (script) => (db, serverDir, env = process.env) => Object.freeze([
  process.execPath,
  Object.freeze([join(serverDir, "seed", script)]),
  Object.freeze({ ...env, DATABASE_URL: databaseUrl(db) }),
]);

export const fixtureCommand = seedCommand("slice-fixtures.mjs");

/** The E2E-only Business Passport fixture (an unverified merchant member), after the slice fixtures. */
export const passportFixtureCommand = seedCommand("passport-e2e-fixtures.mjs");

/** The E2E-only Deed fixture (a houseless merchant member with a ready passport), after the slice fixtures. */
export const deedFixtureCommand = seedCommand("deed-e2e-fixtures.mjs");
