/**
 * Shared server state for the route modules: the in-memory demo db and the
 * link registry. Built once per process by src/index.mjs. Plots (the former
 * slot table) live in the database since migration 017 (store/plots.mjs).
 */

import { linkRegistry } from "../link-registry.mjs";
import { createPayments } from "../payments-config.mjs";
import { createEmailer } from "../email.mjs";
import { DEFAULT_AGENT_CONFIG } from "../agent.mjs";
import { createProvider, createSpeechProvider } from "../provider.mjs";
import { PostgresStore } from "../store.mjs";
import { publicDemoEnabled } from "../public-demo.mjs";
import { loadPassportConfig } from "../passport-config.mjs";
import { loadMembershipConfig } from "../membership-config.mjs";
import { foundingMerchants } from "../founding-merchants.mjs";
import { testZoneWebsiteDeps } from "../passport-test-zone.mjs";

/** Public demo: paid providers, email and payments are built from an empty env, so they always fall back. */
const NO_PROVIDERS = Object.freeze({});

function createDb(env, publicDemo) {
  const providerEnv = publicDemo ? NO_PROVIDERS : env;
  return {
    orders: new Map(),
    campaigns: [],
    conversations: new Map(),
    provider: createProvider(providerEnv),
    speech: createSpeechProvider(providerEnv),
    email: createEmailer(providerEnv),
    store: env.DATABASE_URL ? new PostgresStore(env.DATABASE_URL) : null,
    payments: createPayments(providerEnv),
    catalog: [
      { sku: "coffee", name: "Coffee", unitAmountMinor: 450, currency: "EUR", fulfillment: "pickup", active: true, merchantId: "mer_1" },
      { sku: "pastry", name: "Pastry", unitAmountMinor: 300, currency: "EUR", fulfillment: "pickup", active: true, merchantId: "mer_1" },
    ],
    agent: {
      // Frozen: per-merchant configs never change what other houses run (M1, T2).
      config: DEFAULT_AGENT_CONFIG,
      knowledge: [
        { id: "k1", kind: "faq", content: "We open at 08:00 and close at 20:00.", approved: true },
        { id: "k2", kind: "doc", content: "Internal cost data.", approved: false },
      ],
    },
  };
}

/** The route context. `db` is mutable server state by design (demo, in-memory). */
export function createContext({ env = process.env } = {}) {
  const publicDemo = publicDemoEnabled(env);
  const pilot = foundingMerchants(env);
  if (pilot.size > 0) {
    if (!env.DATABASE_URL || (env.NODE_ENV !== "test" && !env.RESEND_API_KEY?.trim())) {
      throw new Error("founding merchant pilot needs a database and real email verification outside tests");
    }
    if (loadPassportConfig(env).autoApprove) throw new Error("founding merchant pilot requires manual Business Passport approval");
  }
  // Test runs only (E2E): the passport website check reads a zone file and never reaches the network.
  const testWebsite = testZoneWebsiteDeps(env);
  return Object.freeze({
    publicDemo,
    foundingMerchants: pilot,
    // Test runs may name their demo session user (POST /session); nothing else may.
    testMode: env.NODE_ENV === "test",
    db: createDb(env, publicDemo),
    // Validated once here; an invalid override stops startup (index.mjs).
    membershipConfig: loadMembershipConfig(env),
    registry: linkRegistry(env.WORLD_REGISTRY_URL),
    ...(testWebsite ? { passport: Object.freeze({ website: testWebsite }) } : {}),
  });
}
