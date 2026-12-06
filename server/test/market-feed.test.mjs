/**
 * The Market Corner feed (GET /market's data): four public sources fetched
 * server-side, sanitised to the spec's shape, with the last good value kept per
 * part. The SemeOS tips are checked every 30 min, the market data every 4 h, each
 * part on its own due time. A fake clock and an injected fetch only: no real
 * network.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  createMarketFeed, fetchMarketPart, loadMarketFeedConfig, marketMaxAgeSeconds, MarketFeedConfigError,
  MARKET_DISCLAIMER, MARKET_FETCH_TIMEOUT_MS, MARKET_MAX_AGE_SECONDS, MARKET_REFRESH_MS, MARKET_RETRY_MS, MARKET_SOURCES,
  MARKET_TICK_MS, MARKET_TIPS_REFRESH_MS,
} from "../src/market-feed.mjs";
import { MARKET_COUNT_LIMITS, MARKET_TEXT_LIMITS, MARKET_TEXT_READ_FACTOR, cleanText, parseCoins, parseFearGreed, parseGlobal, parseTipsHistory } from "../src/market-sanitize.mjs";
import { createFakeClock } from "./helpers/fakeClock.mjs";

const TIPS = Object.freeze(JSON.parse(readFileSync(new URL("./fixtures/market-tips-history.json", import.meta.url), "utf8")));
const FEAR_GREED = Object.freeze({ name: "Fear and Greed Index", data: [{ value: "8", value_classification: "Extreme Fear", timestamp: "1796515200" }], metadata: { error: null } });
const GLOBAL = Object.freeze({ data: { active_cryptocurrencies: 17000, total_market_cap: { usd: 1653406055963.35, eur: 1 }, market_cap_change_percentage_24h_usd: -3.564336702346465, market_cap_percentage: { btc: 52.91832117918889, eth: 9.1 } } });
const COINS = Object.freeze({ bitcoin: { usd: 43587, usd_24h_change: -1.12781870440759 }, ethereum: { usd: 1351.79, usd_24h_change: -2.0227149422652126 }, solana: { usd: 58.14, usd_24h_change: 4.050768541210505 } });
const GOOD = Object.freeze({ tips: TIPS, fearGreed: FEAR_GREED, global: GLOBAL, coins: COINS });

/** 21:00Z on 3 Dec: after the fixture's latest brief (20:50Z), before it expires (08:50Z on 4 Dec). */
const T0 = Date.parse("2026-12-03T21:00:00.000Z");
const LATEST_EXPIRES = Date.parse("2026-12-04T08:50:29.899Z");
const PART_OF_URL = new Map(Object.entries(MARKET_SOURCES).map(([part, source]) => [source.url, part]));
const TOP_KEYS = ["disclaimer", "market", "nextRefreshAt", "refreshedAt", "stale", "tips"];
const SETUP_KEYS = ["conviction", "direction", "entryHigh", "entryLow", "invalidation", "maxLeverage", "outcome", "riskReward", "risks", "stopLoss", "symbol", "thesis", "timeframe", "tp1", "tp2"];

const ALL_PARTS = Object.freeze(["coins", "fearGreed", "global", "tips"]);
const MARKET_PARTS = Object.freeze(["coins", "fearGreed", "global"]);
const FRESH_BRIEF_AT = Date.parse("2026-12-03T21:10:00.000Z");

const clone = (value) => structuredClone(value);
const iso = (ms) => new Date(ms).toISOString();
/** The parts fetched by calls[from..], sorted: what one attempt asked for. */
const partsOf = (calls, from = 0) => calls.slice(from).map((call) => call.part).sort();
/** The fixture's history with one newer brief on top, as after SemeOS publishes. */
function tipsWithNewBrief(headline) {
  const tips = clone(TIPS);
  tips.updatedAt = iso(FRESH_BRIEF_AT);
  tips.briefs.unshift({ ...tips.briefs[0], generatedAt: iso(FRESH_BRIEF_AT), expiresAt: iso(FRESH_BRIEF_AT + 12 * 60 * 60_000), headline });
  return tips;
}
/** Moves the clock one tips period at a time and lets each refresh finish, like a server left running. */
async function runFor(feed, clock, ms) {
  for (let left = ms; left > 0; left -= MARKET_TIPS_REFRESH_MS) {
    clock.advance(Math.min(MARKET_TIPS_REFRESH_MS, left));
    await feed.idle();
  }
}
const jsonResponse = (payload, init = {}) => new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" }, ...init });
const refused = () => { throw new TypeError("fetch failed"); };
/** Every string anywhere in `value`. */
const allStrings = (value) => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(allStrings) : []);

/** An injected fetch: `answer(part, init)` decides each response; every call is recorded. */
function upstream(answer) {
  const calls = [];
  const fetch = async (url, init) => {
    const part = PART_OF_URL.get(url);
    calls.push(Object.freeze({ part, url, init }));
    return answer(part, init);
  };
  return { fetch, calls };
}

/** Answers each part from `bodies`; a part not listed is a refused connection. */
const serve = (bodies) => (part) => (part in bodies ? jsonResponse(bodies[part]) : refused());

/** Rejects with the signal's reason once it aborts, like fetch; never resolves on its own. */
const untilAborted = (signal) => new Promise((_resolve, reject) => {
  signal.addEventListener("abort", () => reject(signal.reason), { once: true });
});

function harness(answer, { env = {}, clock = createFakeClock(T0), timeoutMs = 200 } = {}) {
  const logs = [];
  const up = upstream(answer);
  const feed = createMarketFeed({ config: loadMarketFeedConfig(env), fetchImpl: up.fetch, clock, timeoutMs, log: (line) => logs.push(line) });
  return { feed, clock, logs, calls: up.calls };
}

test("the sources are the spec's fixed https URLs, with an 8 s deadline, a 30 min tips cadence and a 4 h market cadence", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(MARKET_SOURCES).map(([part, s]) => [part, s.url])), {
    tips: "https://raw.githubusercontent.com/DansiDanutz/DansLab/data/trading-tips/trading-tips-history.json",
    fearGreed: "https://api.alternative.me/fng/?limit=1",
    global: "https://api.coingecko.com/api/v3/global",
    coins: "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd&include_24hr_change=true",
  });
  assert.equal(MARKET_FETCH_TIMEOUT_MS, 8_000);
  assert.equal(MARKET_REFRESH_MS, 4 * 60 * 60_000);
  assert.equal(MARKET_TIPS_REFRESH_MS, 30 * 60_000);
  assert.equal(MARKET_REFRESH_MS % MARKET_TIPS_REFRESH_MS, 0, "every market refresh lands on a tips tick");
  assert.ok(MARKET_RETRY_MS < MARKET_TIPS_REFRESH_MS && MARKET_TIPS_REFRESH_MS < MARKET_REFRESH_MS);
  assert.ok(MARKET_TICK_MS > 0 && MARKET_TICK_MS < MARKET_RETRY_MS, "the timer checks due times far more often than a retry waits");
  assert.equal(MARKET_TIPS_REFRESH_MS % MARKET_TICK_MS, 0, "and a due time falls on a tick");
  assert.equal(MARKET_SOURCES.tips.everyMs, MARKET_TIPS_REFRESH_MS);
  for (const part of MARKET_PARTS) assert.equal(MARKET_SOURCES[part].everyMs, MARKET_REFRESH_MS, part);
  assert.deepEqual(MARKET_COUNT_LIMITS, { setups: 6, avoid: 6, watch: 6, sources: 8, earlier: 3 });
  assert.equal(MARKET_TEXT_LIMITS.headline, 160);
  for (const key of ["summary", "zmarty", "thesis", "invalidation", "risks"]) assert.equal(MARKET_TEXT_LIMITS[key], 600, key);
  for (const key of ["reason", "watch"]) assert.equal(MARKET_TEXT_LIMITS[key], 200, key);
  assert.equal(MARKET_TEXT_LIMITS.symbol, 12);
});

test("config: defaults, allowlisted https overrides, and refusals that name the variable only", () => {
  const defaults = loadMarketFeedConfig({});
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.urls.tips, MARKET_SOURCES.tips.url);
  assert.equal(loadMarketFeedConfig({ MARKET_FEED_ENABLED: "1" }).enabled, true);
  assert.equal(loadMarketFeedConfig({ MARKET_FEED_ENABLED: "0" }).enabled, false);
  const fork = "https://raw.githubusercontent.com/someone/fork/data/tips.json";
  assert.equal(loadMarketFeedConfig({ MARKET_TIPS_URL: fork }).urls.tips, fork);
  assert.equal(loadMarketFeedConfig({ MARKET_COINS_URL: "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd" }).urls.coins.startsWith("https://api.coingecko.com/"), true);
  const refusals = [
    ["MARKET_TIPS_URL", "http://raw.githubusercontent.com/a/b/c.json"],
    ["MARKET_TIPS_URL", "https://evil.example/tips.json"],
    ["MARKET_TIPS_URL", "https://api.coingecko.com/api/v3/global"],
    ["MARKET_TIPS_URL", "https://raw.githubusercontent.com.evil.example/x"],
    ["MARKET_TIPS_URL", "https://user:pw@raw.githubusercontent.com/a/b/c.json"],
    ["MARKET_TIPS_URL", "https://raw.githubusercontent.com:8443/a/b/c.json"],
    ["MARKET_TIPS_URL", "not a url"],
    ["MARKET_FEAR_GREED_URL", "https://api.coingecko.com/fng"],
    ["MARKET_GLOBAL_URL", "file:///etc/passwd"],
    ["MARKET_COINS_URL", "https://127.0.0.1/api"],
    ["MARKET_FEED_ENABLED", "yes"],
  ];
  for (const [name, value] of refusals) {
    assert.throws(() => loadMarketFeedConfig({ [name]: value }), (error) => {
      assert.ok(error instanceof MarketFeedConfigError, name);
      assert.match(error.message, new RegExp(name));
      assert.ok(!error.message.includes(value), `${name} echoes its value`);
      return true;
    });
  }
});

test("happy path: every part is fetched once, sanitised and served in the spec's exact shape", async () => {
  const { feed, calls, logs } = harness(serve(GOOD));
  await feed.refresh();
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.map((c) => c.part).sort(), ["coins", "fearGreed", "global", "tips"]);
  for (const { init } of calls) {
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.redirect, "error");
    assert.deepEqual(Object.keys(init.headers).sort(), ["accept", "user-agent"]);
  }
  const view = feed.view();
  assert.deepEqual(Object.keys(view).sort(), TOP_KEYS);
  assert.equal(view.refreshedAt, new Date(T0).toISOString());
  assert.equal(view.nextRefreshAt, new Date(T0 + MARKET_TIPS_REFRESH_MS).toISOString(), "the sooner of the parts' due times");
  assert.equal(view.stale, false);
  assert.equal(view.disclaimer, MARKET_DISCLAIMER);
  assert.deepEqual(view.market, {
    asOf: new Date(T0).toISOString(),
    fearGreed: { value: 8, label: "Extreme Fear" },
    totalMarketCapUsd: 1653406055963.35,
    marketCapChange24hPct: -3.564336702346465,
    btcDominancePct: 52.91832117918889,
    coins: [
      { symbol: "BTC", priceUsd: 43587, change24hPct: -1.12781870440759 },
      { symbol: "ETH", priceUsd: 1351.79, change24hPct: -2.0227149422652126 },
      { symbol: "SOL", priceUsd: 58.14, change24hPct: 4.050768541210505 },
    ],
  });
  const { tips } = view;
  assert.deepEqual(Object.keys(tips), ["source", "publishedAt", "latest", "earlier", "record"]);
  assert.equal(tips.source, "SemeOS Trading Commander");
  assert.equal(tips.publishedAt, "2026-12-03T20:50:29.936Z");
  assert.deepEqual(tips.record, { totalTips: 11, resolvedCount: 0, openCount: 0, winRatePct: null });
  const [first] = TIPS.briefs;
  assert.deepEqual(Object.keys(tips.latest), ["generatedAt", "expiresAt", "expired", "headline", "regime", "summary", "zmarty", "avoid", "watch", "sources", "setups"]);
  assert.equal(tips.latest.generatedAt, first.generatedAt);
  assert.equal(tips.latest.expiresAt, first.expiresAt);
  assert.equal(tips.latest.expired, false);
  assert.equal(tips.latest.headline, first.headline);
  assert.equal(tips.latest.regime, "RISK_OFF");
  assert.equal(tips.latest.summary, first.macroSummary);
  assert.equal(tips.latest.zmarty, first.zmartySynthesis);
  assert.deepEqual(tips.latest.avoid, first.avoidList);
  assert.deepEqual(tips.latest.watch, first.next12hChecklist);
  assert.deepEqual(tips.latest.sources, first.sourcesUsed);
  const [setup] = first.setups;
  assert.deepEqual(tips.latest.setups, [{
    symbol: "BTC", direction: "SHORT", conviction: 78, timeframe: "12h",
    entryLow: 52100, entryHigh: 52200, stopLoss: 52500, tp1: 51000, tp2: 50000, riskReward: 2.3, maxLeverage: 3,
    thesis: setup.thesis, invalidation: setup.invalidation, risks: setup.risks, outcome: null,
  }]);
  assert.deepEqual(tips.earlier, TIPS.briefs.slice(1, 4).map((b) => ({ generatedAt: b.generatedAt, headline: b.headline, regime: b.marketRegime })));
  assert.deepEqual(logs, []);
  assert.ok(Object.isFrozen(view) && Object.isFrozen(view.tips.latest.setups[0]));
});

test("samanthaBriefing, provider, model and unlisted fields never reach the output", async () => {
  const { feed } = harness(serve(GOOD));
  await feed.refresh();
  const text = JSON.stringify(feed.view());
  for (const leak of ["SAMANTHA", "samantha", "providerUsed", "modelUsed", "bestProvider", "Venice", "dolphin", "zmartyConfirm", "snapshotPrice", "Mac Studio", "siteUrl", "danslab.vercel.app", "brief-b4790ceb"]) {
    assert.ok(!text.includes(leak), `output leaks ${leak}`);
  }
  for (const s of feed.view().tips.latest.setups) assert.deepEqual(Object.keys(s).sort(), SETUP_KEYS);
});

test("text is stripped of control and invisible characters, whitespace collapsed, lengths and counts capped", async () => {
  assert.equal(cleanText("\u0000 Buy\u0007\tBTC \n\n now\u202E\u200B!\u0085 ", 50), "Buy BTC now!");
  assert.equal(cleanText(42, 10), "");
  const capped = cleanText("x".repeat(700), 600);
  assert.equal(Array.from(capped).length, 600);
  assert.ok(capped.endsWith("…"));
  assert.equal(Array.from(cleanText("😀".repeat(20), 10)).length, 10, "caps by code point, never splitting a pair");

  const tips = clone(TIPS);
  const [brief] = tips.briefs;
  brief.headline = `\u001b[31mBTC\u001b[0m ${"h".repeat(400)}`;
  brief.macroSummary = "a\r\nb\u0000c ".repeat(400);
  brief.avoidList = Array.from({ length: 10 }, (_, i) => ({ symbol: `X${i}`, reason: `r\u0007${"e".repeat(300)}` }));
  brief.next12hChecklist = Array.from({ length: 10 }, (_, i) => `watch ${i} ${"w".repeat(300)}`);
  brief.sourcesUsed = Array.from({ length: 20 }, (_, i) => `source ${i}`);
  brief.setups = Array.from({ length: 10 }, () => ({ ...TIPS.briefs[0].setups[0], thesis: "t".repeat(900), risks: "\u0000".repeat(5), invalidation: "  spaced\n\nout  " }));
  const parsed = parseTipsHistory(tips);
  const { latest } = parsed;
  assert.ok(latest.headline.startsWith("[31mBTC [0m h") && Array.from(latest.headline).length === 160);
  for (const text of allStrings(parsed)) assert.ok(!/[\p{Cc}\p{Cf}]|\s\s|^\s|\s$/u.test(text), JSON.stringify(text));
  assert.equal(Array.from(latest.summary).length, 600);
  assert.equal(latest.avoid.length, 6);
  assert.ok(latest.avoid.every((a) => Array.from(a.reason).length <= 200 && a.reason.startsWith("r e")));
  assert.equal(latest.watch.length, 6);
  assert.ok(latest.watch.every((w) => Array.from(w).length <= 200));
  assert.equal(latest.sources.length, 8);
  assert.equal(latest.setups.length, 6);
  assert.ok(latest.setups.every((s) => Array.from(s.thesis).length === 600 && s.risks === "" && s.invalidation === "spaced out"));
});

/** Code points that render as nothing or as a blank but are not format characters (security review, item 1). */
const BLANK_LOOKING = Object.freeze([
  ["U+3164 Hangul filler", "\u3164"],
  ["U+115F Hangul choseong filler", "\u115F"],
  ["U+1160 Hangul jungseong filler", "\u1160"],
  ["U+2800 braille blank", "\u2800"],
  ["U+034F combining grapheme joiner", "\u034F"],
  ...Array.from({ length: 16 }, (_, i) => [`U+FE0${i.toString(16).toUpperCase()} variation selector`, String.fromCodePoint(0xfe00 + i)]),
  ["U+E000 private use", "\uE000"],
  ["U+F8FF private use", "\uF8FF"],
  ["U+F0000 supplementary private use A", "\u{F0000}"],
  ["U+10FFFD supplementary private use B", "\u{10FFFD}"],
]);

test("blank-looking characters are stripped: Hangul fillers, braille blank, variation selectors, CGJ and private use", () => {
  for (const [name, ch] of BLANK_LOOKING) {
    assert.equal(cleanText(`B${ch}T${ch}C`, 20), "BTC", name);
    assert.equal(cleanText(ch.repeat(5), 20), "", `${name} alone is empty`);
  }
  assert.equal(cleanText("\u3164 \u2800 \uE000 BTC", 20), "BTC", "blanks between spaces collapse away");
});

test("combining marks are capped at 2 per base character, so a Zalgo headline stays one line", () => {
  const zalgo = `Z${"\u0301\u0336\u0352\u0489\u0310".repeat(12)}algo`;
  assert.equal(cleanText(zalgo, 160), "Z\u0301\u0336algo");
  assert.equal(cleanText("e\u0301 n\u0303 a\u0308\u0304", 20), "e\u0301 n\u0303 a\u0308\u0304", "real accents survive");
  assert.equal(cleanText(`${"\u0301".repeat(9)}x`, 20), "\u0301\u0301x");
  const tips = clone(TIPS);
  tips.briefs[0].headline = `B${"\u0301".repeat(500)}TC dumps`;
  tips.briefs[0].setups[0].thesis = `t${"\u0336".repeat(2000)}`;
  const { latest } = parseTipsHistory(tips);
  assert.equal(latest.headline, "B\u0301\u0301TC dumps");
  assert.equal(latest.setups[0].thesis, "t\u0336\u0336");
});

test("an oversized string is cut to max * 8 UTF-16 units before any cleaning, and the cap stays exact", () => {
  assert.equal(MARKET_TEXT_READ_FACTOR, 8);
  const max = MARKET_TEXT_LIMITS.thesis;
  const huge = cleanText("x".repeat(10_000_000), max);
  assert.equal(Array.from(huge).length, max);
  assert.ok(huge.endsWith("…"));
  const emoji = cleanText(`a${"😀".repeat(1_000_000)}`, 5);
  assert.equal(emoji, "a😀😀😀…", "a pair split by the cut leaves no lone surrogate");
  assert.equal(cleanText(`a${" ".repeat(max * 8)}b`, max), "a…", "text past the read limit is never read, and the cut is marked");
  assert.equal(cleanText(`a${" ".repeat(max * 8 - 2)}b`, max), "a b", "up to the limit, everything is read");
  assert.equal(cleanText("ㅤ".repeat(max * 8 + 1), max), "", "nothing visible stays empty, even when cut");
});

test("a required field that is empty after cleaning drops its item, as an empty headline does", () => {
  const blank = "\u3164\u2800\uFE0F\u034F\uE000";
  const tips = clone(TIPS);
  tips.briefs[0].headline = blank;
  tips.briefs[1].next12hChecklist = [blank, "kept"];
  tips.briefs[1].sourcesUsed = [blank, "CoinGecko Global"];
  tips.briefs[1].setups = [{ ...TIPS.briefs[1].setups[0], outcome: { status: blank, pnlPct: 1, realizedR: 1 }, thesis: blank }];
  const parsed = parseTipsHistory(tips);
  assert.equal(parsed.latest.generatedAt, TIPS.briefs[1].generatedAt, "the blank-headline brief is dropped");
  assert.deepEqual(parsed.latest.watch, ["kept"]);
  assert.deepEqual(parsed.latest.sources, ["CoinGecko Global"]);
  assert.equal(parsed.latest.setups[0].outcome, null);
  assert.equal(parsed.latest.setups[0].thesis, "", "optional setup text stays as an empty string");
  assert.equal(parseFearGreed({ data: [{ value: "8", value_classification: blank }] }), null);
});

test("numbers must be finite: NaN, Infinity, strings and objects become null, never a made-up value", () => {
  const tips = clone(TIPS);
  const [setup] = tips.briefs[0].setups;
  Object.assign(setup, { entryLow: Number.NaN, entryHigh: Infinity, stopLoss: "52500", tp1: null, tp2: { v: 1 }, riskReward: -Infinity, maxLeverage: true });
  tips.summary.winRatePct = Number.NaN;
  const parsed = parseTipsHistory(tips);
  const [out] = parsed.latest.setups;
  for (const key of ["entryLow", "entryHigh", "stopLoss", "tp1", "tp2", "riskReward", "maxLeverage"]) assert.equal(out[key], null, key);
  assert.equal(parsed.record.winRatePct, null);

  assert.deepEqual(parseGlobal({ data: { total_market_cap: { usd: Infinity }, market_cap_change_percentage_24h_usd: "3", market_cap_percentage: { btc: 52.1 } } }), { totalMarketCapUsd: null, marketCapChange24hPct: null, btcDominancePct: 52.1 });
  assert.deepEqual(parseCoins({ bitcoin: { usd: 1, usd_24h_change: Number.NaN }, ethereum: { usd: Infinity }, solana: { usd: "58" } }), [{ symbol: "BTC", priceUsd: 1, change24hPct: null }]);
});

test("a setup with a bad direction, symbol or conviction is dropped; good ones stay", () => {
  const tips = clone(TIPS);
  const good = TIPS.briefs[0].setups[0];
  tips.briefs[0].setups = [
    { ...good, direction: "BUY" },
    { ...good, direction: "long" },
    { ...good, symbol: "btc" },
    { ...good, symbol: "BTC/USDT" },
    { ...good, symbol: "<img src=x>" },
    { ...good, symbol: "A".repeat(13) },
    { ...good, conviction: 101 },
    { ...good, conviction: 72.5 },
    { ...good, conviction: "80" },
    null,
    "BTC LONG",
    { ...good, symbol: "1000PEPE", direction: "WAIT", conviction: 0 },
    { ...good, direction: "LONG", conviction: 100, outcome: { status: "\u0007won", pnlPct: 4.2, realizedR: Infinity, provider: "x" } },
  ];
  tips.briefs[0].avoidList = [{ symbol: "doge", reason: "lower case" }, { symbol: "ETH", reason: "kept" }, { reason: "no symbol" }];
  const { latest } = parseTipsHistory(tips);
  assert.deepEqual(latest.setups.map((s) => [s.symbol, s.direction, s.conviction]), [["1000PEPE", "WAIT", 0], ["BTC", "LONG", 100]]);
  assert.deepEqual(latest.setups[1].outcome, { status: "won", pnlPct: 4.2, realizedR: null });
  assert.deepEqual(latest.avoid, [{ symbol: "ETH", reason: "kept" }]);
});

test("off-shape sources are no data for their part, never a neutral stand-in", () => {
  for (const body of [null, [], "x", { data: [] }, { data: [{ value: "abc", value_classification: "Fear" }] }, { data: [{ value: "101", value_classification: "Greed" }] }, { data: [{ value: "50", value_classification: "" }] }, { data: [{ value: 50.5, value_classification: "Neutral" }] }]) {
    assert.equal(parseFearGreed(body), null, JSON.stringify(body));
  }
  assert.deepEqual(parseFearGreed({ data: [{ value: 50, value_classification: "Neutral" }] }), { value: 50, label: "Neutral" });
  for (const body of [null, { data: "x" }, { data: [] }, { data: {} }, { data: { total_market_cap: "1" } }]) assert.equal(parseGlobal(body), null, JSON.stringify(body));
  for (const body of [null, [], { bitcoin: { usd: 0 } }, { bitcoin: { usd: -5 } }, { dogecoin: { usd: 1 } }]) assert.equal(parseCoins(body), null, JSON.stringify(body));
  const tipsVariants = [
    null,
    { ...TIPS, version: 2 },
    { ...TIPS, briefs: "none" },
    { ...TIPS, updatedAt: "yesterday" },
    { ...TIPS, summary: undefined },
    { ...TIPS, summary: { ...TIPS.summary, totalTips: -1 } },
    { ...TIPS, summary: { ...TIPS.summary, openCount: 1.5 } },
  ];
  for (const body of tipsVariants) assert.equal(parseTipsHistory(body), null);
  const noBriefs = parseTipsHistory({ ...TIPS, briefs: [{ headline: "no dates" }, { ...TIPS.briefs[0], generatedAt: "3 Dec 2026" }] });
  assert.equal(noBriefs.latest, null);
  assert.deepEqual(noBriefs.earlier, []);
});

test("an off-shape or non-JSON answer leaves that part empty and is logged with its part and code only", async () => {
  const bodies = { tips: { version: 2 }, fearGreed: { data: [] }, global: { data: "nope" }, coins: { bitcoin: { usd: "1" } } };
  const { feed, logs } = harness((part) => (part === "tips" ? new Response("<html>not json</html>") : jsonResponse(bodies[part])));
  await feed.refresh();
  const view = feed.view();
  assert.equal(view.market, null);
  assert.equal(view.tips, null);
  assert.equal(view.refreshedAt, null);
  assert.equal(view.stale, false, "nothing older is being served");
  assert.deepEqual(logs.sort(), [
    "market feed: coins failed (off_shape)",
    "market feed: fearGreed failed (off_shape)",
    "market feed: global failed (off_shape)",
    "market feed: tips failed (not_json)",
  ]);
});

test("an upstream error status, an oversized body and a refused connection are failures with a code, and no body or URL is logged", async () => {
  const huge = "x".repeat(MARKET_SOURCES.fearGreed.maxBytes + 1);
  const { feed, logs } = harness((part) => {
    if (part === "tips") return new Response("secret body text", { status: 503 });
    if (part === "fearGreed") return new Response(JSON.stringify({ pad: huge }));
    if (part === "global") return new Response("{}", { headers: { "content-length": String(MARKET_SOURCES.global.maxBytes + 1) } });
    return refused();
  });
  await feed.refresh();
  assert.deepEqual(logs.sort(), [
    "market feed: coins failed (network)",
    "market feed: fearGreed failed (too_large)",
    "market feed: global failed (too_large)",
    "market feed: tips failed (http_503)",
  ]);
  assert.ok(!logs.join("\n").match(/https?:|secret body|githubusercontent|coingecko|alternative/));
});

test("an error status or a declared oversize body is cancelled unread, so the connection is let go", async () => {
  const cases = [
    ["http_503", { status: 503 }],
    ["too_large", { headers: { "content-length": String(MARKET_SOURCES.tips.maxBytes + 1) } }],
  ];
  for (const [code, init] of cases) {
    let cancelled = 0;
    let pulled = 0;
    const body = new ReadableStream({
      pull(controller) { pulled += 1; controller.enqueue(new TextEncoder().encode("{}")); },
      cancel() { cancelled += 1; },
    });
    const fetchImpl = async () => new Response(body, init);
    await assert.rejects(fetchMarketPart("tips", { fetchImpl, timeoutMs: 200 }), (e) => e.code === code);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(cancelled, 1, `${code}: the body is cancelled`);
    assert.ok(pulled <= 1, `${code}: the body is not read`);
  }
});

test("a hung fetch times out within the deadline, and so does a body that never arrives", async () => {
  const stalledBody = (_part, init) => new Response(new ReadableStream({ start(controller) { init.signal.addEventListener("abort", () => controller.error(init.signal.reason)); } }));
  for (const answer of [(_part, init) => untilAborted(init.signal), stalledBody]) {
    const { feed, logs } = harness(answer, { timeoutMs: 20 });
    const started = Date.now();
    await feed.refresh();
    assert.ok(Date.now() - started < 2_000, "refresh hung");
    assert.deepEqual(logs.sort(), ["coins", "fearGreed", "global", "tips"].map((p) => `market feed: ${p} failed (timeout)`));
    assert.equal(feed.view().market, null);
  }
});

test("after a failure the last good value per part is served with stale: true, then a good refresh clears it", async () => {
  let mode = "ok";
  const { feed, clock } = harness((part) => (mode === "ok" ? serve(GOOD)(part) : refused()));
  await feed.refresh();
  const good = feed.view();
  clock.advance(60_000);
  mode = "down";
  await feed.refresh();
  const stale = feed.view();
  assert.equal(stale.stale, true);
  assert.deepEqual(stale.market, good.market);
  assert.deepEqual(stale.tips, good.tips);
  assert.equal(stale.refreshedAt, good.refreshedAt, "refreshedAt is the last success");
  assert.equal(stale.nextRefreshAt, new Date(T0 + 60_000 + MARKET_RETRY_MS).toISOString(), "a failed attempt is retried sooner");
  clock.advance(60_000);
  mode = "ok";
  await feed.refresh();
  assert.equal(feed.view().stale, false);
  assert.equal(feed.view().refreshedAt, new Date(T0 + 120_000).toISOString());
});

test("each part fails on its own: the market down still serves tips, and tips down still serve the market", async () => {
  const marketDown = harness(serve({ tips: TIPS }));
  await marketDown.feed.refresh();
  const view = marketDown.feed.view();
  assert.equal(view.market, null);
  assert.equal(view.tips.latest.headline, TIPS.briefs[0].headline);
  assert.equal(view.stale, false);
  assert.equal(view.refreshedAt, new Date(T0).toISOString());

  const coinsOnly = harness(serve({ coins: COINS }));
  await coinsOnly.feed.refresh();
  const market = coinsOnly.feed.view().market;
  assert.equal(market.fearGreed, null);
  assert.equal(market.totalMarketCapUsd, null);
  assert.equal(market.coins.length, 3);
  assert.equal(coinsOnly.feed.view().tips, null);

  let tipsUp = true;
  const later = harness((part) => (part === "tips" && !tipsUp ? refused() : serve(GOOD)(part)));
  await later.feed.refresh();
  later.clock.advance(MARKET_REFRESH_MS);
  tipsUp = false;
  await later.feed.refresh();
  const mixed = later.feed.view();
  assert.equal(mixed.stale, true);
  assert.equal(mixed.tips.publishedAt, TIPS.updatedAt);
  assert.equal(mixed.market.asOf, new Date(T0 + MARKET_REFRESH_MS).toISOString(), "fresh market parts are as of the new fetch");
});

test("market.asOf is the oldest of the market parts it shows, so it never claims fresher data than it has", async () => {
  let fearGreedUp = true;
  const { feed, clock } = harness((part) => (part === "fearGreed" && !fearGreedUp ? refused() : serve(GOOD)(part)));
  await feed.refresh();
  clock.advance(MARKET_REFRESH_MS);
  fearGreedUp = false;
  await feed.refresh();
  assert.equal(feed.view().market.asOf, new Date(T0).toISOString());
  assert.deepEqual(feed.view().market.fearGreed, { value: 8, label: "Extreme Fear" });
});

test("expired follows the server clock against the kept expiresAt, with no new data needed", async () => {
  let up = true;
  const { feed, clock } = harness((part) => (up ? serve(GOOD)(part) : refused()));
  await feed.refresh();
  up = false;
  assert.equal(feed.view().tips.latest.expired, false);
  clock.advance(LATEST_EXPIRES - T0 - 1);
  assert.equal(feed.view().tips.latest.expired, false);
  await feed.idle();
  clock.advance(1);
  const view = feed.view();
  assert.equal(view.tips.latest.expired, true);
  assert.equal(view.tips.latest.expiresAt, TIPS.briefs[0].expiresAt);
  await feed.idle();
});

test("never two refreshes at once: refresh, the timer and a due request share the one in flight", async () => {
  const held = [];
  const { feed, clock, calls } = harness((part) => new Promise((resolve) => held.push(() => resolve(serve(GOOD)(part)))));
  const releaseAll = () => held.splice(0).forEach((release) => release());
  const stop = feed.start();
  const again = feed.refresh();
  feed.view();
  clock.advance(MARKET_TIPS_REFRESH_MS);
  feed.view();
  assert.equal(calls.length, 4, "only the boot refresh is running, however many ticks and requests come due");
  releaseAll();
  await again;
  assert.equal(calls.length, 4, "a tick that found a refresh running did nothing: no second fetch beside it");
  clock.advance(MARKET_TICK_MS);
  assert.deepEqual(partsOf(calls, 4), ["tips"], "what came due meanwhile is fetched by the next tick, once, and alone");
  feed.view();
  void feed.refresh();
  clock.advance(1);
  feed.view();
  assert.equal(calls.length, 5, "that refresh is shared too");
  releaseAll();
  await feed.idle();
  assert.equal(calls.length, 5);
  assert.equal(feed.view().stale, false);
  stop();
});

test("start refreshes everything once at boot, then checks what is due on one unref'd timer; stop clears it", async () => {
  const { feed, clock, calls } = harness(serve(GOOD));
  const stop = feed.start();
  await feed.idle();
  assert.deepEqual(partsOf(calls), ALL_PARTS);
  assert.equal(clock.pending(), 1, "one timer, not one per part");
  clock.advance(MARKET_TIPS_REFRESH_MS - 1);
  await feed.idle();
  assert.equal(calls.length, 4, "the ticks before the due time fetch nothing");
  clock.advance(1);
  await feed.idle();
  assert.deepEqual(partsOf(calls, 4), ["tips"], "the tick at the due time fetches only what is due");
  stop();
  assert.equal(clock.pending(), 0);

  let unref = 0;
  const handle = { unref: () => { unref += 1; } };
  const periods = [];
  const realish = { now: () => T0, setInterval: (_fn, ms) => { periods.push(ms); return handle; }, clearInterval: () => {} };
  const timed = harness(serve(GOOD), { clock: realish });
  timed.feed.start();
  await timed.feed.idle();
  assert.equal(unref, 1, "the timer never holds the process open");
  assert.deepEqual(periods, [MARKET_TICK_MS]);
});

test("after an off-cycle attempt the tips stay on their own due time: a retry at minute 45 means the next check at minute 75, not 90", async () => {
  let tipsUp = true;
  const { feed, clock, calls } = harness((part) => (part === "tips" && !tipsUp ? refused() : serve(GOOD)(part)));
  const stop = feed.start();
  await feed.idle();
  tipsUp = false;
  clock.advance(MARKET_TIPS_REFRESH_MS);
  await feed.idle();
  assert.equal(feed.view().stale, true, "the check at minute 30 failed");
  clock.advance(MARKET_RETRY_MS - MARKET_TICK_MS);
  await feed.idle();
  tipsUp = true;
  clock.advance(MARKET_TICK_MS);
  await feed.idle();
  assert.equal(feed.view().stale, false, "the timer alone retried the tips at minute 45, off the 30 min grid");
  const retriedAt = T0 + MARKET_TIPS_REFRESH_MS + MARKET_RETRY_MS;
  assert.equal(feed.view().refreshedAt, iso(retriedAt));
  assert.equal(feed.view().nextRefreshAt, iso(retriedAt + MARKET_TIPS_REFRESH_MS), "due at minute 75");
  const before = calls.length;
  clock.advance(MARKET_TIPS_REFRESH_MS - MARKET_TICK_MS);
  await feed.idle();
  assert.equal(calls.length, before, "a minute before the due time nothing is fetched (minute 60 passed without a fetch: it was not due)");
  clock.advance(MARKET_TICK_MS);
  await feed.idle();
  assert.deepEqual(partsOf(calls, before), ["tips"], "at minute 75 the tips are fetched, with no request to start it, not at minute 90");
  assert.equal(feed.view().refreshedAt, iso(retriedAt + MARKET_TIPS_REFRESH_MS));
  stop();
});

test("fresh tips reach the feed within the tips cadence, long before the market data is due", async () => {
  const bodies = { ...GOOD };
  const { feed, clock, calls } = harness(serve(bodies));
  const stop = feed.start();
  await feed.idle();
  assert.equal(feed.view().tips.latest.headline, TIPS.briefs[0].headline);
  bodies.tips = tipsWithNewBrief("Fresh brief");
  bodies.coins = { bitcoin: { usd: 99999, usd_24h_change: 1 } };
  clock.advance(MARKET_TIPS_REFRESH_MS);
  await feed.idle();
  assert.deepEqual(partsOf(calls, 4), ["tips"]);
  const view = feed.view();
  assert.equal(view.tips.latest.headline, "Fresh brief");
  assert.equal(view.tips.latest.generatedAt, iso(FRESH_BRIEF_AT));
  assert.equal(view.market.coins[0].priceUsd, 43587, "the market data waits for its own 4 h");
  assert.equal(view.market.asOf, iso(T0), "and says how old it is");
  assert.equal(view.refreshedAt, iso(T0 + MARKET_TIPS_REFRESH_MS));
  assert.equal(view.stale, false);
  stop();
});

test("the market data is fetched every 4 h, in the same attempt as the tips; in between, only the tips", async () => {
  const { feed, clock, calls } = harness(serve(GOOD));
  const stop = feed.start();
  await feed.idle();
  assert.deepEqual(partsOf(calls), ALL_PARTS);
  const rounds = MARKET_REFRESH_MS / MARKET_TIPS_REFRESH_MS;
  for (let round = 1; round <= rounds; round += 1) {
    const before = calls.length;
    clock.advance(MARKET_TIPS_REFRESH_MS);
    await feed.idle();
    assert.deepEqual(partsOf(calls, before), round === rounds ? ALL_PARTS : ["tips"], `round ${round}`);
  }
  assert.equal(feed.view().market.asOf, iso(T0 + MARKET_REFRESH_MS));
  stop();
});

test("nextRefreshAt is the sooner of the parts' due times: the tips' 30 min, not the market's 4 h", async () => {
  const { feed, clock } = harness(serve(GOOD));
  assert.equal(feed.view().nextRefreshAt, null, "nothing has been tried yet");
  await feed.idle();
  assert.equal(feed.view().nextRefreshAt, iso(T0 + MARKET_TIPS_REFRESH_MS));
  clock.advance(MARKET_TIPS_REFRESH_MS);
  feed.view();
  await feed.idle();
  assert.equal(feed.view().nextRefreshAt, iso(T0 + 2 * MARKET_TIPS_REFRESH_MS), "it moves with each tips refresh");
  assert.equal(feed.view().refreshedAt, iso(T0 + MARKET_TIPS_REFRESH_MS));
});

test("a failed tips fetch keeps the last good tips, says stale, retries only the tips after MARKET_RETRY_MS on its own, and leaves the market alone", async () => {
  let tipsUp = true;
  const { feed, clock, calls, logs } = harness((part) => (part === "tips" && !tipsUp ? new Response("secret body text", { status: 503 }) : serve(GOOD)(part)));
  const stop = feed.start();
  await feed.idle();
  const good = feed.view();
  tipsUp = false;
  clock.advance(MARKET_TIPS_REFRESH_MS);
  await feed.idle();
  assert.deepEqual(logs, ["market feed: tips failed (http_503)"]);
  const stale = feed.view();
  assert.equal(stale.stale, true);
  assert.deepEqual(stale.tips, good.tips, "the last good tips are still served");
  assert.deepEqual(stale.market, good.market);
  assert.equal(stale.refreshedAt, good.refreshedAt, "nothing succeeded in that attempt");
  assert.equal(stale.nextRefreshAt, iso(T0 + MARKET_TIPS_REFRESH_MS + MARKET_RETRY_MS), "a failed part is retried sooner than its cadence");

  const before = calls.length;
  clock.advance(MARKET_RETRY_MS - 1);
  feed.view();
  assert.equal(calls.length, before, "not due yet");
  clock.advance(1);
  await feed.idle();
  assert.deepEqual(partsOf(calls, before), ["tips"], "at the retry time the timer retries the failed part only, with no request");
  assert.equal(feed.view().stale, true);
  assert.equal(logs.length, 2);

  tipsUp = true;
  clock.advance(MARKET_RETRY_MS);
  await feed.idle();
  const healed = feed.view();
  assert.equal(healed.stale, false);
  assert.equal(healed.refreshedAt, iso(T0 + 2 * MARKET_TIPS_REFRESH_MS));
  assert.equal(healed.nextRefreshAt, iso(T0 + 3 * MARKET_TIPS_REFRESH_MS));
  assert.ok(!logs.join("\n").match(/https?:|secret body|githubusercontent/), "no URL or body is logged");
  stop();
});

test("a failed market part is retried on its own and says stale, while the tips keep their 30 min cadence", async () => {
  let coinsUp = true;
  const { feed, clock, calls, logs } = harness((part) => (part === "coins" && !coinsUp ? refused() : serve(GOOD)(part)));
  const stop = feed.start();
  await feed.idle();
  await runFor(feed, clock, MARKET_REFRESH_MS - MARKET_TIPS_REFRESH_MS);
  const before = calls.length;
  coinsUp = false;
  clock.advance(MARKET_TIPS_REFRESH_MS);
  await feed.idle();
  assert.deepEqual(partsOf(calls, before), ALL_PARTS, "the market is due, with the tips");
  assert.deepEqual(logs, ["market feed: coins failed (network)"]);
  const T4 = T0 + MARKET_REFRESH_MS;
  const stale = feed.view();
  assert.equal(stale.stale, true);
  assert.equal(stale.market.coins[0].priceUsd, 43587, "the last good coins are kept");
  assert.equal(stale.market.asOf, iso(T0), "asOf is the oldest of the parts shown: the coins, last fetched at boot");
  assert.equal(stale.refreshedAt, iso(T4), "the tips and the other market parts did succeed");
  assert.equal(stale.nextRefreshAt, iso(T4 + MARKET_RETRY_MS), "the failed coins come due before the tips' next 30 min");

  const afterFailure = calls.length;
  clock.advance(MARKET_RETRY_MS);
  await feed.idle();
  assert.deepEqual(partsOf(calls, afterFailure), ["coins"], "only the failed part is retried, by the timer");

  coinsUp = true;
  clock.advance(MARKET_RETRY_MS);
  await feed.idle();
  assert.equal(feed.view().stale, false);
  assert.equal(feed.view().market.asOf, iso(T4), "the coins heal in the tips' tick, so the oldest market part is now the 4 h attempt's");
  stop();
});

test("a request after nextRefreshAt starts one refresh of only the due parts in the background and is answered at once", async () => {
  let round = 1;
  const { feed, clock, calls } = harness((part) => serve(round === 1 ? GOOD : { ...GOOD, tips: tipsWithNewBrief("Fresh brief"), coins: { bitcoin: { usd: 99999, usd_24h_change: 1 } } })(part));
  assert.equal(feed.view().nextRefreshAt, null, "nothing has been tried yet");
  await feed.idle();
  assert.equal(calls.length, 4, "the first request starts the first refresh");
  clock.advance(MARKET_TIPS_REFRESH_MS - 1);
  feed.view();
  assert.equal(calls.length, 4, "not due yet");
  clock.advance(1);
  round = 2;
  const answered = feed.view();
  assert.equal(answered.tips.latest.headline, TIPS.briefs[0].headline, "answered with what it had");
  assert.deepEqual(partsOf(calls, 4), ["tips"], "the market parts are not due");
  feed.view();
  assert.equal(calls.length, 5, "the refresh in flight is shared");
  await feed.idle();
  assert.equal(feed.view().tips.latest.headline, "Fresh brief");
  assert.equal(feed.view().market.coins.length, 3, "the market data is untouched");

  clock.advance(MARKET_REFRESH_MS - MARKET_TIPS_REFRESH_MS);
  feed.view();
  await feed.idle();
  assert.deepEqual(partsOf(calls, 5), ALL_PARTS, "at 4 h the market is due too, in the same attempt");
  assert.deepEqual(feed.view().market.coins, [{ symbol: "BTC", priceUsd: 99999, change24hPct: 1 }]);
});

test("MARKET_FEED_ENABLED=0: nothing is fetched, no timer starts, and the empty shape carries the disclaimer", async () => {
  const { feed, clock, calls } = harness(serve(GOOD), { env: { MARKET_FEED_ENABLED: "0" } });
  feed.start();
  await feed.refresh();
  clock.advance(MARKET_REFRESH_MS * 2);
  assert.deepEqual(feed.view(), { refreshedAt: null, nextRefreshAt: null, stale: false, market: null, tips: null, disclaimer: MARKET_DISCLAIMER });
  assert.equal(calls.length, 0);
  assert.equal(clock.pending(), 0);
});

test("marketMaxAgeSeconds: a few minutes at most, and never past the latest tips' expiry", async () => {
  const { feed, clock } = harness(serve(GOOD));
  await feed.refresh();
  assert.equal(marketMaxAgeSeconds(feed.view(), clock.now()), MARKET_MAX_AGE_SECONDS);
  assert.ok(MARKET_MAX_AGE_SECONDS >= 60 && MARKET_MAX_AGE_SECONDS <= 600);
  clock.advance(LATEST_EXPIRES - T0 - 90_500);
  assert.equal(marketMaxAgeSeconds(feed.view(), clock.now()), 90);
  clock.advance(90_500);
  assert.equal(marketMaxAgeSeconds(feed.view(), clock.now()), MARKET_MAX_AGE_SECONDS, "already expired: nothing left to protect");
  await feed.idle();
  const empty = harness(serve({}));
  await empty.feed.refresh();
  assert.equal(marketMaxAgeSeconds(empty.feed.view(), T0), MARKET_MAX_AGE_SECONDS);
});
