/**
 * Public demo mode (NERVIX_WORLD_PUBLIC_DEMO=1): the server is reachable from
 * the internet, so it runs on a separate demo database with no payments, no
 * paid providers and no fixture identities. See DEPLOY.md.
 *
 * Account rule (1c): a public-demo account is one whose id starts with
 * PUBLIC_USER_PREFIX. Only POST /auth/signup in public demo mode creates such
 * ids (server-derived from the email hash, never client-chosen), always with
 * role 'player'. Login codes, devCodes and sessions are issued only to those
 * accounts, so no seeded, fixture, merchant or admin account can be taken over.
 */

import { liveModeDecision } from "./payments-config.mjs";

export const PUBLIC_DEMO_FLAG = "NERVIX_WORLD_PUBLIC_DEMO";
export const PUBLIC_USER_PREFIX = "usr_pub_";
export const FIXTURE_SESSION_PREFIX = "sess_fixture";
export const DEMO_DB_MARKER = "demo";
export const PUBLIC_DEMO_HOST = "127.0.0.1";
/** Presence bounds for the public demo: open sockets per client address, and how long a socket may stay unjoined. */
export const PUBLIC_DEMO_PRESENCE = Object.freeze({ maxPerAddress: 8, joinDeadlineMs: 10_000 });

const ON_VALUES = Object.freeze(["1", "true", "on"]);
/** Variables that must be unset (or empty): paid providers, live payments (incl. the payment endpoint) and the test subscriber override. */
export const FORBIDDEN_ENV = Object.freeze([
  "NERVIX_WORLD_TEST_SUBSCRIBER",
  "NERVIX_WORLD_FOUNDING_MERCHANTS",
  "NERVIXPAY_AGENT_TOKEN",
  "NERVIXPAY_WEBHOOK_SECRET",
  "NERVIXPAY_BASE_URL",
  "AGENT_MODEL_KEY",
  "SPEECH_KEY",
  "RESEND_API_KEY",
]);

const isSet = (value) => String(value ?? "").trim() !== "";

export function publicDemoEnabled(env = process.env) {
  return ON_VALUES.includes(String(env?.[PUBLIC_DEMO_FLAG] ?? "").trim().toLowerCase());
}

/** The database name of a postgres URL (`postgres:///name?host=...`), or null. */
export function databaseName(url) {
  if (!isSet(url)) return null;
  try {
    const name = decodeURIComponent(new URL(url).pathname.replace(/^\/+/, ""));
    return name || null;
  } catch {
    return null;
  }
}

/** Every reason this environment may not run the public demo (empty when it may). Never includes values. */
export function publicDemoRefusals(env = {}) {
  const e = env ?? {};
  const reasons = [];
  if (e.NODE_ENV === "test") reasons.push("NODE_ENV=test is not allowed");
  if (liveModeDecision(e).live || String(e.NERVIXPAY_MODE ?? "").trim().toLowerCase() === "live") reasons.push("payments would be live (NERVIXPAY_MODE=live)");
  for (const name of FORBIDDEN_ENV) if (isSet(e[name])) reasons.push(`${name} must not be set`);
  const name = databaseName(e.DATABASE_URL);
  if (!isSet(e.DATABASE_URL)) reasons.push("DATABASE_URL is required");
  else if (!name || !name.toLowerCase().includes(DEMO_DB_MARKER)) reasons.push(`DATABASE_URL must name a database containing "${DEMO_DB_MARKER}"`);
  return Object.freeze(reasons);
}

/** Throws when public demo mode is on and the environment is unsafe; returns whether the mode is on. */
export function assertPublicDemoEnv(env = process.env) {
  if (!publicDemoEnabled(env)) return false;
  const reasons = publicDemoRefusals(env);
  if (reasons.length > 0) throw new Error(`public demo refused to start: ${reasons.join("; ")}`);
  return true;
}

export const isPublicAccountId = (id) => typeof id === "string" && id.startsWith(PUBLIC_USER_PREFIX);

/** May this user row receive a sign-in code or session in public demo mode? */
export const isPublicAccount = (user) => Boolean(user) && isPublicAccountId(user.id) && (user.role ?? "player") === "player";

export const isFixtureSessionId = (token) => typeof token === "string" && token.startsWith(FIXTURE_SESSION_PREFIX);

/** Fixture and seed addresses use the reserved .invalid TLD; public signup never accepts it. */
export const isReservedEmail = (email) => /\.invalid$/i.test(String(email ?? "").trim());
