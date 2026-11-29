/** World-level public routes: health, the app directory, the B3 house directory and its M4 deep links. */

import { DEMO_MODE } from "../nervixpay.demo.mjs";
import { APPS, publicApp } from "../apps.mjs";
import { clientKey, createClientLimiter } from "../client-limiter.mjs";
import { listWorldHouses, findWorldHouse } from "../store/houses.mjs";
import { httpResponse } from "./http.mjs";
import { createStandingSweep } from "./shop-standing.mjs";
import { deedConfigOf } from "./deed.mjs";

/** Per-client budget for the public directory: a page load reads it once. */
export const WORLD_HOUSES_RATE = Object.freeze({ burst: 30, perSecond: 5 });
const DEFAULT_DEPS = Object.freeze({
  listWorldHouses, findWorldHouse, now: Date.now,
  standingSweep: (ctx) => createStandingSweep(ctx, deedConfigOf(ctx).standingSweepMs),
});
const NO_SWEEP = () => async () => [];
const NOT_SHOWN = Object.freeze({ error: "unknown_house", message: "no house on the street has this address" });

export function createWorldRoutes(ctx, deps = DEFAULT_DEPS) {
  const { listWorldHouses: list, findWorldHouse: find = findWorldHouse, now = Date.now, standingSweep = NO_SWEEP } = deps;
  const store = () => ctx?.db?.store ?? null;
  // Shops whose membership lapsed or whose offer stopped qualifying close before the street is read (M4 review R3).
  let sweep = null;
  const sweepStanding = () => (store() ? (sweep ??= standingSweep(ctx))() : []);
  const limit = createClientLimiter(WORLD_HOUSES_RATE, now, "too many directory requests, retry shortly");
  return {
    "GET /health": () => ({ ok: true, demo: DEMO_MODE, uptime: process.uptime() }),

    "GET /apps": () => ({ apps: APPS.map(publicApp) }),

    // Public: doors stand on public streets. No database means no houses (fail closed).
    "GET /world/houses": async (_body, params) => {
      limit(clientKey(params));
      await sweepStanding();
      return { houses: store() ? await list(store()) : [] };
    },

    // Public deep link /h/:slug (M4): the same rule as the directory, one entry; 404 when not shown.
    "GET /world/houses/:slug": async (_body, params) => {
      limit(clientKey(params));
      await sweepStanding();
      const house = store() ? await find(store(), params.slug) : null;
      return house ? { house } : httpResponse(404, NOT_SHOWN);
    },
  };
}
