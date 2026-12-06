/**
 * The browser's one copy of GET /market (world/marketFeed.ts), for the corner's screen, the side
 * panel and the public page, and the reader's clock a minute at a time, so a brief that expires
 * while someone watches is labelled expired without a reload.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "../net/api";
import { createMarketFeedStore, type MarketFeedState } from "./marketFeed";

export const marketFeed = createMarketFeedStore(() => api.market(), () => Date.now());

/** While a view is open it asks again this often; the store answers from memory while its copy is young. */
const RECHECK_MS = 15 * 60_000;
const CLOCK_MS = 60_000;

/** The notes, loaded when the first view mounts. */
export function useMarketFeed(): MarketFeedState {
  const state = useSyncExternalStore(marketFeed.subscribe, marketFeed.get, marketFeed.get);
  useEffect(() => {
    void marketFeed.refresh();
    const timer = window.setInterval(() => void marketFeed.refresh(), RECHECK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return state;
}

/** Date.now(), refreshed once a minute. */
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
