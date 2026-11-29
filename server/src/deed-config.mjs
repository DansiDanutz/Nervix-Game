/**
 * Deed flow business numbers (M4, plan sections 2.2 and 5): how long a plot
 * hold lasts and how often one client may take or release holds. Every number
 * is configuration: DEED_DEFAULTS holds the plan-of-record defaults, each can
 * be overridden by an environment variable, validated once at startup
 * (index.mjs) so an invalid value stops the server. Error messages name the
 * variable, never its value.
 */

export class DeedConfigError extends Error {
  constructor(problems) {
    super(`invalid deed config: ${problems.join("; ")}`);
    this.name = "DeedConfigError";
  }
}

/** Plan-of-record defaults (business decisions for Dan; docs/evidence/m4/README.md lists them). */
export const DEED_DEFAULTS = Object.freeze({
  holdTtlMinutes: 2880, // a plot hold lasts 48 h; publishing makes the plot permanent
  holdBurst: 3, // hold or release calls one client may make at once...
  holdIntervalSeconds: 200, // ...then one per this many seconds (3 per 10 minutes)
});

const MINUTE_MS = 60_000;
const SPEC = Object.freeze({
  holdTtlMinutes: Object.freeze({ env: "NERVIX_PLOT_HOLD_TTL_MINUTES", min: 1, max: 10_080 }),
  holdBurst: Object.freeze({ env: "NERVIX_PLOT_HOLD_BURST", min: 1, max: 100 }),
  holdIntervalSeconds: Object.freeze({ env: "NERVIX_PLOT_HOLD_INTERVAL_SECONDS", min: 1, max: 3600 }),
});
const INTEGER = /^\d+$/;

function readInteger(env, key, problems) {
  const { env: name, min, max } = SPEC[key];
  const raw = String(env[name] ?? "").trim();
  if (raw === "") return DEED_DEFAULTS[key];
  const value = INTEGER.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    problems.push(`${name} must be an integer from ${min} to ${max}`);
    return DEED_DEFAULTS[key];
  }
  return value;
}

/** The validated, frozen deed config for `env`; throws DeedConfigError listing every problem. */
export function loadDeedConfig(env = process.env) {
  const problems = [];
  const values = Object.fromEntries(Object.keys(SPEC).map((key) => [key, readInteger(env ?? {}, key, problems)]));
  if (problems.length > 0) throw new DeedConfigError(problems);
  return Object.freeze({
    ...values,
    holdTtlMs: values.holdTtlMinutes * MINUTE_MS,
    holdRate: Object.freeze({ burst: values.holdBurst, perSecond: 1 / values.holdIntervalSeconds }),
  });
}
