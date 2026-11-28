/**
 * Shared server state for the route modules: the in-memory demo db and the
 * link registry. Built once per process by src/index.mjs. Plots (the former
 * slot table) live in the database since migration 017 (store/plots.mjs).
 */

import { linkRegistry } from "../link-registry.mjs";
import { createPayments } from "../payments-config.mjs";
import { createEmailer } from "../email.mjs";
import { TOOLS } from "../agent.mjs";
import { createProvider, createSpeechProvider } from "../provider.mjs";
import { PostgresStore } from "../store.mjs";
import { publicDemoEnabled } from "../public-demo.mjs";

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
      config: { name: "Mira", tone: "warm", languages: ["en", "ro"], allowed_actions: [TOOLS.SEARCH_CATALOG, TOOLS.READ_PRODUCT, TOOLS.CREATE_CHECKOUT, TOOLS.REQUEST_SUPPORT] },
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
  return Object.freeze({
    publicDemo,
    db: createDb(env, publicDemo),
    registry: linkRegistry(env.WORLD_REGISTRY_URL),
  });
}
