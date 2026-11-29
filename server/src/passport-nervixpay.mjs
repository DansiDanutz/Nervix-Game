/**
 * NervixPay account lookup for the Business Passport (plan section 7A, part 1).
 *
 * The merchant names a NervixPay merchant id; the server asks NervixPay
 * whether it exists. The client's word is never taken. Three adapters:
 *   - demo: deterministic, no network. An id exists exactly when it starts
 *     with `demo_`. Used whenever live payments are not configured (tests,
 *     loopback devCode runs, the public demo), so no test calls NervixPay;
 *   - live: GET <NERVIXPAY_BASE_URL>/api/v1/merchants/<id> with the server
 *     token. Used only with live payments AND NERVIX_PASSPORT_NERVIXPAY_LOOKUP
 *     =live. The endpoint path is the plan's assumption (the merchant lookup
 *     the nervixpay_get_merchant tool performs) and must be confirmed in the
 *     NervixPay test-mode round trip before the flag is set;
 *   - unavailable: live payments without the flag. Every lookup fails closed.
 *
 * Results are { ok, detail: { adapter, reason? } }; errors never carry the
 * token or the provider's response text.
 */

import { livePaymentsAllowed } from "./payments-config.mjs";

export const DEMO_ACCOUNT_PREFIX = "demo_";
const LOOKUP_TIMEOUT_MS = 5000;
const NOT_FOUND = 404;

const result = (adapter, ok, reason) => (ok ? { ok: true, detail: { adapter } } : { ok: false, detail: { adapter, reason } });

export function createDemoAccounts() {
  return Object.freeze({
    kind: "demo",
    async lookup(id) {
      return result("demo", typeof id === "string" && id.startsWith(DEMO_ACCOUNT_PREFIX), "not_found");
    },
  });
}

export function createUnavailableAccounts() {
  return Object.freeze({ kind: "unavailable", lookup: async () => result("unavailable", false, "lookup_unavailable") });
}

export function createLiveAccounts({ baseUrl, agentToken, fetch = globalThis.fetch, timeoutMs = LOOKUP_TIMEOUT_MS }) {
  if (!baseUrl || !agentToken) throw new Error("baseUrl and agentToken are required");
  const base = baseUrl.replace(/\/$/, "");
  return Object.freeze({
    kind: "live",
    async lookup(id) {
      try {
        const res = await fetch(`${base}/api/v1/merchants/${encodeURIComponent(id)}`, {
          method: "GET",
          headers: { authorization: `Bearer ${agentToken}`, accept: "application/json" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.status === NOT_FOUND) return result("live", false, "not_found");
        if (!res.ok) return result("live", false, "lookup_failed");
        const body = await res.json();
        const found = body?.merchant?.id ?? body?.id ?? null;
        return result("live", found === id, "id_mismatch");
      } catch {
        return result("live", false, "lookup_failed");
      }
    },
  });
}

/** The adapter for this process (see the module comment). `fetch` is injectable for tests. */
export function nervixpayAccountsFor(env, config, { fetch } = {}) {
  if (!livePaymentsAllowed(env ?? {})) return createDemoAccounts();
  if (config.nervixpayLookup !== "live") return createUnavailableAccounts();
  return createLiveAccounts({ baseUrl: env.NERVIXPAY_BASE_URL, agentToken: env.NERVIXPAY_AGENT_TOKEN, ...(fetch ? { fetch } : {}) });
}
