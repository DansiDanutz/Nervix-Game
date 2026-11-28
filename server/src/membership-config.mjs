/**
 * Membership plans and the business numbers around them (M3, plan section 2).
 *
 * This module is the price authority: checkout copies a plan's price from
 * here into the order, and the client never sends one. Every number is
 * configuration, not a constant: MEMBERSHIP_DEFAULTS holds the plan of
 * record's defaults, and each can be overridden by an environment variable,
 * validated once at startup (index.mjs calls loadMembershipConfig through
 * createContext, and an invalid value stops the server). Error messages name
 * the variable, never its value.
 */

export class MembershipConfigError extends Error {
  constructor(problems) {
    super(`invalid membership config: ${problems.join("; ")}`);
    this.name = "MembershipConfigError";
  }
}

/** Plan-of-record defaults (decisions for Dan; see docs/architecture/world-platform.md section 11). */
export const MEMBERSHIP_DEFAULTS = Object.freeze({
  prices: Object.freeze({ creator: 299, merchant: 799, both: 999 }), // USDC minor units (cents)
  currency: "USDC",
  network: "polygon",
  periodDays: 30,
  trialDays: 30, // the first month is free, once per user per entitlement kind
  graceDays: 14, // read-only grace after a membership ends
  checkoutTtlMinutes: 60, // a pending order older than this is expired by the next checkout; the checkout handle expires with it
  publicDemoDays: 7, // length of a public demo membership (NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1)
});

const PLAN_SHAPES = Object.freeze([
  Object.freeze({ id: "creator", name: "Creator", grants: Object.freeze(["creator_membership"]) }),
  Object.freeze({ id: "merchant", name: "Merchant", grants: Object.freeze(["merchant_membership"]) }),
  Object.freeze({ id: "both", name: "Both", grants: Object.freeze(["creator_membership", "merchant_membership"]) }),
]);

/** The only settlement assets the NervixPay adapter supports today. */
export const SUPPORTED_CURRENCIES = Object.freeze(["USDC"]);
export const SUPPORTED_NETWORKS = Object.freeze(["polygon"]);

const PRICE_BOUNDS = Object.freeze({ min: 1, max: 100_000 });
const BOUNDS = Object.freeze({
  periodDays: Object.freeze({ min: 1, max: 366 }),
  trialDays: Object.freeze({ min: 0, max: 90 }),
  graceDays: Object.freeze({ min: 0, max: 60 }),
  checkoutTtlMinutes: Object.freeze({ min: 5, max: 1440 }),
  publicDemoDays: Object.freeze({ min: 1, max: 30 }),
});
const ENV = Object.freeze({
  periodDays: "NERVIX_MEMBERSHIP_PERIOD_DAYS",
  trialDays: "NERVIX_MEMBERSHIP_TRIAL_DAYS",
  graceDays: "NERVIX_MEMBERSHIP_GRACE_DAYS",
  checkoutTtlMinutes: "NERVIX_MEMBERSHIP_CHECKOUT_TTL_MINUTES",
  publicDemoDays: "NERVIX_PUBLIC_DEMO_MEMBERSHIP_DAYS",
  currency: "NERVIX_MEMBERSHIP_CURRENCY",
  network: "NERVIX_MEMBERSHIP_NETWORK",
});
const priceEnv = (planId) => `NERVIX_MEMBERSHIP_PRICE_${planId.toUpperCase()}_MINOR`;

export const PUBLIC_DEMO_MEMBERSHIPS_FLAG = "NERVIX_PUBLIC_DEMO_MEMBERSHIPS";

const isSet = (value) => String(value ?? "").trim() !== "";
const INTEGER = /^\d+$/;

/** An integer env override within bounds, else the default; problems are collected, not thrown. */
function readInteger(env, name, fallback, { min, max }, problems) {
  if (!isSet(env[name])) return fallback;
  const raw = String(env[name]).trim();
  const value = INTEGER.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    problems.push(`${name} must be an integer from ${min} to ${max}`);
    return fallback;
  }
  return value;
}

function readChoice(env, name, fallback, allowed, problems) {
  if (!isSet(env[name])) return fallback;
  const value = String(env[name]).trim();
  if (!allowed.includes(value)) {
    problems.push(`${name} must be one of ${allowed.join(", ")}`);
    return fallback;
  }
  return value;
}

/** The validated, frozen membership config for `env`; throws MembershipConfigError listing every problem. */
export function loadMembershipConfig(env = process.env) {
  const e = env ?? {};
  const d = MEMBERSHIP_DEFAULTS;
  const problems = [];
  const numbers = Object.fromEntries(Object.entries(BOUNDS).map(([key, bounds]) => [key, readInteger(e, ENV[key], d[key], bounds, problems)]));
  const currency = readChoice(e, ENV.currency, d.currency, SUPPORTED_CURRENCIES, problems);
  const network = readChoice(e, ENV.network, d.network, SUPPORTED_NETWORKS, problems);
  const prices = Object.fromEntries(PLAN_SHAPES.map(({ id }) => [id, readInteger(e, priceEnv(id), d.prices[id], PRICE_BOUNDS, problems)]));
  if (prices.both > prices.creator + prices.merchant) problems.push(`${priceEnv("both")} must not exceed Creator plus Merchant`);
  if (problems.length > 0) throw new MembershipConfigError(problems);

  const plans = PLAN_SHAPES.map((shape) => Object.freeze({
    ...shape, priceMinor: prices[shape.id], currency, network, periodDays: numbers.periodDays, trialDays: numbers.trialDays,
  }));
  return Object.freeze({
    plans: Object.freeze(plans),
    free: Object.freeze({ id: "free", name: "Free", priceMinor: 0, grants: Object.freeze([]) }),
    currency,
    network,
    periodDays: numbers.periodDays,
    trialDays: numbers.trialDays,
    graceDays: numbers.graceDays,
    checkoutTtlMinutes: numbers.checkoutTtlMinutes,
    publicDemo: Object.freeze({ days: numbers.publicDemoDays }),
  });
}

/** The paid plan with this id, or null (Free has no plan row and cannot be bought). */
export function planById(config, id) {
  if (typeof id !== "string") return null;
  return config.plans.find((plan) => plan.id === id) ?? null;
}

/** GET /memberships/plans: Free plus the paid plans, prices from the server. */
export function publicPlans(config) {
  const free = { id: "free", name: "Free", priceMinor: 0, currency: config.currency, network: config.network, periodDays: config.periodDays, trialDays: 0, grants: [] };
  return [free, ...config.plans.map((p) => ({
    id: p.id, name: p.name, priceMinor: p.priceMinor, currency: p.currency, network: p.network,
    periodDays: p.periodDays, trialDays: p.trialDays, grants: [...p.grants],
  }))];
}

/** Public demo memberships need this exact opt-in (default off). */
export const publicDemoMembershipsEnabled = (env = process.env) => String(env?.[PUBLIC_DEMO_MEMBERSHIPS_FLAG] ?? "").trim() === "1";
