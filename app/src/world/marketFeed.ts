/**
 * The one copy of GET /market the running client holds, shared by the corner's screen, the side
 * panel and the public page (world/useMarketFeed.ts makes the browser one). Loads on demand, never
 * twice at once, and not again while the last answer is young: the server itself refreshes only
 * every few hours. A failed reload keeps the last good notes, which carry their own "as of" times.
 * Memory only. No runtime imports: unit-tested with Node type stripping.
 */
import type { MarketFeed } from "../net/api/market";

export type MarketFeedStatus = "idle" | "loading" | "ready";

export interface MarketFeedState {
  readonly status: MarketFeedStatus;
  /** null until loaded, and when the server has nothing (the views say "no data"). */
  readonly feed: MarketFeed | null;
  readonly fetchedAt: number | null;
}

export interface MarketFeedStore {
  readonly get: () => MarketFeedState;
  readonly subscribe: (listener: () => void) => () => void;
  /** Loads unless a load is under way or the last answer is younger than the store's maximum age; `force` skips the age. */
  readonly refresh: (force?: boolean) => Promise<void>;
}

/** How long an answer is reused before the next view that asks loads it again. */
export const MARKET_FEED_MAX_AGE_MS = 10 * 60_000;

const IDLE: MarketFeedState = Object.freeze({ status: "idle", feed: null, fetchedAt: null });

export function createMarketFeedStore(load: () => Promise<MarketFeed | null>, now: () => number, maxAgeMs = MARKET_FEED_MAX_AGE_MS): MarketFeedStore {
  let state = IDLE;
  let listeners: ReadonlyArray<() => void> = [];
  let inflight: Promise<void> | null = null;
  const set = (next: MarketFeedState) => {
    state = Object.freeze(next);
    listeners.forEach((l) => l());
  };
  const fresh = () => state.fetchedAt !== null && now() - state.fetchedAt < maxAgeMs;

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
    refresh: (force = false) => {
      if (inflight) return inflight;
      if (!force && fresh()) return Promise.resolve();
      if (state.status === "idle") set({ ...state, status: "loading" });
      inflight = load()
        .catch(() => null)
        .then((feed) => {
          inflight = null;
          set({ status: "ready", feed: feed ?? state.feed, fetchedAt: now() });
        });
      return inflight;
    },
  };
}
