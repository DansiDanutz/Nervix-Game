/** Closed pilot: only the operator can bind a World user to a verified NervixPay merchant. */
import { publicDemoEnabled } from "./public-demo.mjs";

export const FOUNDING_MERCHANTS_ENV = "NERVIX_WORLD_FOUNDING_MERCHANTS";
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function foundingMerchants(env = process.env) {
  const owners = new Map();
  if (publicDemoEnabled(env) || !env[FOUNDING_MERCHANTS_ENV]?.trim()) return owners;
  const ids = new Set();
  try {
    const rows = JSON.parse(env[FOUNDING_MERCHANTS_ENV]);
    if (!Array.isArray(rows) || rows.length > 5) throw Error();
    for (const pair of rows) {
      if (!Array.isArray(pair) || pair.length !== 2) throw Error();
      const [ownerId, payId] = pair;
      if (typeof ownerId !== "string" || typeof payId !== "string" || !ID.test(ownerId) || !ID.test(payId)
        || payId.startsWith("demo_") || owners.has(ownerId) || ids.has(payId)) throw Error();
      owners.set(ownerId, payId);
      ids.add(payId);
    }
    return owners;
  } catch {
    // Never echo private IDs from configuration errors.
    throw new Error(`${FOUNDING_MERCHANTS_ENV} must contain up to five unique [World user ID, live NervixPay merchant ID] pairs`);
  }
}

// Context owns the config; no browser field can enable it.
export const pilotFor = (ctx) => ctx.publicDemo ? new Map() : ctx.foundingMerchants ?? new Map();

export function pilotProof(pilot, ownerId, payId) {
  if (pilot.get(ownerId) === payId && pilot.has(ownerId)) return { ok: true, detail: { adapter: "founding_merchant" } };
  if ([...pilot.values()].includes(payId)) return { ok: false, detail: { adapter: "founding_merchant", reason: "not_found" } };
  return null;
}
