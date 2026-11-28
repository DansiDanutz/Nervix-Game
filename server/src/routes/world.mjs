/** World-level public routes: health, the app directory and the B3 house directory. */

import { DEMO_MODE } from "../nervixpay.demo.mjs";
import { APPS, publicApp } from "../apps.mjs";
import { clientKey, createClientLimiter } from "../client-limiter.mjs";
import { listWorldHouses } from "../store/houses.mjs";

/** Per-client budget for the public directory: a page load reads it once. */
export const WORLD_HOUSES_RATE = Object.freeze({ burst: 30, perSecond: 5 });
const DEFAULT_DEPS = Object.freeze({ listWorldHouses, now: Date.now });

export function createWorldRoutes(ctx, deps = DEFAULT_DEPS) {
  const { listWorldHouses: list, now = Date.now } = deps;
  const store = () => ctx?.db?.store ?? null;
  const limit = createClientLimiter(WORLD_HOUSES_RATE, now, "too many directory requests, retry shortly");
  return {
    "GET /health": () => ({ ok: true, demo: DEMO_MODE, uptime: process.uptime() }),

    "GET /apps": () => ({ apps: APPS.map(publicApp) }),

    // Public: doors stand on public streets. No database means no houses (fail closed).
    "GET /world/houses": async (_body, params) => {
      limit(clientKey(params));
      return { houses: store() ? await list(store()) : [] };
    },
  };
}
