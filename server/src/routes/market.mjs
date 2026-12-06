/**
 * GET /market: the Market Corner's free tips and market summary (../market-feed.mjs).
 * Public: no session, no level, read-only, the same answer for every caller.
 * The request body, query and headers are never read, so nothing a visitor
 * sends reaches an upstream; the feed is shared and refreshed by the server.
 */

import { clientKey, createClientLimiter } from "../client-limiter.mjs";
import { createMarketFeed, loadMarketFeedConfig, marketMaxAgeSeconds } from "../market-feed.mjs";
import { httpResponse } from "./http.mjs";

/** Per-client budget, as for the other public reads: a page or the screen reads it once, then every few minutes. */
export const MARKET_RATE = Object.freeze({ burst: 20, perSecond: 1 });

/** A hand-built context without a feed serves the empty shape and fetches nothing. */
const switchedOff = () => createMarketFeed({ config: loadMarketFeedConfig({ MARKET_FEED_ENABLED: "0" }) });

export function createMarketRoutes(ctx, deps = {}) {
  const feed = deps.feed ?? ctx?.market ?? switchedOff();
  const now = deps.now ?? Date.now;
  const limit = createClientLimiter(MARKET_RATE, now, "too many requests, retry shortly");
  return {
    "GET /market": async (_body, params) => {
      limit(clientKey(params));
      const view = feed.view();
      // Identical for everyone, so a browser may keep it a few minutes; never past the latest tips' expiry.
      return httpResponse(200, view, { cacheControl: `public, max-age=${marketMaxAgeSeconds(view, now())}` });
    },
  };
}
