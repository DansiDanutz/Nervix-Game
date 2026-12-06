/**
 * The Market Corner feed behind GET /market: free SemeOS trading tips and a
 * market summary, read by this server from four public sources (no keys) and
 * shared by every visitor. The browser never calls these hosts (connect-src
 * 'self'); nothing from a visitor's request reaches them.
 *
 * Refresh: once at boot (start), then every 4 h on an unref'd timer. A request
 * that arrives after nextRefreshAt, while no refresh is running, starts one in
 * the background and is answered at once with what the feed has. One refresh
 * runs at a time: the timer, a due request and refresh() share it. Each source
 * is one part with its own last good value; a failed part keeps that value and
 * the answer says stale: true. After a failed attempt the next is due in
 * MARKET_RETRY_MS instead of 4 h, so a boot with the network down recovers.
 *
 * Every fetch runs under withDeadline (upstream-deadline.mjs), follows no
 * redirect and reads at most the source's maxBytes. Failures are logged as the
 * part name and an error code only: never a URL or a response body.
 * Sanitising is in market-sanitize.mjs.
 *
 * Configuration (validated at startup; an invalid value stops the server and
 * the error names the variable only): MARKET_FEED_ENABLED (default 1; 0 turns
 * every fetch off), and MARKET_TIPS_URL, MARKET_FEAR_GREED_URL,
 * MARKET_GLOBAL_URL, MARKET_COINS_URL, each an https URL on its source's host.
 */

import { every, REAL_CLOCK } from "./presence-config.mjs";
import { isAbort, UpstreamTimeoutError, withDeadline } from "./upstream-deadline.mjs";
import { parseCoins, parseFearGreed, parseGlobal, parseTipsHistory } from "./market-sanitize.mjs";

const MINUTE_MS = 60_000;
const KIB = 1024;

export const MARKET_REFRESH_MS = 4 * 60 * MINUTE_MS;
export const MARKET_RETRY_MS = 15 * MINUTE_MS;
export const MARKET_FETCH_TIMEOUT_MS = 8_000;
/** How long a browser may keep one answer; never past the latest tips' expiry (marketMaxAgeSeconds). */
export const MARKET_MAX_AGE_SECONDS = 300;
export const MARKET_USER_AGENT = "nervix-world-server";
export const MARKET_FEED_ENABLED_ENV = "MARKET_FEED_ENABLED";
export const MARKET_DISCLAIMER =
  "Free market notes for learning, written by SemeOS. Not financial advice: trading with leverage can lose more than you put in. Do your own research.";

/** The four parts: fixed URL, the env override and the only host it may name, the body cap and the parser. */
export const MARKET_SOURCES = Object.freeze({
  tips: Object.freeze({
    url: "https://raw.githubusercontent.com/DansiDanutz/DansLab/data/trading-tips/trading-tips-history.json",
    env: "MARKET_TIPS_URL",
    host: "raw.githubusercontent.com",
    maxBytes: 4 * KIB * KIB,
    parse: parseTipsHistory,
  }),
  fearGreed: Object.freeze({
    url: "https://api.alternative.me/fng/?limit=1",
    env: "MARKET_FEAR_GREED_URL",
    host: "api.alternative.me",
    maxBytes: 64 * KIB,
    parse: parseFearGreed,
  }),
  global: Object.freeze({
    url: "https://api.coingecko.com/api/v3/global",
    env: "MARKET_GLOBAL_URL",
    host: "api.coingecko.com",
    maxBytes: 64 * KIB,
    parse: parseGlobal,
  }),
  coins: Object.freeze({
    url: "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd&include_24hr_change=true",
    env: "MARKET_COINS_URL",
    host: "api.coingecko.com",
    maxBytes: 64 * KIB,
    parse: parseCoins,
  }),
});

const PARTS = Object.freeze(Object.keys(MARKET_SOURCES));
const MARKET_PARTS = Object.freeze(["fearGreed", "global", "coins"]);
const SAFE_CODE = /^[\w:-]{1,40}$/;

export class MarketFeedConfigError extends Error {
  constructor(problems) {
    super(`invalid market feed config: ${problems.join("; ")}`);
    this.name = "MarketFeedConfigError";
  }
}

/** A failed fetch with a short code (http_503, too_large, not_json, off_shape, network, ...); never a URL or body. */
export class MarketFetchError extends Error {
  constructor(code) {
    super(`market source failed: ${code}`);
    this.name = "MarketFetchError";
    this.code = code;
  }
}

function readEnabled(env, problems) {
  const raw = String(env?.[MARKET_FEED_ENABLED_ENV] ?? "").trim();
  if (raw === "" || raw === "1") return true;
  if (raw === "0") return false;
  problems.push(`${MARKET_FEED_ENABLED_ENV} must be 0 or 1`);
  return false;
}

function readUrl(env, { url, env: name, host }, problems) {
  const raw = String(env?.[name] ?? "").trim();
  if (raw === "") return url;
  const parsed = URL.canParse(raw) ? new URL(raw) : null;
  const allowed = parsed?.protocol === "https:" && parsed.hostname === host && parsed.port === "" && parsed.username === "" && parsed.password === "";
  if (allowed) return parsed.href;
  problems.push(`${name} must be an https URL on ${host}`);
  return url;
}

/** { enabled, urls: { tips, fearGreed, global, coins } }; throws MarketFeedConfigError naming each bad variable. */
export function loadMarketFeedConfig(env = process.env) {
  const problems = [];
  const enabled = readEnabled(env, problems);
  const urls = Object.freeze(Object.fromEntries(PARTS.map((part) => [part, readUrl(env, MARKET_SOURCES[part], problems)])));
  if (problems.length > 0) throw new MarketFeedConfigError(problems);
  return Object.freeze({ enabled, urls });
}

/** Test runs (NODE_ENV=test) never reach the network unless a test injects a fetch. */
export const offlineFetch = async () => {
  throw new MarketFetchError("offline");
};

/** Lets go of a body that will not be read, so its connection is released instead of left streaming. */
const discardBody = (res) => {
  res.body?.cancel?.().catch(() => {});
};

/** The body as text, refusing more than `maxBytes` before it is all held. */
async function readCapped(res, maxBytes) {
  if (Number(res.headers?.get?.("content-length")) > maxBytes) {
    discardBody(res);
    throw new MarketFetchError("too_large");
  }
  const reader = res.body?.getReader?.();
  if (!reader) {
    const text = await res.text();
    if (Buffer.byteLength(text) > maxBytes) throw new MarketFetchError("too_large");
    return text;
  }
  const chunks = [];
  let size = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    size += next.value.byteLength;
    if (size > maxBytes) {
      reader.cancel().catch(() => {});
      throw new MarketFetchError("too_large");
    }
    chunks.push(next.value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** A refused connection keeps only its cause's error code (ENOTFOUND, ECONNREFUSED, ...). */
const networkError = (error) => new MarketFetchError(SAFE_CODE.test(error?.cause?.code ?? "") ? error.cause.code : "network");

/** One part, fetched and parsed under the deadline; rejects with UpstreamTimeoutError or MarketFetchError. */
export async function fetchMarketPart(part, { url = MARKET_SOURCES[part].url, fetchImpl = globalThis.fetch, timeoutMs = MARKET_FETCH_TIMEOUT_MS } = {}) {
  const { maxBytes, parse } = MARKET_SOURCES[part];
  return withDeadline(timeoutMs, () => new UpstreamTimeoutError(`market ${part}`), async (signal) => {
    const init = { headers: { accept: "application/json", "user-agent": MARKET_USER_AGENT }, redirect: "error", signal };
    const res = await fetchImpl(url, init).catch((error) => {
      throw isAbort(error) ? error : networkError(error);
    });
    if (!res.ok) {
      discardBody(res);
      throw new MarketFetchError(`http_${Number(res.status)}`);
    }
    const text = await readCapped(res, maxBytes);
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new MarketFetchError("not_json");
    }
    const parsed = parse(body);
    if (parsed === null) throw new MarketFetchError("off_shape");
    return parsed;
  });
}

const failureCode = (error) => (SAFE_CODE.test(error?.code ?? "") ? error.code : "error");
const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());
const EMPTY_PART = Object.freeze({ value: null, at: null, failed: false });

/** A part after one attempt: the new value, or the last good one marked failed. */
const settlePart = (previous, result, at) =>
  result.status === "fulfilled" ? Object.freeze({ value: result.value, at, failed: false }) : Object.freeze({ ...previous, failed: true });

function marketView(parts) {
  const present = MARKET_PARTS.filter((part) => parts[part].value !== null);
  if (present.length === 0) return null;
  const global = parts.global.value;
  return Object.freeze({
    asOf: iso(Math.min(...present.map((part) => parts[part].at))),
    fearGreed: parts.fearGreed.value,
    totalMarketCapUsd: global?.totalMarketCapUsd ?? null,
    marketCapChange24hPct: global?.marketCapChange24hPct ?? null,
    btcDominancePct: global?.btcDominancePct ?? null,
    coins: parts.coins.value ?? Object.freeze([]),
  });
}

function tipsView(tips, now) {
  if (!tips?.latest) return tips;
  const { generatedAt, expiresAt, ...rest } = tips.latest;
  const latest = Object.freeze({ generatedAt, expiresAt, expired: now >= Date.parse(expiresAt), ...rest });
  return Object.freeze({ ...tips, latest });
}

/** Seconds a browser may keep `view`: MARKET_MAX_AGE_SECONDS, cut short so current tips are never shown past expiresAt. */
export function marketMaxAgeSeconds(view, now) {
  const latest = view?.tips?.latest;
  if (!latest || latest.expired) return MARKET_MAX_AGE_SECONDS;
  const left = Math.floor((Date.parse(latest.expiresAt) - now) / 1000);
  return Math.max(0, Math.min(MARKET_MAX_AGE_SECONDS, left));
}

const defaultLog = (line) => console.warn(line);

/**
 * { view, refresh, idle, start }. `view()` is GET /market's body; `start()`
 * refreshes now and every 4 h and returns the stop function; `refresh()`
 * returns the running refresh (it never rejects); `idle()` settles when none runs.
 */
export function createMarketFeed({
  config = loadMarketFeedConfig(),
  fetchImpl = globalThis.fetch,
  clock = REAL_CLOCK,
  timeoutMs = MARKET_FETCH_TIMEOUT_MS,
  log = defaultLog,
} = {}) {
  let parts = Object.freeze(Object.fromEntries(PARTS.map((part) => [part, EMPTY_PART])));
  let refreshedAt = null; // last attempt in which any part succeeded (ms)
  let nextRefreshAt = null; // null until the first attempt: due now
  let inflight = null;

  async function attempt() {
    const results = await Promise.allSettled(PARTS.map((part) => fetchMarketPart(part, { url: config.urls[part], fetchImpl, timeoutMs })));
    const at = clock.now();
    parts = Object.freeze(Object.fromEntries(PARTS.map((part, i) => [part, settlePart(parts[part], results[i], at)])));
    results.forEach((result, i) => {
      if (result.status === "rejected") log(`market feed: ${PARTS[i]} failed (${failureCode(result.reason)})`);
    });
    const failures = results.filter((result) => result.status === "rejected").length;
    if (failures < PARTS.length) refreshedAt = at;
    nextRefreshAt = at + (failures === 0 ? MARKET_REFRESH_MS : MARKET_RETRY_MS);
  }

  function refresh() {
    if (!config.enabled) return Promise.resolve();
    inflight ??= attempt()
      .catch((error) => {
        nextRefreshAt = clock.now() + MARKET_RETRY_MS;
        log(`market feed: refresh failed (${failureCode(error)})`);
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  function view() {
    const now = clock.now();
    if (config.enabled && !inflight && (nextRefreshAt === null || now >= nextRefreshAt)) void refresh();
    const stale = PARTS.some((part) => parts[part].failed && parts[part].value !== null);
    return Object.freeze({
      refreshedAt: iso(refreshedAt),
      nextRefreshAt: iso(nextRefreshAt),
      stale,
      market: marketView(parts),
      tips: tipsView(parts.tips.value, now),
      disclaimer: MARKET_DISCLAIMER,
    });
  }

  function start() {
    if (!config.enabled) return () => {};
    void refresh();
    return every(clock, MARKET_REFRESH_MS, () => void refresh());
  }

  return Object.freeze({ view, refresh, idle: () => inflight ?? Promise.resolve(), start });
}
