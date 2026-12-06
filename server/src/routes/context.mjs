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
import { loadMembershipConfig } from "../membership-config.mjs";
import { loadCasinoEntryConfig } from "../casino-entry.mjs";
import { testZoneWebsiteDeps } from "../passport-test-zone.mjs";
import { createMarketFeed, loadMarketFeedConfig, offlineFetch } from "../market-feed.mjs";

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
  // Test runs only (E2E): the passport website check reads a zone file and never reaches the network.
  const testWebsite = testZoneWebsiteDeps(env);
  const testMode = env.NODE_ENV === "test";
  return Object.freeze({
    publicDemo,
    // Test runs may name their demo session user (POST /session); nothing else may.
    testMode,
    // Production and public-demo deployments always mark session cookies Secure.
    secureCookies: publicDemo || env.NODE_ENV === "production",
    db: createDb(env, publicDemo),
    // Validated once here; an invalid override stops startup (index.mjs).
    membershipConfig: loadMembershipConfig(env),
    casinoEntryConfig: loadCasinoEntryConfig(env),
    // GET /market's feed. Built here, started by the entry point (index.mjs: boot refresh, then every 4 h).
    // Its config is validated here too; test runs never reach the network.
    market: createMarketFeed({ config: loadMarketFeedConfig(env), ...(testMode ? { fetchImpl: offlineFetch } : {}) }),
    registry: linkRegistry(env.WORLD_REGISTRY_URL),
    ...(testWebsite ? { passport: Object.freeze({ website: testWebsite }) } : {}),
  });
}
