/**
 * The Market Corner's notes: GET /market (server/src/routes/market.mjs) serves SemeOS's free tips,
 * Fear & Greed and the BTC, ETH and SOL prices, refreshed every few hours. The server cleans and caps
 * everything, and the client trusts nothing either: only the known fields pass, text is cleaned and
 * capped to the contract's limits (shared/contracts/market-room.json), numbers must be finite, and
 * a part that is off-shape is null ("no data"), never a made-up neutral value. The views render it
 * as text only. No runtime imports: unit-tested with Node type stripping.
 */
import type { Call } from "./http";
import type { MarketLimits } from "../../world/marketRoom";

export type MarketDirection = "LONG" | "SHORT" | "WAIT";

export interface MarketCoin {
  readonly symbol: string;
  readonly priceUsd: number;
  readonly change24hPct: number | null;
}

export interface MarketSnapshot {
  readonly asOf: string;
  readonly fearGreed: { readonly value: number; readonly label: string } | null;
  readonly totalMarketCapUsd: number | null;
  readonly marketCapChange24hPct: number | null;
  readonly btcDominancePct: number | null;
  readonly coins: readonly MarketCoin[];
}

export interface MarketOutcome {
  readonly status: string;
  readonly pnlPct: number | null;
  readonly realizedR: number | null;
}

export interface MarketSetup {
  readonly symbol: string;
  readonly direction: MarketDirection;
  readonly conviction: number | null;
  readonly timeframe: string;
  readonly entryLow: number | null;
  readonly entryHigh: number | null;
  readonly stopLoss: number | null;
  readonly tp1: number | null;
  readonly tp2: number | null;
  readonly riskReward: number | null;
  readonly maxLeverage: number | null;
  readonly thesis: string;
  readonly invalidation: string;
  readonly risks: string;
  readonly outcome: MarketOutcome | null;
}

export interface MarketAvoid {
  readonly symbol: string;
  readonly reason: string;
}

export interface MarketBrief {
  readonly generatedAt: string;
  readonly expiresAt: string;
  /** The server's verdict against its own clock; the views also check the reader's clock. */
  readonly expired: boolean;
  readonly headline: string;
  readonly regime: string;
  readonly summary: string;
  readonly zmarty: string;
  readonly avoid: readonly MarketAvoid[];
  readonly watch: readonly string[];
  readonly sources: readonly string[];
  readonly setups: readonly MarketSetup[];
}

export interface MarketEarlier {
  readonly generatedAt: string;
  readonly headline: string;
  readonly regime: string;
}

export interface MarketRecord {
  readonly totalTips: number;
  readonly resolvedCount: number;
  readonly openCount: number;
  readonly winRatePct: number | null;
}

export interface MarketTips {
  readonly source: string;
  readonly publishedAt: string;
  readonly latest: MarketBrief | null;
  readonly earlier: readonly MarketEarlier[];
  readonly record: MarketRecord | null;
}

export interface MarketFeed {
  readonly refreshedAt: string | null;
  readonly nextRefreshAt: string | null;
  /** True when the last refresh failed and older data is served. */
  readonly stale: boolean;
  readonly market: MarketSnapshot | null;
  readonly tips: MarketTips | null;
}

type Obj = Record<string, unknown>;

const PERCENT_MAX = 100;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
// Control characters, bidi embeddings/overrides/isolates, zero-width marks and the BOM.
const UNSAFE = /[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁠-⁩﻿]/gu;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const within = (v: unknown, min: number, max: number): number | null => {
  const n = finite(v);
  return n !== null && n >= min && n <= max ? n : null;
};
const count = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
const positive = (v: unknown): number | null => {
  const n = finite(v);
  return n !== null && n > 0 ? n : null;
};
const instant = (v: unknown): string | null => (typeof v === "string" && ISO_INSTANT.test(v) && Number.isFinite(Date.parse(v)) ? v : null);

/** Text safe to show: NFC, no control/bidi/zero-width characters, single spaces, at most `max` code points. */
export function cleanMarketText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.normalize("NFC").replace(UNSAFE, " ").replace(/\s+/gu, " ").trim();
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join("");
}

/** A list capped at `max`, keeping the items that parse; null when it is not a list at all. */
function list<T>(raw: unknown, max: number, item: (v: unknown) => T | null): readonly T[] | null {
  if (!Array.isArray(raw)) return null;
  const kept = raw.map(item).filter((v): v is T => v !== null);
  return Object.freeze(kept.slice(0, max));
}

const symbolOf = (v: unknown, L: MarketLimits): string | null => (typeof v === "string" && L.symbol.test(v) ? v : null);

function parseFearGreed(raw: unknown, L: MarketLimits) {
  if (!isObj(raw)) return null;
  const value = Number.isInteger(raw.value) ? within(raw.value, L.scoreRange[0], L.scoreRange[1]) : null;
  const label = cleanMarketText(raw.label, L.text.fear_greed_label);
  return value !== null && label ? Object.freeze({ value, label }) : null;
}

function parseCoins(raw: unknown, L: MarketLimits): readonly MarketCoin[] | null {
  const coins = list(raw, Number.MAX_SAFE_INTEGER, (v): MarketCoin | null => {
    if (!isObj(v) || typeof v.symbol !== "string" || !L.coins.includes(v.symbol)) return null;
    const priceUsd = positive(v.priceUsd);
    return priceUsd === null ? null : Object.freeze({ symbol: v.symbol, priceUsd, change24hPct: finite(v.change24hPct) });
  });
  if (!coins) return null;
  const firstOf = L.coins.map((symbol) => coins.find((c) => c.symbol === symbol)).filter((c): c is MarketCoin => c !== undefined);
  return Object.freeze(firstOf);
}

function parseSnapshot(raw: unknown, L: MarketLimits): MarketSnapshot | null {
  if (!isObj(raw)) return null;
  const asOf = instant(raw.asOf);
  const coins = parseCoins(raw.coins, L);
  if (!asOf || !coins) return null;
  const cap = finite(raw.totalMarketCapUsd);
  return Object.freeze({
    asOf,
    fearGreed: parseFearGreed(raw.fearGreed, L),
    totalMarketCapUsd: cap !== null && cap >= 0 ? cap : null,
    marketCapChange24hPct: finite(raw.marketCapChange24hPct),
    btcDominancePct: within(raw.btcDominancePct, 0, PERCENT_MAX),
    coins,
  });
}

function parseOutcome(raw: unknown, L: MarketLimits): MarketOutcome | null {
  if (!isObj(raw)) return null;
  const status = cleanMarketText(raw.status, L.text.outcome_status);
  return status ? Object.freeze({ status, pnlPct: finite(raw.pnlPct), realizedR: finite(raw.realizedR) }) : null;
}

function parseSetup(raw: unknown, L: MarketLimits): MarketSetup | null {
  if (!isObj(raw)) return null;
  const symbol = symbolOf(raw.symbol, L);
  const direction = typeof raw.direction === "string" && L.directions.includes(raw.direction) ? (raw.direction as MarketDirection) : null;
  const timeframe = cleanMarketText(raw.timeframe, L.text.timeframe);
  const thesis = cleanMarketText(raw.thesis, L.text.thesis);
  const invalidation = cleanMarketText(raw.invalidation, L.text.invalidation);
  const risks = cleanMarketText(raw.risks, L.text.risks);
  if (!symbol || !direction || timeframe === null || thesis === null || invalidation === null || risks === null) return null;
  return Object.freeze({
    symbol,
    direction,
    conviction: Number.isInteger(raw.conviction) ? within(raw.conviction, L.scoreRange[0], L.scoreRange[1]) : null,
    timeframe,
    entryLow: positive(raw.entryLow),
    entryHigh: positive(raw.entryHigh),
    stopLoss: positive(raw.stopLoss),
    tp1: positive(raw.tp1),
    tp2: positive(raw.tp2),
    riskReward: positive(raw.riskReward),
    maxLeverage: positive(raw.maxLeverage),
    thesis,
    invalidation,
    risks,
    outcome: parseOutcome(raw.outcome, L),
  });
}

function parseAvoid(raw: unknown, L: MarketLimits): MarketAvoid | null {
  if (!isObj(raw)) return null;
  const symbol = symbolOf(raw.symbol, L);
  const reason = cleanMarketText(raw.reason, L.text.reason);
  return symbol && reason !== null ? Object.freeze({ symbol, reason }) : null;
}

const nonEmpty = (raw: unknown, max: number): string | null => cleanMarketText(raw, max) || null;

function parseBrief(raw: unknown, L: MarketLimits): MarketBrief | null {
  if (!isObj(raw)) return null;
  const generatedAt = instant(raw.generatedAt);
  const expiresAt = instant(raw.expiresAt);
  const headline = nonEmpty(raw.headline, L.text.headline);
  const regime = cleanMarketText(raw.regime, L.text.regime);
  const summary = cleanMarketText(raw.summary, L.text.summary);
  const zmarty = cleanMarketText(raw.zmarty, L.text.zmarty);
  const avoid = list(raw.avoid, L.lists.avoid, (v) => parseAvoid(v, L));
  const watch = list(raw.watch, L.lists.watch, (v) => nonEmpty(v, L.text.watch));
  const sources = list(raw.sources, L.lists.sources, (v) => nonEmpty(v, L.text.source));
  const setups = list(raw.setups, L.lists.setups, (v) => parseSetup(v, L));
  if (!generatedAt || !expiresAt || typeof raw.expired !== "boolean" || !headline) return null;
  if (regime === null || summary === null || zmarty === null || !avoid || !watch || !sources || !setups) return null;
  return Object.freeze({ generatedAt, expiresAt, expired: raw.expired, headline, regime, summary, zmarty, avoid, watch, sources, setups });
}

function parseEarlier(raw: unknown, L: MarketLimits): MarketEarlier | null {
  if (!isObj(raw)) return null;
  const generatedAt = instant(raw.generatedAt);
  const headline = nonEmpty(raw.headline, L.text.headline);
  const regime = cleanMarketText(raw.regime, L.text.regime);
  return generatedAt && headline && regime !== null ? Object.freeze({ generatedAt, headline, regime }) : null;
}

function parseRecord(raw: unknown): MarketRecord | null {
  if (!isObj(raw)) return null;
  const totalTips = count(raw.totalTips);
  const resolvedCount = count(raw.resolvedCount);
  const openCount = count(raw.openCount);
  const winRatePct = raw.winRatePct === null ? null : within(raw.winRatePct, 0, PERCENT_MAX);
  if (totalTips === null || resolvedCount === null || openCount === null) return null;
  if (raw.winRatePct !== null && winRatePct === null) return null;
  return Object.freeze({ totalTips, resolvedCount, openCount, winRatePct });
}

function parseTips(raw: unknown, L: MarketLimits): MarketTips | null {
  if (!isObj(raw)) return null;
  const source = nonEmpty(raw.source, L.text.source);
  const publishedAt = instant(raw.publishedAt);
  if (!source || !publishedAt) return null;
  return Object.freeze({
    source,
    publishedAt,
    latest: parseBrief(raw.latest, L),
    earlier: list(raw.earlier, L.lists.earlier, (v) => parseEarlier(v, L)) ?? Object.freeze([]),
    record: parseRecord(raw.record),
  });
}

/** GET /market's body, or null when it is not an object at all. The disclaimer is the contract's own. */
export function parseMarket(body: unknown, limits: MarketLimits): MarketFeed | null {
  if (!isObj(body)) return null;
  return Object.freeze({
    refreshedAt: instant(body.refreshedAt),
    nextRefreshAt: instant(body.nextRefreshAt),
    stale: body.stale === true,
    market: parseSnapshot(body.market, limits),
    tips: parseTips(body.tips, limits),
  });
}

export const marketEndpoints = (call: Call, limits: MarketLimits) => ({
  /** Public, no session. Never rejects: a failing route is no data. */
  market: async (): Promise<MarketFeed | null> => parseMarket(await call<unknown>("/market").catch(() => null), limits),
});
