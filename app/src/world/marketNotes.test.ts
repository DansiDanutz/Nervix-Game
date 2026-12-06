import test from "node:test";
import assert from "node:assert/strict";
import { MARKET_ROOM } from "./marketRoom.ts";
import { parseMarket, type MarketFeed } from "../net/api/market.ts";
import { MARKET_PAYLOAD, marketPayload } from "../../e2e/helpers/marketFixture.ts";
import {
  briefTitle,
  coinText,
  dominanceText,
  fearGreedText,
  feedFreshness,
  feedIsEmpty,
  formatMarketCap,
  formatPct,
  formatUsd,
  isBriefExpired,
  marketAsOf,
  marketTime,
  outcomeText,
  recordText,
  regimeText,
  setupLevels,
  setupLine,
  setupTitle,
} from "./marketNotes.ts";

const feedOf = (raw: unknown) => parseMarket(raw, MARKET_ROOM.limits) as MarketFeed;
const PUBLISHED = feedOf(structuredClone(MARKET_PAYLOAD));
const latest = PUBLISHED.tips!.latest!;
const setup = latest.setups[0];
const NOW = Date.parse("2026-12-06T12:00:00.000Z");

test("times read as UTC instants", () => {
  assert.equal(marketTime("2026-12-04T08:50:29.899Z"), "4 Dec, 08:50 UTC");
  assert.equal(marketTime("2026-01-01T00:05:00.000Z"), "1 Jan, 00:05 UTC");
  assert.equal(marketTime("nope"), "unknown time");
});

test("an expired brief is labelled plainly with its expiry and the schedule", () => {
  assert.equal(isBriefExpired(latest, NOW), true);
  assert.equal(briefTitle(latest, NOW, 12), "Latest tips (expired 4 Dec, 08:50 UTC): new tips come every 12 hours");
});

test("a fresh brief shows its own time, and the reader's clock can still expire it", () => {
  const fresh = feedOf(marketPayload(NOW, false)).tips!.latest!;
  assert.equal(fresh.expired, false);
  assert.equal(isBriefExpired(fresh, NOW), false);
  assert.equal(briefTitle(fresh, NOW, 12), `Latest tips, as of ${marketTime(new Date(NOW - 3_600_000).toISOString())}`);
  const later = Date.parse(fresh.expiresAt);
  assert.equal(isBriefExpired(fresh, later), true, "the server said not yet, but the reader's clock is past it");
  assert.match(briefTitle(fresh, later, 12), /^Latest tips \(expired /);
});

test("money and percentages", () => {
  assert.equal(formatUsd(52146.7), "$52,147");
  assert.equal(formatUsd(1696.66), "$1,697");
  assert.equal(formatUsd(67.03), "$67.03");
  assert.equal(formatUsd(0.123456), "$0.1235");
  assert.equal(formatUsd(null), "n/a");
  assert.equal(formatPct(-4.2), "-4.2%");
  assert.equal(formatPct(4.25), "+4.3%");
  assert.equal(formatPct(-0.01), "0.0%");
  assert.equal(formatPct(null), "n/a");
  assert.equal(formatMarketCap(1.823e12), "$1.82T");
  assert.equal(formatMarketCap(9.5e11), "$950B");
  assert.equal(formatMarketCap(null), "n/a");
});

test("the market summary lines", () => {
  const m = PUBLISHED.market!;
  assert.equal(fearGreedText(m), "Fear & Greed 13 (Extreme Fear)");
  assert.equal(fearGreedText(null), "Fear & Greed: no data");
  assert.deepEqual(m.coins.map(coinText), ["BTC $52,147 (-4.2% 24h)", "ETH $1,697 (n/a 24h)", "SOL $67.03 (-6.1% 24h)"]);
  assert.equal(dominanceText(m), "BTC dominance 55.1%");
  assert.equal(dominanceText(null), "BTC dominance: no data");
  assert.equal(marketAsOf(m), "Market as of 3 Dec, 21:00 UTC");
  assert.equal(regimeText("RISK_OFF"), "Risk off");
  assert.equal(regimeText(""), "Not given");
});

test("a setup reads with its entry, stop, targets, R:R and max leverage", () => {
  assert.equal(setupTitle(setup), "BTC SHORT, 12h, conviction 78/100");
  assert.deepEqual(setupLevels(setup).map((l) => `${l.label}: ${l.value}`), [
    "Entry: $52,100 to $52,200",
    "Stop loss: $52,500",
    "Take profit 1: $51,000",
    "Take profit 2: $50,000",
    "Risk to reward (R:R): 2.3",
    "Max leverage: 3x",
  ]);
  assert.equal(setupLine(setup), "BTC SHORT  entry $52,100 to $52,200  stop $52,500  R:R 2.3  max 3x");
  const bare = { ...setup, entryLow: null, entryHigh: 0.5, riskReward: null, maxLeverage: null, conviction: null, timeframe: "" };
  assert.equal(setupLevels(bare)[0].value, "$0.5000");
  assert.equal(setupLine(bare), "BTC SHORT  entry $0.5000  stop $52,500");
  assert.equal(setupTitle(bare), "BTC SHORT, no timeframe");
  assert.equal(outcomeText(null), "Outcome: not resolved yet");
  assert.equal(outcomeText({ status: "hit tp1", pnlPct: 2.5, realizedR: 1.2 }), "Outcome: hit tp1, +2.5%, 1.2R");
});

test("track record, freshness and the empty feed", () => {
  assert.equal(recordText(PUBLISHED.tips!.record), "Track record: 11 tips, 0 resolved, 0 open, no win rate yet");
  assert.equal(recordText(null), "Track record: no data");
  assert.equal(recordText({ totalTips: 9, resolvedCount: 4, openCount: 1, winRatePct: 62.5 }), "Track record: 9 tips, 4 resolved, 1 open, win rate 63%");
  assert.equal(feedFreshness(PUBLISHED), "Updated 3 Dec, 21:00 UTC, next update 4 Dec, 01:00 UTC.");
  assert.equal(
    feedFreshness({ ...PUBLISHED, stale: true, nextRefreshAt: null }),
    "Updated 3 Dec, 21:00 UTC. The last update failed, so these are the last good notes.",
  );
  assert.equal(feedIsEmpty(null), true);
  assert.equal(feedIsEmpty(feedOf({ market: null, tips: null })), true);
  assert.equal(feedIsEmpty(PUBLISHED), false);
});
