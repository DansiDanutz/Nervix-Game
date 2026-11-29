/** Public, read-only repository facts for the open-source badge. See ../repo-meta.mjs. */

import { clientKey, createClientLimiter } from "../client-limiter.mjs";
import { createRepoMeta } from "../repo-meta.mjs";

/** Per-client budget: a page load reads it once. */
export const META_REPO_RATE = Object.freeze({ burst: 20, perSecond: 1 });

/** Test runs (NODE_ENV=test) never reach api.github.com: the count stays null unless a test injects a fetch. */
const noNetwork = async () => { throw new Error("repo facts are offline in test runs"); };

export function createMetaRoutes(ctx, deps = {}) {
  const repo = createRepoMeta({ ...deps, fetchImpl: deps.fetchImpl ?? (ctx?.testMode ? noNetwork : undefined) });
  const limit = createClientLimiter(META_REPO_RATE, deps.now ?? Date.now, "too many requests, retry shortly");
  return {
    "GET /meta/repo": async (_body, params) => {
      limit(clientKey(params));
      return repo.get();
    },
  };
}
