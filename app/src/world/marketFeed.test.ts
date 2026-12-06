import test from "node:test";
import assert from "node:assert/strict";
import type { MarketFeed } from "../net/api/market.ts";
import { createMarketFeedStore, MARKET_FEED_MAX_AGE_MS } from "./marketFeed.ts";

const FEED = Object.freeze({ refreshedAt: null, nextRefreshAt: null, stale: false, market: null, tips: null }) as MarketFeed;
const OTHER = Object.freeze({ ...FEED, stale: true }) as MarketFeed;

function harness(answers: Array<MarketFeed | null | Error>) {
  let clock = 1_000;
  let calls = 0;
  const store = createMarketFeedStore(
    async () => {
      const next = answers[Math.min(calls++, answers.length - 1)];
      if (next instanceof Error) throw next;
      return next;
    },
    () => clock,
  );
  return { store, calls: () => calls, tick: (ms: number) => (clock += ms) };
}

test("idle until asked, loading while the first answer is on its way, then ready with it", async () => {
  const h = harness([FEED]);
  assert.deepEqual(h.store.get(), { status: "idle", feed: null, fetchedAt: null });
  const seen: string[] = [];
  h.store.subscribe(() => seen.push(h.store.get().status));
  const done = h.store.refresh();
  assert.equal(h.store.get().status, "loading");
  await done;
  assert.deepEqual(h.store.get(), { status: "ready", feed: FEED, fetchedAt: 1_000 });
  assert.ok(Object.isFrozen(h.store.get()));
  assert.deepEqual(seen, ["loading", "ready"]);
});

test("never loads twice at once, and reuses a young answer until it is old or forced", async () => {
  const h = harness([FEED, OTHER, OTHER]);
  await Promise.all([h.store.refresh(), h.store.refresh(), h.store.refresh()]);
  assert.equal(h.calls(), 1);
  h.tick(MARKET_FEED_MAX_AGE_MS - 1);
  await h.store.refresh();
  assert.equal(h.calls(), 1, "still young");
  await h.store.refresh(true);
  assert.equal(h.calls(), 2, "forced");
  assert.equal(h.store.get().feed, OTHER);
  h.tick(MARKET_FEED_MAX_AGE_MS);
  await h.store.refresh();
  assert.equal(h.calls(), 3, "old enough");
});

test("a failed or empty reload keeps the last good notes; a first failure is ready with no data", async () => {
  const h = harness([FEED, new Error("offline"), null]);
  await h.store.refresh();
  await h.store.refresh(true);
  assert.equal(h.store.get().feed, FEED);
  await h.store.refresh(true);
  assert.equal(h.store.get().feed, FEED);
  assert.equal(h.store.get().status, "ready");

  const first = harness([new Error("offline")]);
  await first.store.refresh();
  assert.deepEqual(first.store.get(), { status: "ready", feed: null, fetchedAt: 1_000 });
});

test("an unsubscribed listener hears nothing more", async () => {
  const h = harness([FEED]);
  let heard = 0;
  const stop = h.store.subscribe(() => (heard += 1));
  stop();
  await h.store.refresh();
  assert.equal(heard, 0);
});
