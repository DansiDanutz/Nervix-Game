/**
 * GET /market as the server sends it (the brief's shape), for the Market Corner's unit and E2E tests.
 * Built from a trimmed copy of the SemeOS Trading Commander public history (trading-tips-history.json,
 * 2026-12-03): the latest brief, the three before it and the summary's track record. The market
 * figures are the briefs' own (Fear & Greed 13, BTC dominance 55.1 per cent, the setups' snapshot
 * prices). The history's samanthaBriefing is never passed on, here or by the server. Pure data.
 */

/** The payload as published: its latest brief expired on 4 Dec at 08:50 UTC. */
export const MARKET_PAYLOAD = Object.freeze({
  "refreshedAt": "2026-12-03T21:00:00.000Z",
  "nextRefreshAt": "2026-12-04T01:00:00.000Z",
  "stale": false,
  "market": {
    "asOf": "2026-12-03T21:00:00.000Z",
    "fearGreed": {
      "value": 13,
      "label": "Extreme Fear"
    },
    "totalMarketCapUsd": null,
    "marketCapChange24hPct": -11.6,
    "btcDominancePct": 55.1,
    "coins": [
      {
        "symbol": "BTC",
        "priceUsd": 52146.7,
        "change24hPct": -4.2
      },
      {
        "symbol": "ETH",
        "priceUsd": 1696.66,
        "change24hPct": null
      },
      {
        "symbol": "SOL",
        "priceUsd": 67.03,
        "change24hPct": -6.1
      }
    ]
  },
  "tips": {
    "source": "SemeOS Trading Commander",
    "publishedAt": "2026-12-03T20:50:29.936Z",
    "latest": {
      "generatedAt": "2026-12-03T20:50:29.899Z",
      "expiresAt": "2026-12-04T08:50:29.899Z",
      "expired": true,
      "headline": "BTC leads broad crypto sell-off amid extreme fear; Zmarty signals bearish across assets.",
      "regime": "RISK_OFF",
      "summary": "Market cap dropped 11.6% in 24h, BTC dominance at 55.1%. Fear & Greed index at 13 (Extreme Fear). BTC funding rates slightly positive, OI down 0.6%. Ethereum leads TVL, followed by Solana and Base.",
      "zmarty": "Zmarty signals are overwhelmingly bearish, with BTC, XRP, and BNB showing strong short biases. ZEC is the only asset with a bullish signal, but it's an outlier in the current regime.",
      "avoid": [
        {
          "symbol": "DOGE",
          "reason": "crowded funding / choppy structure"
        },
        {
          "symbol": "ETH",
          "reason": "overcrowded funding / weak structure"
        }
      ],
      "watch": [
        "Monitor BTC funding rates for potential short squeeze.",
        "Watch for any significant changes in BTC dominance.",
        "Check for any shifts in Zmarty signals, especially for ZEC."
      ],
      "sources": [
        "Alternative.me Fear & Greed",
        "CoinGecko Global",
        "DefiLlama TVL",
        "mempool.space BTC Fees",
        "Zmarty Smart Signals",
        "Hyperliquid Perps"
      ],
      "setups": [
        {
          "symbol": "BTC",
          "direction": "SHORT",
          "conviction": 78,
          "timeframe": "12h",
          "entryLow": 52100,
          "entryHigh": 52200,
          "stopLoss": 52500,
          "tp1": 51000,
          "tp2": 50000,
          "riskReward": 2.3,
          "maxLeverage": 3,
          "thesis": "BTC shows strong bearish signals with Zmarty, RSI at 30.3 (4h), and funding rates slightly positive. Historical patterns support short bias.",
          "invalidation": "4H close above 52500",
          "risks": "Potential short squeeze if funding rates turn negative.",
          "outcome": null
        }
      ]
    },
    "earlier": [
      {
        "generatedAt": "2026-12-03T08:49:32.599Z",
        "headline": "Bearish momentum across major coins with Zmarty signals aligning for short-term downside.",
        "regime": "RISK_OFF"
      },
      {
        "generatedAt": "2026-12-02T20:44:19.772Z",
        "headline": "BTC and XRP show strong bearish signals, avoid crowded DOGE.",
        "regime": "TRENDING_DOWN"
      },
      {
        "generatedAt": "2026-12-02T08:39:25.212Z",
        "headline": "Bearish sentiment dominates as BTC and ETH lead declines, with Zmarty signals suggesting caution.",
        "regime": "RISK_OFF"
      }
    ],
    "record": {
      "totalTips": 11,
      "resolvedCount": 0,
      "openCount": 0,
      "winRatePct": null
    }
  },
  "disclaimer": "Free market notes for learning, written by SemeOS. Not financial advice: trading with leverage can lose more than you put in. Do your own research."
});

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const HOUR_MS = 3_600_000;

/** A deep copy with every timestamp moved by `shiftMs`. */
function shifted(value: Json, shiftMs: number): Json {
  if (typeof value === "string") return ISO.test(value) ? new Date(Date.parse(value) + shiftMs).toISOString() : value;
  if (Array.isArray(value)) return value.map((v) => shifted(v, shiftMs));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shifted(v, shiftMs)]));
  return value;
}

/**
 * The same payload as if read at `nowMs`: the latest brief written an hour before, every other time
 * kept the same distance from it. `expired` true keeps the published times (the brief long expired).
 */
export function marketPayload(nowMs: number, expired: boolean): Json {
  const source = JSON.parse(JSON.stringify(MARKET_PAYLOAD)) as Json;
  if (expired) return source;
  const generated = Date.parse(MARKET_PAYLOAD.tips.latest.generatedAt);
  const moved = shifted(source, nowMs - HOUR_MS - generated) as { tips: { latest: { expired: boolean } } };
  return { ...moved, tips: { ...moved.tips, latest: { ...moved.tips.latest, expired: false } } } as unknown as Json;
}
