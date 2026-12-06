import test from "node:test";
import assert from "node:assert/strict";
import type { Call } from "./http.ts";
import { MARKET_ROOM } from "../../world/marketRoom.ts";
import { MARKET_PAYLOAD } from "../../../e2e/helpers/marketFixture.ts";
import { cleanMarketText, marketEndpoints, parseMarket } from "./market.ts";

const L = MARKET_ROOM.limits;
const payload = () => structuredClone(MARKET_PAYLOAD) as unknown as Record<string, any>;
const deepFrozen = (v: unknown): boolean =>
  typeof v !== "object" || v === null || (Object.isFrozen(v) && Object.values(v).every(deepFrozen));

test("the published payload parses whole, frozen all the way down", () => {
  const feed = parseMarket(payload(), L);
  assert.ok(feed && deepFrozen(feed));
  assert.equal(feed.refreshedAt, "2026-12-03T21:00:00.000Z");
  assert.equal(feed.stale, false);
  assert.equal(feed.market?.fearGreed?.value, 13);
  assert.equal(feed.market?.fearGreed?.label, "Extreme Fear");
  assert.equal(feed.market?.totalMarketCapUsd, null);
  assert.equal(feed.market?.btcDominancePct, 55.1);
  assert.deepEqual(feed.market?.coins.map((c) => c.symbol), ["BTC", "ETH", "SOL"]);
  assert.equal(feed.market?.coins[1].change24hPct, null);
  const latest = feed.tips?.latest;
  assert.ok(latest);
  assert.equal(latest.expired, true);
  assert.equal(latest.headline, MARKET_PAYLOAD.tips.latest.headline);
  assert.equal(latest.setups.length, 1);
  assert.deepEqual(
    { ...latest.setups[0] },
    { ...MARKET_PAYLOAD.tips.latest.setups[0] },
    "a clean setup comes through unchanged",
  );
  assert.equal(latest.avoid.length, 2);
  assert.equal(latest.watch.length, 3);
  assert.equal(latest.sources.length, 6);
  assert.equal(feed.tips?.earlier.length, 3);
  assert.deepEqual({ ...feed.tips?.record }, { totalTips: 11, resolvedCount: 0, openCount: 0, winRatePct: null });
});

test("anything that is not an object is no data at all", () => {
  for (const body of [null, undefined, "market", 4, [], [payload()]]) assert.equal(parseMarket(body, L), null);
});

test("only the known fields pass: samanthaBriefing and other extras never reach the client", () => {
  const raw = payload();
  raw.samanthaBriefing = { greeting: "Hello David" };
  raw.tips.samanthaBriefing = { greeting: "Hello David" };
  raw.tips.latest.samanthaBriefing = { greeting: "Hello David" };
  raw.tips.latest.setups[0].note = "<img src=x onerror=alert(1)>";
  const text = JSON.stringify(parseMarket(raw, L));
  assert.doesNotMatch(text, /samantha|David|onerror/i);
});

test("an off-shape part becomes null for that part only", () => {
  const noMarket = payload();
  noMarket.market.asOf = "yesterday";
  const a = parseMarket(noMarket, L);
  assert.equal(a?.market, null);
  assert.ok(a?.tips?.latest, "the tips still show");

  const badCoins = payload();
  badCoins.market.coins = "BTC";
  assert.equal(parseMarket(badCoins, L)?.market, null);

  const noTips = payload();
  noTips.tips.publishedAt = 12;
  const b = parseMarket(noTips, L);
  assert.equal(b?.tips, null);
  assert.ok(b?.market, "the market still shows");

  for (const breakIt of [
    (l: any) => (l.expired = "no"),
    (l: any) => (l.expiresAt = "soon"),
    (l: any) => (l.headline = 5),
    (l: any) => (l.headline = "   "),
    (l: any) => (l.setups = null),
    (l: any) => (l.avoid = {}),
    (l: any) => (l.summary = undefined),
  ]) {
    const raw = payload();
    breakIt(raw.tips.latest);
    const feed = parseMarket(raw, L);
    assert.equal(feed?.tips?.latest, null, String(breakIt));
    assert.equal(feed?.tips?.earlier.length, 3, "earlier briefs and the record survive a broken latest");
  }

  const badRecord = payload();
  badRecord.tips.record.totalTips = -1;
  assert.equal(parseMarket(badRecord, L)?.tips?.record, null);
  const badEarlier = payload();
  badEarlier.tips.earlier = "three";
  assert.deepEqual(parseMarket(badEarlier, L)?.tips?.earlier, []);
});

test("numbers must be finite or they are null, never a made-up neutral value", () => {
  const raw = payload();
  raw.market.fearGreed = { value: 101, label: "Greed" };
  raw.market.btcDominancePct = "55";
  raw.market.marketCapChange24hPct = Number.NaN;
  raw.market.totalMarketCapUsd = -5;
  const s = raw.tips.latest.setups[0];
  Object.assign(s, { entryLow: Infinity, stopLoss: "52500", riskReward: null, maxLeverage: -3, conviction: 78.5 });
  raw.tips.record.winRatePct = 140;
  const feed = parseMarket(raw, L);
  assert.equal(feed?.market?.fearGreed, null);
  assert.equal(feed?.market?.btcDominancePct, null);
  assert.equal(feed?.market?.marketCapChange24hPct, null);
  assert.equal(feed?.market?.totalMarketCapUsd, null);
  const setup = feed?.tips?.latest?.setups[0];
  assert.deepEqual(
    [setup?.entryLow, setup?.stopLoss, setup?.riskReward, setup?.maxLeverage, setup?.conviction],
    [null, null, null, null, null],
  );
  assert.equal(setup?.entryHigh, 52200, "the rest of the setup stays");
  assert.equal(feed?.tips?.record, null, "a win rate over 100 is not a record");
});

test("coins: only BTC, ETH and SOL with a positive price, once each, in that order", () => {
  const raw = payload();
  raw.market.coins = [
    { symbol: "SOL", priceUsd: 67, change24hPct: 1 },
    { symbol: "DOGE", priceUsd: 0.1, change24hPct: 1 },
    { symbol: "BTC", priceUsd: 0, change24hPct: 1 },
    { symbol: "BTC", priceUsd: 52000, change24hPct: "x" },
    { symbol: "SOL", priceUsd: 99, change24hPct: 2 },
    "ETH",
  ];
  const coins = parseMarket(raw, L)?.market?.coins;
  assert.deepEqual(coins?.map((c) => [c.symbol, c.priceUsd, c.change24hPct]), [
    ["BTC", 52000, null],
    ["SOL", 67, 1],
  ]);
});

test("setups and avoid entries with a bad symbol or direction are dropped, lists are capped", () => {
  const raw = payload();
  const good = raw.tips.latest.setups[0];
  raw.tips.latest.setups = [
    { ...good, symbol: "btc" },
    { ...good, symbol: "BTC/USDT" },
    { ...good, direction: "BUY" },
    { ...good, thesis: 7 },
    ...Array.from({ length: 8 }, (_, i) => ({ ...good, symbol: `C${i}` })),
  ];
  raw.tips.latest.avoid = [{ symbol: "<b>", reason: "x" }, { symbol: "DOGE", reason: 3 }, ...Array.from({ length: 9 }, (_, i) => ({ symbol: `A${i}`, reason: "r" }))];
  raw.tips.latest.watch = ["one", 2, ...Array.from({ length: 9 }, () => "w")];
  raw.tips.latest.sources = Array.from({ length: 12 }, (_, i) => `S${i}`);
  raw.tips.earlier = [...raw.tips.earlier, ...raw.tips.earlier, { generatedAt: "x", headline: "h", regime: "r" }];
  const latest = parseMarket(raw, L)?.tips?.latest;
  assert.deepEqual(latest?.setups.map((s) => s.symbol), ["C0", "C1", "C2", "C3", "C4", "C5"]);
  assert.deepEqual(latest?.avoid.map((a) => a.symbol), ["A0", "A1", "A2", "A3", "A4", "A5"]);
  assert.equal(latest?.watch.length, 6);
  assert.equal(latest?.watch[0], "one");
  assert.equal(latest?.sources.length, 8);
  assert.equal(parseMarket(raw, L)?.tips?.earlier.length, 3);
});

test("text is cleaned: no control or bidi characters, single spaces, capped by code point", () => {
  assert.equal(cleanMarketText("  BTC\u0000 leads\n\n the‮ fall​  ", 160), "BTC leads the fall");
  assert.equal(cleanMarketText(42, 160), null);
  assert.equal(Array.from(cleanMarketText("😀".repeat(300), 160) ?? "").length, 160);
  const raw = payload();
  raw.tips.latest.headline = `${"x".repeat(400)}`;
  raw.tips.latest.summary = "y".repeat(2000);
  raw.tips.latest.setups[0].timeframe = "t".repeat(200);
  raw.tips.latest.setups[0].outcome = { status: "hit tp1", pnlPct: 2.5, realizedR: "1" };
  const latest = parseMarket(raw, L)?.tips?.latest;
  assert.equal(latest?.headline.length, L.text.headline);
  assert.equal(latest?.summary.length, L.text.summary);
  assert.equal(latest?.setups[0].timeframe.length, L.text.timeframe);
  assert.deepEqual({ ...latest?.setups[0].outcome }, { status: "hit tp1", pnlPct: 2.5, realizedR: null });
});

test("each short field has the server's own cap, and the required ones drop their item when empty", () => {
  const raw = payload();
  raw.market.fearGreed.label = "F".repeat(90);
  raw.tips.latest.regime = "R".repeat(90);
  raw.tips.latest.sources = ["S".repeat(120), "  ", "\u0007", "CoinGecko"];
  raw.tips.latest.watch = ["", "watch BTC"];
  raw.tips.earlier[0].regime = "E".repeat(90);
  raw.tips.latest.setups[0].outcome = { status: "O".repeat(90), pnlPct: null, realizedR: null };
  const feed = parseMarket(raw, L);
  assert.equal(feed?.market?.fearGreed?.label.length, L.text.fear_greed_label);
  assert.equal(feed?.tips?.latest?.regime.length, L.text.regime);
  assert.deepEqual(feed?.tips?.latest?.sources.map((s) => s.length), [L.text.source, "CoinGecko".length], "empty sources are dropped");
  assert.deepEqual(feed?.tips?.latest?.watch, ["watch BTC"], "an empty watch item is dropped");
  assert.equal(feed?.tips?.earlier[0].regime.length, L.text.regime);
  assert.equal(feed?.tips?.latest?.setups[0].outcome?.status.length, L.text.outcome_status);

  const empty = payload();
  empty.market.fearGreed.label = " ";
  empty.tips.latest.setups[0].outcome = { status: "", pnlPct: 1, realizedR: 1 };
  const bare = parseMarket(empty, L);
  assert.equal(bare?.market?.fearGreed, null, "a Fear & Greed value with no label is no data");
  assert.equal(bare?.tips?.latest?.setups[0].outcome, null, "an outcome with no status is no outcome");
});

test("times must be ISO instants; stale is true only when the server says exactly true", () => {
  const raw = payload();
  raw.refreshedAt = "2026-12-03 21:00";
  raw.nextRefreshAt = null;
  raw.stale = "yes";
  const feed = parseMarket(raw, L);
  assert.equal(feed?.refreshedAt, null);
  assert.equal(feed?.nextRefreshAt, null);
  assert.equal(feed?.stale, false);
  assert.equal(parseMarket({ ...payload(), stale: true }, L)?.stale, true);
});

test("an empty answer is a feed with nothing in it, which the views show as no data", () => {
  assert.deepEqual(parseMarket({ refreshedAt: null, nextRefreshAt: null, stale: false, market: null, tips: null }, L), {
    refreshedAt: null,
    nextRefreshAt: null,
    stale: false,
    market: null,
    tips: null,
  });
});

test("market() calls GET /market and never rejects", async () => {
  const calls: unknown[][] = [];
  const ok = (async (...args: unknown[]) => {
    calls.push(args);
    return payload();
  }) as Call;
  const feed = await marketEndpoints(ok, L).market();
  assert.equal(feed?.tips?.latest?.setups[0].symbol, "BTC");
  assert.deepEqual(calls, [["/market"]]);
  const down = (async () => {
    throw new Error("offline");
  }) as Call;
  assert.equal(await marketEndpoints(down, L).market(), null);
});
