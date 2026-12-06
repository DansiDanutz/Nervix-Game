/**
 * The Market Corner's words: every time, price and setup line the screen, the panel and the public
 * page show, from a parsed GET /market (net/api/market.ts). Times are "as of" instants in UTC, so
 * every reader sees the same clock; a brief is expired when the server says so or the reader's
 * clock is past its expiry, and an expired brief is always labelled as such. Pure; no runtime
 * imports: unit-tested with Node type stripping.
 */
import type { MarketBrief, MarketCoin, MarketFeed, MarketOutcome, MarketRecord, MarketSetup, MarketSnapshot } from "../net/api/market";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const THOUSAND = 1_000;
const TRILLION = 1e12;
const BILLION = 1e9;
const NO_DATA = "no data";

const pad2 = (n: number) => String(n).padStart(2, "0");

/** "3 Dec, 21:00 UTC"; "unknown time" for anything that is not an instant. */
export function marketTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "unknown time";
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;
}

/** Expired when the server says so, or when the reader's clock has passed its expiry. */
export function isBriefExpired(brief: MarketBrief, nowMs: number): boolean {
  const expires = Date.parse(brief.expiresAt);
  return brief.expired || !Number.isFinite(expires) || nowMs >= expires;
}

/** The latest brief's heading: never presents old tips as current. */
export function briefTitle(brief: MarketBrief, nowMs: number, scheduleHours: number): string {
  if (isBriefExpired(brief, nowMs)) {
    return `Latest tips (expired ${marketTime(brief.expiresAt)}): new tips come every ${scheduleHours} hours`;
  }
  return `Latest tips, as of ${marketTime(brief.generatedAt)}`;
}

/** "$52,147", "$1,696.66", "$0.1234". */
export function formatUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "n/a";
  if (Math.abs(value) >= THOUSAND) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  if (Math.abs(value) >= 1) return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `$${value.toPrecision(4)}`;
}

/** "+4.2%", "-6.1%", "n/a". */
export function formatPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "n/a";
  const fixed = value.toFixed(1);
  return value > 0 ? `+${fixed}%` : `${fixed === "-0.0" ? "0.0" : fixed}%`;
}

/** "$1.82T", "$950B", "n/a". */
export function formatMarketCap(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "n/a";
  if (value >= TRILLION) return `$${(value / TRILLION).toFixed(2)}T`;
  return `$${Math.round(value / BILLION)}B`;
}

/** "RISK_OFF" reads as "Risk off". */
export function regimeText(regime: string): string {
  const words = regime.replace(/_/g, " ").trim().toLowerCase();
  return words ? `${words[0].toUpperCase()}${words.slice(1)}` : "Not given";
}

export function fearGreedText(market: MarketSnapshot | null): string {
  const fg = market?.fearGreed;
  return fg ? `Fear & Greed ${fg.value} (${fg.label})` : `Fear & Greed: ${NO_DATA}`;
}

export function coinText(coin: MarketCoin): string {
  return `${coin.symbol} ${formatUsd(coin.priceUsd)} (${formatPct(coin.change24hPct)} 24h)`;
}

export function dominanceText(market: MarketSnapshot | null): string {
  const pct = market?.btcDominancePct ?? null;
  return pct === null ? `BTC dominance: ${NO_DATA}` : `BTC dominance ${pct.toFixed(1)}%`;
}

/** "Total market cap $1.82T (-11.6% 24h)". */
export function marketCapText(market: MarketSnapshot): string {
  return `Total market cap ${formatMarketCap(market.totalMarketCapUsd)} (${formatPct(market.marketCapChange24hPct)} 24h)`;
}

export function marketAsOf(market: MarketSnapshot): string {
  return `Market as of ${marketTime(market.asOf)}`;
}

/** "BTC SHORT, 12h, conviction 78/100". */
export function setupTitle(setup: MarketSetup): string {
  const conviction = setup.conviction === null ? "" : `, conviction ${setup.conviction}/100`;
  return `${setup.symbol} ${setup.direction}, ${setup.timeframe || "no timeframe"}${conviction}`;
}

function entryText(setup: MarketSetup): string {
  const { entryLow: lo, entryHigh: hi } = setup;
  if (lo !== null && hi !== null && lo !== hi) return `${formatUsd(Math.min(lo, hi))} to ${formatUsd(Math.max(lo, hi))}`;
  return formatUsd(lo ?? hi);
}

export interface SetupLevel {
  readonly label: string;
  readonly value: string;
}

/** Entry, stop, both targets, risk to reward and the most leverage the brief allows. */
export function setupLevels(setup: MarketSetup): readonly SetupLevel[] {
  return Object.freeze([
    { label: "Entry", value: entryText(setup) },
    { label: "Stop loss", value: formatUsd(setup.stopLoss) },
    { label: "Take profit 1", value: formatUsd(setup.tp1) },
    { label: "Take profit 2", value: formatUsd(setup.tp2) },
    { label: "Risk to reward (R:R)", value: setup.riskReward === null ? "n/a" : String(setup.riskReward) },
    { label: "Max leverage", value: setup.maxLeverage === null ? "n/a" : `${setup.maxLeverage}x` },
  ].map((l) => Object.freeze(l)));
}

/** One line for the big screen: "BTC SHORT · entry $52,100 to $52,200 · stop $52,500 · R:R 2.3 · max 3x". */
export function setupLine(setup: MarketSetup): string {
  const rr = setup.riskReward === null ? [] : [`R:R ${setup.riskReward}`];
  const lev = setup.maxLeverage === null ? [] : [`max ${setup.maxLeverage}x`];
  return [`${setup.symbol} ${setup.direction}`, `entry ${entryText(setup)}`, `stop ${formatUsd(setup.stopLoss)}`, ...rr, ...lev].join(" · ");
}

export function outcomeText(outcome: MarketOutcome | null): string {
  if (!outcome) return "Outcome: not resolved yet";
  const pnl = outcome.pnlPct === null ? "" : `, ${formatPct(outcome.pnlPct)}`;
  const r = outcome.realizedR === null ? "" : `, ${outcome.realizedR}R`;
  return `Outcome: ${outcome.status}${pnl}${r}`;
}

export function recordText(record: MarketRecord | null): string {
  if (!record) return `Track record: ${NO_DATA}`;
  const rate = record.winRatePct === null ? "no win rate yet" : `win rate ${record.winRatePct.toFixed(0)}%`;
  return `Track record: ${record.totalTips} tips, ${record.resolvedCount} resolved, ${record.openCount} open, ${rate}`;
}

/** The feed's own freshness line, with the stale warning when the last refresh failed. */
export function feedFreshness(feed: MarketFeed): string {
  const refreshed = feed.refreshedAt ? `Updated ${marketTime(feed.refreshedAt)}` : "Not updated yet";
  const next = feed.nextRefreshAt ? `, next update ${marketTime(feed.nextRefreshAt)}` : "";
  const stale = feed.stale ? ". The last update failed, so these are the last good notes" : "";
  return `${refreshed}${next}${stale}.`;
}

/** True when the feed holds nothing to show: the views say "no data" instead. */
export function feedIsEmpty(feed: MarketFeed | null): boolean {
  return !feed || (!feed.market && !feed.tips?.latest && (feed.tips?.earlier.length ?? 0) === 0);
}

/* ---------------------------------------------------------------------------
 * The big screen's words (scene/marketScreenPaint.ts lays them out): the latest brief's status and
 * headline, its top setups, and the market column, always with the disclaimer.
 * ------------------------------------------------------------------------- */

export type MarketScreenState = "loading" | "no-data" | "notes";
export type MarketScreenTone = "current" | "expired" | "none";

export interface MarketScreenModel {
  /** Changes whenever anything drawn changes: the screen repaints on it. */
  readonly key: string;
  readonly state: MarketScreenState;
  readonly status: string;
  readonly tone: MarketScreenTone;
  readonly headline: string;
  readonly regime: string;
  readonly setups: readonly string[];
  readonly market: readonly string[];
  readonly marketAsOf: string;
  readonly disclaimer: string;
}

export interface MarketCopy {
  readonly disclaimer: string;
  readonly tipsScheduleHours: number;
}

/** The screen shows this many setups; the panel shows them all. */
export const SCREEN_SETUPS = 3;
export const SCREEN_LOADING = "Loading the market notes…";
export const SCREEN_NO_DATA = "No market notes right now";
export const NO_TIPS = "Tips: no data";

function withKey(model: Omit<MarketScreenModel, "key">): MarketScreenModel {
  return Object.freeze({ ...model, key: JSON.stringify(model) });
}

function marketColumn(market: MarketSnapshot | null): { market: readonly string[]; marketAsOf: string } {
  if (!market) return { market: Object.freeze([fearGreedText(null)]), marketAsOf: "Market: no data" };
  const lines = [fearGreedText(market), ...market.coins.map(coinText), dominanceText(market)];
  return { market: Object.freeze(lines), marketAsOf: marketAsOf(market) };
}

export function marketScreenModel(feed: MarketFeed | null, loaded: boolean, nowMs: number, copy: MarketCopy): MarketScreenModel {
  const empty = { headline: "", regime: "", setups: Object.freeze([]), market: Object.freeze([]), marketAsOf: "", disclaimer: copy.disclaimer };
  if (!loaded) return withKey({ ...empty, state: "loading", status: SCREEN_LOADING, tone: "none" });
  if (!feed || feedIsEmpty(feed)) return withKey({ ...empty, state: "no-data", status: SCREEN_NO_DATA, tone: "none" });
  const latest = feed.tips?.latest ?? null;
  const column = marketColumn(feed.market);
  if (!latest) return withKey({ ...empty, ...column, state: "notes", status: NO_TIPS, tone: "none" });
  return withKey({
    ...empty,
    ...column,
    state: "notes",
    status: briefTitle(latest, nowMs, copy.tipsScheduleHours),
    tone: isBriefExpired(latest, nowMs) ? "expired" : "current",
    headline: latest.headline,
    regime: `Regime: ${regimeText(latest.regime)}`,
    setups: Object.freeze(latest.setups.slice(0, SCREEN_SETUPS).map(setupLine)),
  });
}
