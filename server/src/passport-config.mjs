/**
 * Business Passport configuration (M14-lite, plan section 7A).
 *
 * PASSPORT_DEFAULTS are the plan's proposed defaults for decisions Dan has not
 * made yet (section 11): how strict verification is, how often a passport is
 * re-checked, and whether approval is manual. Each can be overridden by an
 * environment variable, validated once at startup (index.mjs); an invalid
 * value stops the server and names the variable, never its value.
 *
 * The SSRF limits (FETCH_LIMITS) are security bounds from the threat model
 * (T21), not business choices, so they have no environment override.
 */

export class PassportConfigError extends Error {
  constructor(problems) {
    super(`invalid passport config: ${problems.join("; ")}`);
    this.name = "PassportConfigError";
  }
}

export const PASSPORT_DEFAULTS = Object.freeze({
  recheckHours: 24, // an approved passport is re-checked at least this often (the nightly job)
  autoApprove: false, // admin approval is manual; true lets a passport that turns ready approve itself
  offerNeedsDescription: true, // the offer must have a description until approved photos exist (M7)
  allowResubmit: true, // a rejected passport returns to the queue when the owner's own check passes
  resubmitCooldownHours: 24, // ...at once if a part input changed since the rejection, else only after this long
  checkIntervalSeconds: 60, // after a burst, one owner-triggered check per merchant per interval
  checkBurst: 3,
  nervixpayLookup: "off", // "live" uses the NervixPay merchant lookup; needs live payments configured too
});

/** T21 bounds for the homepage fetch and DNS lookups. */
export const FETCH_LIMITS = Object.freeze({
  fetchTimeoutMs: 5000, // whole probe, every redirect hop included
  dnsTimeoutMs: 3000,
  bodyCapBytes: 256 * 1024,
  maxRedirects: 3, // same-origin only, each hop re-resolved and re-checked
});

const ENV = Object.freeze({
  recheckHours: "NERVIX_PASSPORT_RECHECK_HOURS",
  autoApprove: "NERVIX_PASSPORT_AUTO_APPROVE",
  offerNeedsDescription: "NERVIX_PASSPORT_OFFER_NEEDS_DESCRIPTION",
  allowResubmit: "NERVIX_PASSPORT_ALLOW_RESUBMIT",
  checkIntervalSeconds: "NERVIX_PASSPORT_CHECK_INTERVAL_SECONDS",
  resubmitCooldownHours: "NERVIX_PASSPORT_RESUBMIT_COOLDOWN_HOURS",
  nervixpayLookup: "NERVIX_PASSPORT_NERVIXPAY_LOOKUP",
});
const BOUNDS = Object.freeze({
  recheckHours: Object.freeze({ min: 1, max: 720 }),
  checkIntervalSeconds: Object.freeze({ min: 10, max: 3600 }),
  resubmitCooldownHours: Object.freeze({ min: 1, max: 720 }),
});
const FLAGS = Object.freeze(["autoApprove", "offerNeedsDescription", "allowResubmit"]);
const LOOKUPS = Object.freeze(["off", "live"]);

const isSet = (value) => String(value ?? "").trim() !== "";
const INTEGER = /^\d+$/;

function readInteger(env, key, problems) {
  const name = ENV[key];
  if (!isSet(env[name])) return PASSPORT_DEFAULTS[key];
  const raw = String(env[name]).trim();
  const value = INTEGER.test(raw) ? Number(raw) : NaN;
  const { min, max } = BOUNDS[key];
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    problems.push(`${name} must be an integer from ${min} to ${max}`);
    return PASSPORT_DEFAULTS[key];
  }
  return value;
}

function readFlag(env, key, problems) {
  const name = ENV[key];
  if (!isSet(env[name])) return PASSPORT_DEFAULTS[key];
  const raw = String(env[name]).trim();
  if (raw !== "0" && raw !== "1") {
    problems.push(`${name} must be 0 or 1`);
    return PASSPORT_DEFAULTS[key];
  }
  return raw === "1";
}

function readLookup(env, problems) {
  const name = ENV.nervixpayLookup;
  if (!isSet(env[name])) return PASSPORT_DEFAULTS.nervixpayLookup;
  const raw = String(env[name]).trim().toLowerCase();
  if (!LOOKUPS.includes(raw)) {
    problems.push(`${name} must be one of ${LOOKUPS.join(", ")}`);
    return PASSPORT_DEFAULTS.nervixpayLookup;
  }
  return raw;
}

/** The validated, frozen passport config for `env`; throws PassportConfigError listing every problem. */
export function loadPassportConfig(env = process.env) {
  const e = env ?? {};
  const problems = [];
  const integers = Object.fromEntries(Object.keys(BOUNDS).map((key) => [key, readInteger(e, key, problems)]));
  const flags = Object.fromEntries(FLAGS.map((key) => [key, readFlag(e, key, problems)]));
  const nervixpayLookup = readLookup(e, problems);
  if (problems.length > 0) throw new PassportConfigError(problems);
  return Object.freeze({
    ...integers,
    ...flags,
    nervixpayLookup,
    checkBurst: PASSPORT_DEFAULTS.checkBurst,
    limits: FETCH_LIMITS,
  });
}
