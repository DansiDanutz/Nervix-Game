/**
 * Sanitising for the Market Corner feed (GET /market; market-feed.mjs fetches).
 *
 * Every upstream body is untrusted outside text shown to everyone, so each
 * parser copies only the fields the spec lists, by name, into new frozen
 * objects: text has control and invisible characters stripped, piles of
 * combining marks cut to two, whitespace collapsed and its length capped; lists are capped; numbers must be finite or
 * become null; symbols are [A-Z0-9]{1,12}; directions are LONG, SHORT or WAIT;
 * conviction is an integer from 0 to 100. Anything else in the body (the
 * owner-facing samanthaBriefing, provider and model names, ids) is never read.
 *
 * Each parser returns null when the body does not have the expected shape, so
 * that part is "no data", never a made-up neutral value. A setup, avoid entry
 * or brief that fails its own checks is dropped and the rest are kept.
 */

/** Longest text kept, in code points (the spec's caps; the rest are short labels). */
export const MARKET_TEXT_LIMITS = Object.freeze({
  headline: 160,
  summary: 600,
  zmarty: 600,
  thesis: 600,
  invalidation: 600,
  risks: 600,
  reason: 200,
  watch: 200,
  symbol: 12,
  source: 80,
  regime: 40,
  timeframe: 20,
  label: 40,
  status: 40,
});

/**
 * A string longer than max * this many UTF-16 units is cut to that length
 * before any cleaning, so an oversized upstream string costs O(max), not
 * O(its length). Generous for whitespace and marks; a cut is marked with "…".
 */
export const MARKET_TEXT_READ_FACTOR = 8;

/** Most entries kept per list. */
export const MARKET_COUNT_LIMITS = Object.freeze({ setups: 6, avoid: 6, watch: 6, sources: 8, earlier: 3 });

/** The tips' publisher as shown; the upstream `source` text is not passed on. */
export const TIPS_SOURCE = "SemeOS Trading Commander";
export const TIPS_HISTORY_VERSION = 1;

const L = MARKET_TEXT_LIMITS;
const C = MARKET_COUNT_LIMITS;
const DIRECTIONS = Object.freeze(["LONG", "SHORT", "WAIT"]);
const SYMBOL = /^[A-Z0-9]{1,12}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
const FEAR_GREED_DIGITS = /^\d{1,3}$/;
const PERCENT_MAX = 100;
/** Control characters (C0, DEL, C1) become a space, so words they separated stay apart. */
const CONTROL = /\p{Cc}/gu;
/**
 * Removed outright: format characters (bidi overrides, zero-width), lone
 * surrogates, private use, and characters that draw nothing or a blank but are
 * not format characters: the Hangul fillers (U+115F, U+1160, U+3164, U+FFA0),
 * the braille blank (U+2800), the combining grapheme joiner (U+034F), the
 * Khmer inherent vowels (U+17B4, U+17B5), the Mongolian variation selectors
 * and every variation selector (U+FE00-U+FE0F, U+E0100-U+E01EF).
 */
const INVISIBLE = /[\p{Cf}\p{Cs}\p{Co}\u115F\u1160\u3164\uFFA0\u2800\u034F\u17B4\u17B5\u180B-\u180D\u180F\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu;
/** At most this many combining marks follow a character; a longer pile (Zalgo text) keeps its first ones. */
export const MAX_COMBINING_MARKS = 2;
const MARK_PILE = new RegExp(`(\\p{M}{${MAX_COMBINING_MARKS}})\\p{M}+`, "gu");
const WHITESPACE = /\s+/gu;
const ELLIPSIS = "…";
/** CoinGecko ids, in display order, and the symbol each is shown as. */
const COINS = Object.freeze([["bitcoin", "BTC"], ["ethereum", "ETH"], ["solana", "SOL"]]);

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
const percentInt = (value) => (Number.isInteger(value) && value >= 0 && value <= PERCENT_MAX ? value : null);

/** One line of plain text of at most `max` code points; "" for anything that is not a string. */
export function cleanText(value, max) {
  if (typeof value !== "string") return "";
  const readLimit = max * MARKET_TEXT_READ_FACTOR;
  const cut = value.length > readLimit;
  // A cut through a surrogate pair leaves a lone surrogate, which INVISIBLE removes.
  const head = cut ? value.slice(0, readLimit) : value;
  const flat = head.replace(INVISIBLE, "").replace(CONTROL, " ").replace(MARK_PILE, "$1").replace(WHITESPACE, " ").trim();
  if (flat === "") return "";
  const chars = Array.from(flat);
  if (!cut && chars.length <= max) return flat;
  return `${chars.slice(0, max - 1).join("").trimEnd()}${ELLIPSIS}`;
}

const cleanSymbol = (value) => (typeof value === "string" && SYMBOL.test(value) ? value : null);

/** A strict ISO 8601 instant, normalised to toISOString(); null otherwise. */
function isoTime(value) {
  if (typeof value !== "string" || !ISO_TIME.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Up to `max` entries of `value` that `parse` accepts (it returns null to drop one). */
const list = (value, parse, max) => Object.freeze((Array.isArray(value) ? value : []).map(parse).filter((v) => v !== null).slice(0, max));

const textItem = (max) => (value) => cleanText(value, max) || null;

function parseOutcome(raw) {
  if (!isObject(raw)) return null;
  const status = cleanText(raw.status, L.status);
  if (!status) return null;
  return Object.freeze({ status, pnlPct: finite(raw.pnlPct), realizedR: finite(raw.realizedR) });
}

function parseSetup(raw) {
  if (!isObject(raw)) return null;
  const symbol = cleanSymbol(raw.symbol);
  const direction = DIRECTIONS.includes(raw.direction) ? raw.direction : null;
  const conviction = percentInt(raw.conviction);
  if (!symbol || !direction || conviction === null) return null;
  return Object.freeze({
    symbol,
    direction,
    conviction,
    timeframe: cleanText(raw.timeframe, L.timeframe),
    entryLow: finite(raw.entryLow),
    entryHigh: finite(raw.entryHigh),
    stopLoss: finite(raw.stopLoss),
    tp1: finite(raw.tp1),
    tp2: finite(raw.tp2),
    riskReward: finite(raw.riskReward),
    maxLeverage: finite(raw.maxLeverage),
    thesis: cleanText(raw.thesis, L.thesis),
    invalidation: cleanText(raw.invalidation, L.invalidation),
    risks: cleanText(raw.risks, L.risks),
    outcome: parseOutcome(raw.outcome),
  });
}

function parseAvoid(raw) {
  const symbol = isObject(raw) ? cleanSymbol(raw.symbol) : null;
  return symbol ? Object.freeze({ symbol, reason: cleanText(raw.reason, L.reason) }) : null;
}

/** The fields every brief needs (dated, with a headline), or null; `raw` stays for the latest brief's detail. */
function briefHead(raw) {
  if (!isObject(raw)) return null;
  const generatedAt = isoTime(raw.generatedAt);
  const expiresAt = isoTime(raw.expiresAt);
  const headline = cleanText(raw.headline, L.headline);
  if (!generatedAt || !expiresAt || !headline) return null;
  return { raw, generatedAt, expiresAt, headline, regime: cleanText(raw.marketRegime, L.regime) };
}

/** The latest brief in full. `expired` is not stored: the feed computes it from its clock on every read. */
function latestBrief({ raw, generatedAt, expiresAt, headline, regime }) {
  return Object.freeze({
    generatedAt,
    expiresAt,
    headline,
    regime,
    summary: cleanText(raw.macroSummary, L.summary),
    zmarty: cleanText(raw.zmartySynthesis, L.zmarty),
    avoid: list(raw.avoidList, parseAvoid, C.avoid),
    watch: list(raw.next12hChecklist, textItem(L.watch), C.watch),
    sources: list(raw.sourcesUsed, textItem(L.source), C.sources),
    setups: list(raw.setups, parseSetup, C.setups),
  });
}

function parseRecord(raw) {
  if (!isObject(raw)) return null;
  const totalTips = count(raw.totalTips);
  const resolvedCount = count(raw.resolvedCount);
  const openCount = count(raw.openCount);
  if (totalTips === null || resolvedCount === null || openCount === null) return null;
  return Object.freeze({ totalTips, resolvedCount, openCount, winRatePct: finite(raw.winRatePct) });
}

/** The SemeOS tips history (version 1) as GET /market's `tips`, without `latest.expired`; null when off-shape. */
export function parseTipsHistory(body) {
  if (!isObject(body) || body.version !== TIPS_HISTORY_VERSION || !Array.isArray(body.briefs)) return null;
  const publishedAt = isoTime(body.updatedAt);
  const record = parseRecord(body.summary);
  if (!publishedAt || !record) return null;
  const briefs = body.briefs.map(briefHead).filter(Boolean).sort((a, b) => Date.parse(b.generatedAt) - Date.parse(a.generatedAt));
  const [latest, ...rest] = briefs;
  return Object.freeze({
    source: TIPS_SOURCE,
    publishedAt,
    latest: latest ? latestBrief(latest) : null,
    earlier: Object.freeze(rest.slice(0, C.earlier).map(({ generatedAt, headline, regime }) => Object.freeze({ generatedAt, headline, regime }))),
    record,
  });
}

/** alternative.me: { value 0-100, label }; the value arrives as a string of digits. Null when off-shape. */
export function parseFearGreed(body) {
  const entry = isObject(body) && Array.isArray(body.data) ? body.data[0] : null;
  if (!isObject(entry)) return null;
  const digits = typeof entry.value === "string" && FEAR_GREED_DIGITS.test(entry.value) ? Number(entry.value) : entry.value;
  const value = percentInt(digits);
  const label = cleanText(entry.value_classification, L.label);
  return value === null || !label ? null : Object.freeze({ value, label });
}

/** CoinGecko /global: total cap, its 24 h change and BTC dominance; null when none of them is a finite number. */
export function parseGlobal(body) {
  const data = isObject(body) && isObject(body.data) ? body.data : null;
  if (!data) return null;
  const totalMarketCapUsd = isObject(data.total_market_cap) ? finite(data.total_market_cap.usd) : null;
  const marketCapChange24hPct = finite(data.market_cap_change_percentage_24h_usd);
  const btcDominancePct = isObject(data.market_cap_percentage) ? finite(data.market_cap_percentage.btc) : null;
  if (totalMarketCapUsd === null && marketCapChange24hPct === null && btcDominancePct === null) return null;
  return Object.freeze({ totalMarketCapUsd, marketCapChange24hPct, btcDominancePct });
}

/** CoinGecko /simple/price: BTC, ETH and SOL with a positive finite price; null when none has one. */
export function parseCoins(body) {
  if (!isObject(body)) return null;
  const coins = COINS.flatMap(([id, symbol]) => {
    const quote = Object.hasOwn(body, id) && isObject(body[id]) ? body[id] : null;
    const priceUsd = quote ? finite(quote.usd) : null;
    if (priceUsd === null || priceUsd <= 0) return [];
    return [Object.freeze({ symbol, priceUsd, change24hPct: finite(quote.usd_24h_change) })];
  });
  return coins.length > 0 ? Object.freeze(coins) : null;
}
