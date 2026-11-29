/**
 * Business Passport re-check (plan 7A): re-runs the three checks for every
 * approved passport not checked within NERVIX_PASSPORT_RECHECK_HOURS (default
 * 24) and revokes any whose NervixPay account, website proof or offer fails.
 *
 *   DATABASE_URL=... node scripts/passport-recheck.mjs
 *
 * Meant for the nightly job; no scheduler is installed by this repository.
 * Prints one line per passport (merchant id and new status), never tokens.
 */

import { createContext } from "../src/routes/context.mjs";
import { passportDepsOf } from "../src/routes/passport-context.mjs";
import { recheckDuePassports } from "../src/passport-checks.mjs";

const ctx = createContext();
if (!ctx.db.store) {
  console.error("passport-recheck needs DATABASE_URL");
  process.exit(1);
}
if (ctx.publicDemo) {
  console.error("passport-recheck does not run in public demo mode");
  process.exit(1);
}
try {
  const outcomes = await recheckDuePassports(passportDepsOf(ctx));
  for (const o of outcomes) console.log(`${o.merchantId} ${o.status ?? `error:${o.error}`}`);
  console.log(`re-checked ${outcomes.length} passport(s)`);
} finally {
  await ctx.db.store.close();
}
