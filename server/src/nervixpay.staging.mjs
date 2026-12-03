/** One read-only, scoped NervixPay account for an isolated World staging run. */
import { databaseName, publicDemoEnabled } from "./public-demo.mjs";

export const STAGING_READ_ENV = Object.freeze({
  flag: "NERVIX_WORLD_STAGING_MERCHANT_READ",
  owner: "NERVIX_WORLD_STAGING_OWNER_ID",
  merchant: "NERVIX_WORLD_STAGING_MERCHANT_ID",
  key: "NERVIX_WORLD_STAGING_MERCHANT_READ_KEY",
  origin: "NERVIX_WORLD_STAGING_NERVIXPAY_ORIGIN",
});
const OFFICIAL_ORIGIN = "https://nervixpay.live";
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const KEY = /^[A-Za-z0-9._~+\/=-]{16,512}$/;
const STAGING_DB = /^nervix_world_staging(?:_[a-z0-9_]+)?$/;
const LOOKUP_TIMEOUT_MS = 5000;
const result = (ok, reason) => Object.freeze({
  ok,
  detail: Object.freeze({ adapter: "staging_merchant_read", ...(reason ? { reason } : {}) }),
});

function readOrigin(raw) {
  if (!raw || raw === OFFICIAL_ORIGIN) return OFFICIAL_ORIGIN;
  // A local NervixPay instance may be used for a fully isolated test. No other remote
  // host, URL credentials, DNS alias, redirects, or user-supplied path can get the key.
  if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(raw)) throw Error("invalid staging NervixPay origin");
  const url = new URL(raw);
  if (!url.port) throw Error("staging NervixPay origin needs an explicit port");
  return url.origin;
}

/** Validate at startup; never include a credential, user ID, or provider body in a refusal. */
export function createStagingMerchantRead(env = process.env, { fetch = globalThis.fetch } = {}) {
  const values = Object.fromEntries(Object.entries(STAGING_READ_ENV).map(([field, name]) => [field, env[name]?.trim() ?? ""]));
  if (Object.values(values).every((v) => v === "")) return null;
  if (values.flag !== "1" || publicDemoEnabled(env) || !STAGING_DB.test(databaseName(env.DATABASE_URL) ?? "")
    || String(env.NERVIXPAY_MODE ?? "").trim().toLowerCase() === "live"
    || env.NERVIXPAY_AGENT_TOKEN?.trim() || env.NERVIXPAY_WEBHOOK_SECRET?.trim()) {
    throw Error("staging merchant read requires an isolated World staging database with live payments off");
  }
  if (!ID.test(values.owner) || !ID.test(values.merchant) || values.merchant.startsWith("demo_") || !KEY.test(values.key)) {
    throw Error("staging merchant read requires a World owner, a NervixPay merchant ID, and a test credential");
  }
  let origin;
  try {
    origin = readOrigin(values.origin);
  } catch {
    throw Error("staging NervixPay origin must be the official HTTPS origin or loopback with an explicit port");
  }
  const endpoint = new URL("/api/v1/merchant", origin);
  return Object.freeze({
    kind: "staging_merchant_read",
    async lookup(id, ownerId) {
      if (id !== values.merchant || ownerId !== values.owner) return result(false, "not_found");
      try {
        const response = await fetch(endpoint.href, {
          method: "GET",
          headers: { authorization: `Bearer ${values.key}`, accept: "application/json" },
          redirect: "error",
          signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
        });
        if (!response.ok) return result(false, "lookup_failed");
        const { merchant, credential } = await response.json() ?? {};
        if (credential?.mode !== "test" || !Array.isArray(credential.scopes)
          || credential.scopes.length !== 1 || credential.scopes[0] !== "merchant:read") {
          return result(false, "test_credential_required");
        }
        if (merchant?.id !== id) return result(false, "id_mismatch");
        if (merchant.onboardingCompleted !== true || merchant.blocked !== false) return result(false, "merchant_not_ready");
        return result(true);
      } catch {
        return result(false, "lookup_failed");
      }
    },
  });
}
