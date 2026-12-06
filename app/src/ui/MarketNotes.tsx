/**
 * The Market Corner's full notes, shared by the in-world side panel (ui/MarketPanel.tsx) and the
 * public page guests open from the landing page (ui/MarketPublicPage.tsx): the disclaimer first,
 * the latest brief (labelled plainly when expired) with every setup, the avoid and watch lists,
 * the market summary, earlier briefs and the track record. Every word comes from GET /market
 * through the strict parser (net/api/market.ts) and is rendered as text, never as markup.
 */
import { useId } from "react";
import type { MarketBrief, MarketFeed, MarketSetup, MarketSnapshot, MarketTips } from "../net/api";
import { MARKET_ROOM } from "../world/marketRoom";
import {
  briefTitle,
  coinText,
  dominanceText,
  fearGreedText,
  feedFreshness,
  feedIsEmpty,
  isBriefExpired,
  marketAsOf,
  marketCapText,
  marketTime,
  outcomeText,
  recordText,
  regimeText,
  setupLevels,
  setupTitle,
} from "../world/marketNotes";
import { useMarketFeed, useMinuteClock } from "../world/useMarketFeed";
import "./MarketPanel.css";

export const MARKET_COPY = Object.freeze({
  title: "Market Corner",
  loading: "Loading the market notes…",
  noData: "No market notes right now. They come back when the feed answers.",
  noTips: "No tips right now.",
  noMarket: "No market figures right now.",
  noSetups: "No setups in this brief.",
  setups: "Setups",
  avoid: "Avoid",
  noAvoid: "Nothing to avoid in this brief.",
  watch: "Watch",
  noWatch: "Nothing to watch in this brief.",
  sources: "Sources",
  signals: "Zmarty signals",
  market: "Market",
  earlier: "Earlier briefs",
  record: "Track record",
});

function Setup({ setup }: { setup: MarketSetup }) {
  return (
    <li className="market-notes__setup" data-testid="market-setup" data-symbol={setup.symbol}>
      <p className="market-notes__setup-title">{setupTitle(setup)}</p>
      <dl className="market-notes__levels">
        {setupLevels(setup).map((l) => (
          <div key={l.label} className="market-notes__level">
            <dt>{l.label}</dt>
            <dd>{l.value}</dd>
          </div>
        ))}
      </dl>
      {setup.thesis && <p><span className="market-notes__term">Thesis:</span> {setup.thesis}</p>}
      {setup.invalidation && <p><span className="market-notes__term">Invalidation:</span> {setup.invalidation}</p>}
      {setup.risks && <p><span className="market-notes__term">Risks:</span> {setup.risks}</p>}
      <p className="market-notes__outcome">{outcomeText(setup.outcome)}</p>
    </li>
  );
}

function Latest({ brief, now }: { brief: MarketBrief; now: number }) {
  const id = useId();
  const expired = isBriefExpired(brief, now);
  return (
    <section className="market-notes__part" aria-labelledby={id} data-testid="market-latest" data-expired={expired}>
      <h3 id={id} className={`market-notes__heading${expired ? " is-expired" : ""}`} data-testid="market-latest-title">
        {briefTitle(brief, now, MARKET_ROOM.tipsScheduleHours)}
      </h3>
      <p className="market-notes__headline" data-testid="market-headline">{brief.headline}</p>
      <p className="market-notes__regime">Regime: {regimeText(brief.regime)}</p>
      {brief.summary && <p>{brief.summary}</p>}
      {brief.zmarty && <p><span className="market-notes__term">{MARKET_COPY.signals}:</span> {brief.zmarty}</p>}
      <h4 className="market-notes__subheading">{MARKET_COPY.setups}</h4>
      {brief.setups.length === 0 ? <p>{MARKET_COPY.noSetups}</p> : (
        <ol className="market-notes__setups">{brief.setups.map((s, i) => <Setup key={`${s.symbol}-${i}`} setup={s} />)}</ol>
      )}
      <h4 className="market-notes__subheading">{MARKET_COPY.avoid}</h4>
      {brief.avoid.length === 0 ? <p>{MARKET_COPY.noAvoid}</p> : (
        <ul className="market-notes__list" data-testid="market-avoid">
          {brief.avoid.map((a, i) => <li key={`${a.symbol}-${i}`}><span className="market-notes__term">{a.symbol}:</span> {a.reason}</li>)}
        </ul>
      )}
      <h4 className="market-notes__subheading">{MARKET_COPY.watch}</h4>
      {brief.watch.length === 0 ? <p>{MARKET_COPY.noWatch}</p> : (
        <ul className="market-notes__list" data-testid="market-watch">{brief.watch.map((w, i) => <li key={i}>{w}</li>)}</ul>
      )}
      {brief.sources.length > 0 && <p className="market-notes__sources">{MARKET_COPY.sources}: {brief.sources.join(", ")}</p>}
    </section>
  );
}

function Market({ market }: { market: MarketSnapshot | null }) {
  const id = useId();
  return (
    <section className="market-notes__part" aria-labelledby={id} data-testid="market-summary">
      <h3 id={id} className="market-notes__heading">{MARKET_COPY.market}</h3>
      {!market ? <p>{MARKET_COPY.noMarket}</p> : (
        <>
          <ul className="market-notes__list">
            <li>{fearGreedText(market)}</li>
            {market.coins.map((c) => <li key={c.symbol}>{coinText(c)}</li>)}
            <li>{dominanceText(market)}</li>
            <li>{marketCapText(market)}</li>
          </ul>
          <p className="market-notes__asof">{marketAsOf(market)}</p>
        </>
      )}
    </section>
  );
}

function Earlier({ tips }: { tips: MarketTips }) {
  const id = useId();
  if (tips.earlier.length === 0) return null;
  return (
    <section className="market-notes__part" aria-labelledby={id} data-testid="market-earlier">
      <h3 id={id} className="market-notes__heading">{MARKET_COPY.earlier}</h3>
      <ul className="market-notes__list">
        {tips.earlier.map((e) => (
          <li key={e.generatedAt}>
            <span className="market-notes__term">{marketTime(e.generatedAt)}</span> ({regimeText(e.regime)}): {e.headline}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Notes({ feed, now }: { feed: MarketFeed; now: number }) {
  const id = useId();
  const tips = feed.tips;
  return (
    <>
      <p className="market-notes__fresh" data-testid="market-freshness">{feedFreshness(feed)}</p>
      {tips?.latest ? <Latest brief={tips.latest} now={now} /> : (
        <section className="market-notes__part" aria-labelledby={id}>
          <h3 id={id} className="market-notes__heading">Latest tips</h3>
          <p data-testid="market-no-tips">{MARKET_COPY.noTips}</p>
        </section>
      )}
      <Market market={feed.market} />
      {tips && <Earlier tips={tips} />}
      {tips && (
        <section className="market-notes__part" aria-label={MARKET_COPY.record}>
          <p data-testid="market-record">{recordText(tips.record)}</p>
        </section>
      )}
    </>
  );
}

/** Everything the corner knows, as text; the disclaimer always comes first. */
export function MarketNotes() {
  const { status, feed } = useMarketFeed();
  const now = useMinuteClock();
  const ready = status === "ready";
  return (
    <div className="market-notes" data-testid="market-notes" data-state={!ready ? "loading" : feedIsEmpty(feed) ? "no-data" : "notes"}>
      <p className="market-notes__disclaimer" role="note" data-testid="market-disclaimer">{MARKET_ROOM.disclaimer}</p>
      {!ready && <p role="status" data-testid="market-loading">{MARKET_COPY.loading}</p>}
      {ready && (feedIsEmpty(feed) || !feed) && <p role="status" data-testid="market-no-data">{MARKET_COPY.noData}</p>}
      {ready && feed && !feedIsEmpty(feed) && <Notes feed={feed} now={now} />}
    </div>
  );
}
