/** The OpenPlayers casino reception: GET /casino/entry, the hostess's chip check (see casino-entry.mjs). */

import { CASINO_ENTRY_DEFAULTS, decideCasinoEntry } from "../casino-entry.mjs";
import { clientKey, createClientLimiter } from "../client-limiter.mjs";
import { resolveUser } from "./guards.mjs";

/** Per-client budget: the hostess asks once each time a player walks up to the desk. */
export const CASINO_ENTRY_RATE = Object.freeze({ burst: 10, perSecond: 1 });

export function createCasinoRoutes(ctx) {
  const now = ctx?.clock?.now ?? Date.now;
  const limit = createClientLimiter(CASINO_ENTRY_RATE, now, "too many reception checks, retry shortly");
  const config = ctx?.casinoEntryConfig ?? CASINO_ENTRY_DEFAULTS;
  return {
    "GET /casino/entry": async (_body, params) => {
      limit(clientKey(params));
      return decideCasinoEntry(await resolveUser(ctx, params), config);
    },
  };
}
