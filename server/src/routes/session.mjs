/**
 * Demo sessions and email-code sign-in.
 *
 * In every mode the three auth routes are rate limited per client and, for
 * verify, per email (valid emails only), and a code is burnt after
 * MAX_CODE_ATTEMPTS wrong tries (H1). A test run (NODE_ENV=test) gets wider
 * per-client budgets (TEST_AUTH_RATES): its E2E visitors share one client.
 *
 * Public demo mode (ctx.publicDemo, see ../public-demo.mjs) tightens every
 * route here: POST /session never writes and ignores the body's userId; signup
 * creates only fresh `usr_pub_` explorer accounts and never claims an existing
 * or reserved (.invalid) email; and login and verify serve only those
 * accounts. A request the proxy did not attribute to a client fails closed
 * (503 client_unattributed).
 *
 * A devCode run (no email provider, not the public demo) answers sign-in only
 * for this machine (H2): a request that came through a proxy (X-Forwarded-For
 * or Forwarded) or from a page whose Origin is not loopback is refused (403
 * devcode_local_only) before any code is issued.
 *
 * Outside the public demo, POST /session takes a body userId only in a test
 * run (ctx.testMode, NODE_ENV=test); otherwise it is refused (400
 * user_id_not_allowed) before any user row is written (M1, T3). Without a
 * body userId it answers a display-only demo id and writes nothing (L2).
 */

import { createHash, randomBytes } from "node:crypto";
import { verificationEmail } from "../email.mjs";
import { newCodeRecord, verifyCode, normalizeEmail, isValidEmail, hashCode, MAX_CODE_ATTEMPTS } from "../auth.mjs";
import { cookie } from "./http.mjs";
import { resolveUser } from "./guards.mjs";
import { validateDisplayName } from "../display-name.mjs";
import { AccessError } from "../entitlement.mjs";
import { clientKey, createClientLimiter, isLoopbackAddress } from "../client-limiter.mjs";
import { PUBLIC_USER_PREFIX, isPublicAccount, isReservedEmail } from "../public-demo.mjs";
import { notFromThisMachine } from "../local-only.mjs";

const SESSION_DAYS = 7;
const DAY_MS = 86400000;
const SESSION_MAX_AGE_S = 604800;
const USER_HASH_CHARS = 12;
const PUBLIC_USER_ID_BYTES = 8;
const GUEST_ID_BYTES = 6;
const UNIQUE_VIOLATION = "23505";
const PER_MINUTE = 1 / 60;

/** Sign-in budgets (every mode). Verify is also bounded per email, so a code cannot be brute-forced from many clients. */
export const AUTH_RATES = Object.freeze({
  signup: Object.freeze({ burst: 5, perSecond: PER_MINUTE }),
  login: Object.freeze({ burst: 5, perSecond: PER_MINUTE }),
  verify: Object.freeze({ burst: 10, perSecond: 2 * PER_MINUTE }),
  verifyPerEmail: Object.freeze({ burst: 5, perSecond: PER_MINUTE / 2 }),
});

/**
 * Test runs only (ctx.testMode, NODE_ENV=test): the E2E suite signs every
 * visitor up from one loopback client, so the per-client budgets are wider.
 * They stay bounded, and the per-email verify budget is the production one.
 */
export const TEST_AUTH_RATES = Object.freeze({
  signup: Object.freeze({ burst: 60, perSecond: 1 }),
  login: Object.freeze({ burst: 60, perSecond: 1 }),
  verify: Object.freeze({ burst: 120, perSecond: 2 }),
  verifyPerEmail: AUTH_RATES.verifyPerEmail,
});

/** The sign-in budgets for this run. */
export const authRatesFor = ({ testMode = false } = {}) => (testMode ? TEST_AUTH_RATES : AUTH_RATES);

/** A client tried to choose its own user id outside a test run; the dispatcher answers 400. */
export class UserIdNotAllowedError extends Error {
  constructor() {
    super("a session's user id is chosen by the server");
    this.name = "user_id_not_allowed";
  }
}

/** The name stored when none is given or the given one fails the policy (C9); never the email's local part. */
export const NEUTRAL_DISPLAY_NAME = "Traveler";

/** C9: every write path stores only a name that passes the display-name policy. */
const storableName = (raw) => {
  const verdict = validateDisplayName(raw);
  return verdict.ok ? verdict.name : NEUTRAL_DISPLAY_NAME;
};

const emailHash = (email) => createHash("sha256").update(email).digest("hex");
const FORWARDED_HTTPS = /(?:^|[;,\s])proto\s*=\s*"?https"?(?:[;,\s]|$)/i;

/** True when nervix_session must carry `; Secure`: public demo, production, direct TLS, or HTTPS proxy headers. */
export function useSecureCookie({ publicDemo = false, secureCookies = false } = {}, req) {
  if (publicDemo || secureCookies) return true;
  if (req?.socket?.encrypted) return true;
  const xfp = String(req?.headers?.["x-forwarded-proto"] ?? "").split(",")[0].trim().toLowerCase();
  if (xfp === "https") return true;
  return FORWARDED_HTTPS.test(String(req?.headers?.forwarded ?? ""));
}

/** Formats the Set-Cookie header for nervix_session (active session when `value` is non-empty, else logout clear). */
export function sessionCookieHeader(value, { maxAge = SESSION_MAX_AGE_S, secure = false } = {}) {
  const base = value
    ? `nervix_session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`
    : "nervix_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax";
  return secure ? `${base}; Secure` : base;
}

function createAuthLimits(rates, now) {
  const message = "too many sign-in attempts, retry shortly";
  return Object.freeze({
    signup: createClientLimiter(rates.signup, now, message),
    login: createClientLimiter(rates.login, now, message),
    verify: createClientLimiter(rates.verify, now, message),
    verifyEmail: createClientLimiter(rates.verifyPerEmail, now, message),
  });
}

/** Creates a fresh public explorer account, or reports why not. Never touches an existing row. */
async function createPublicAccount(store, email, displayName) {
  if (isReservedEmail(email)) return { error: "invalid_email" };
  if (await store.findUserByEmail(email)) return { error: "email_taken" };
  // Random, not derived from the email: an id that leaks reveals nothing about its address.
  const userId = `${PUBLIC_USER_PREFIX}${randomBytes(PUBLIC_USER_ID_BYTES).toString("hex")}`;
  try {
    await store.createUser({ id: userId, email, displayName, verified: false });
  } catch (error) {
    if (error?.code === UNIQUE_VIOLATION) return { error: "email_taken" };
    throw error;
  }
  const stored = await store.findUserByEmail(email);
  if (!stored || stored.id !== userId || !isPublicAccount(stored)) return { error: "email_taken" };
  return { userId };
}

export function createSessionRoutes(ctx) {
  const { db, publicDemo = false, testMode = false } = ctx;
  const limits = createAuthLimits(authRatesFor({ testMode }), ctx.clock?.now ?? Date.now);

  /**
   * The client key for an auth limit. In the public demo a loopback key means
   * the proxy could not attribute the request to a client (no X-Forwarded-For
   * from tailscaled); sign-in then fails closed instead of every visitor
   * sharing one budget.
   */
  const devCodeRun = !publicDemo && !db.email?.available;

  const authKey = (params) => {
    if (devCodeRun && notFromThisMachine(params?.req)) {
      throw new AccessError("sign-in codes are shown only to this machine; configure an email provider to sign in remotely", "devcode_local_only");
    }
    const key = clientKey(params);
    if (publicDemo && isLoopbackAddress(key)) throw new AccessError("sign-in is unavailable: client address unknown", "client_unattributed");
    return key;
  };

  /** Stores a new code for `email`; returns it only when no email provider is configured. */
  async function issueCode(email) {
    const record = newCodeRecord(email);
    await db.store.createCode(record);
    const sent = db.email.available ? await db.email.send({ to: email, ...verificationEmail(record.code) }) : false;
    return { devCode: sent ? null : record.code, emailed: sent };
  }

  return {
    "POST /session": async (body, params) => {
      if (publicDemo) {
        // Public demo: the cookie's user, else a display-only guest. No row is written and the body cannot pick an id.
        const user = await resolveUser(ctx, params);
        if (user) return { userId: user.id, displayName: user.displayName, role: "player", demo: true };
        return { userId: `guest_${randomBytes(GUEST_ID_BYTES).toString("hex")}`, displayName: storableName(body.displayName), role: "player", demo: true };
      }
      if (body.userId !== undefined && !testMode) throw new UserIdNotAllowedError();
      const displayName = storableName(body.displayName);
      // An anonymous session is display-only and writes no row (L2): its id is
      // never bound to a cookie, so a stored row would only grow the users table.
      if (body.userId === undefined) return { userId: `demo_${randomBytes(GUEST_ID_BYTES).toString("hex")}`, displayName, role: "player", demo: true };
      // Test runs only: the named user row must exist for the routes it is used with.
      await db.store?.ensureUser(body.userId, displayName);
      return { userId: body.userId, displayName, role: "player", demo: true };
    },

    "POST /auth/signup": async (body, params) => {
      limits.signup(authKey(params));
      if (!db.store) return { error: "identity_requires_database" };
      const email = normalizeEmail(body.email);
      if (!isValidEmail(email)) return { error: "invalid_email" };
      const displayName = storableName(body.displayName);
      let userId = `usr_${emailHash(email).slice(0, USER_HASH_CHARS)}`;
      if (publicDemo) {
        const created = await createPublicAccount(db.store, email, displayName);
        if (created.error) return { error: created.error };
        userId = created.userId;
      } else {
        await db.store.createUser({ id: userId, email, displayName, verified: false });
      }
      // The code is returned only when no email provider is configured.
      return { userId, email, displayName, verified: false, ...(await issueCode(email)) };
    },

    "POST /auth/login": async (body, params) => {
      limits.login(authKey(params));
      if (!db.store) return { error: "identity_requires_database" };
      const email = normalizeEmail(body.email);
      const user = await db.store.findUserByEmail(email);
      // Public demo: a seeded, fixture, merchant or admin account looks exactly like a missing one.
      if (!user || (publicDemo && !isPublicAccount(user))) return { error: "no_such_user" };
      return { userId: user.id, email, ...(await issueCode(email)) };
    },

    "POST /auth/verify": async (body, params) => {
      const email = normalizeEmail(body.email);
      limits.verify(authKey(params));
      // Only a valid, length-capped email becomes a per-email limiter key.
      if (!isValidEmail(email)) return { error: "invalid_email" };
      limits.verifyEmail(email);
      if (!db.store) return { error: "identity_requires_database" };
      if (publicDemo && !isPublicAccount(await db.store.findUserByEmail(email))) return { error: "no_such_user" };
      const record = await db.store.latestCode(email);
      const code = String(body.code ?? "");
      const check = verifyCode({ record, code });
      // Counted in the code's row, so restarts share one budget.
      if (check.reason === "mismatch") await db.store.recordFailedCode(record.id, MAX_CODE_ATTEMPTS);
      if (!check.ok) return { error: check.reason };
      // The check above read the row before any parallel guess counted; the
      // consume re-checks budget, use and hash atomically (R2), so a correct
      // guess that lost the race to the last allowed miss fails here.
      const consumed = await db.store.consumeCode(record.id, { codeHash: hashCode(code), maxAttempts: MAX_CODE_ATTEMPTS });
      if (!consumed) {
        const attempts = await db.store.recordFailedCode(record.id, MAX_CODE_ATTEMPTS);
        return { error: attempts >= MAX_CODE_ATTEMPTS ? "too_many_attempts" : "already_used" };
      }
      const user = await db.store.findUserByEmail(email);
      if (!user) return { error: "no_such_user" };
      await db.store.markVerified(user.id);
      const sid = await db.store.createSession(user.id, new Date(Date.now() + SESSION_DAYS * DAY_MS).toISOString());
      const secure = useSecureCookie(ctx, params.req);
      params.res.setHeader("set-cookie", sessionCookieHeader(sid, { maxAge: SESSION_MAX_AGE_S, secure }));
      return { userId: user.id, displayName: user.displayName, role: user.role, verified: true, demo: true };
    },

    "POST /auth/logout": async (_b, params) => {
      const token = cookie(params.req, "nervix_session");
      if (token) await db.store?.deleteSession(token);
      const secure = useSecureCookie(ctx, params.req);
      params.res.setHeader("set-cookie", sessionCookieHeader("", { secure }));
      return { ok: true };
    },
  };
}
